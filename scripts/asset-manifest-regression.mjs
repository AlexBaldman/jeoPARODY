import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync, symlinkSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { validateManifest } from './check-asset-manifest.mjs';

function setup(t) {
  const root = mkdtempSync(path.join(tmpdir(), 'asset-manifest-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const bytes = Buffer.from('sample');
  writeFileSync(path.join(root, 'image.png'), bytes);
  writeFileSync(path.join(root, 'source.md'), 'reference');
  const sha = createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
  const registered = { id: 'asset:world:portrait', type: 'image', status: 'registered', source: 'existing', path: 'image.png', gitBlobSha: sha, provenance: {note:'existing'}, rights: {status:'unverified'}, tags:['host'], worlds:['world'], sourceRefs:['source.md'] };
  const concept = { ...registered, id: 'asset:world:mascot', status: 'concept', source: 'concept' };
  delete concept.path; delete concept.gitBlobSha;
  return { root, manifest: {version:1,assets:[registered,concept]}, registered, concept };
}

test('registered bytes and documented concepts pass', t => {
  const {root, manifest} = setup(t);
  assert.deepEqual(validateManifest(manifest, root), []);
});
test('detect duplicate identity and modified bytes', t => {
  const {root, manifest, registered, concept} = setup(t);
  concept.id = registered.id;
  writeFileSync(path.join(root,'image.png'),'changed');
  const errors = validateManifest(manifest,root).join('\n');
  assert.match(errors,/duplicate asset id/); assert.match(errors,/bytes differ/);
});
test('reject missing paths and traversal', t => {
  const {root, manifest, registered} = setup(t);
  registered.path = '../image.png'; registered.sourceRefs = ['missing.md'];
  const errors = validateManifest(manifest,root).join('\n');
  assert.match(errors,/safe repository-relative path/); assert.match(errors,/missing file/);
});
test('reject symlinks outside the registry repository', t => {
  const {root, manifest, registered} = setup(t);
  symlinkSync(tmpdir(), path.join(root,'outside'));
  registered.path = 'outside';
  assert.match(validateManifest(manifest,root).join('\n'),/outside repository/);
});
test('concept cannot masquerade as a real asset', t => {
  const {root, manifest, concept} = setup(t);
  concept.path = 'image.png';
  assert.match(validateManifest(manifest,root).join('\n'),/concept cannot claim/);
});
test('invalid structure is reported, not thrown', t => {
  const {root} = setup(t);
  assert.deepEqual(validateManifest(null,root),['Expected version 1 and an assets array']);
  assert.match(validateManifest({version:1,assets:[null]},root).join('\n'),/expected object/);
});
