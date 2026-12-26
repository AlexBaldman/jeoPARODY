import { createHash } from 'node:crypto';
import { readFileSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const object = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const list = x => Array.isArray(x) && x.length > 0 && x.every(v => typeof v === 'string' && v.trim());
const gitBlob = bytes => createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');

export function validateManifest(manifest, root) {
  const errors = [];
  if (!object(manifest) || manifest.version !== 1 || !Array.isArray(manifest.assets)) {
    return ['Expected version 1 and an assets array'];
  }
  const rootReal = realpathSync(root);
  const ids = new Set();
  function file(relative, label) {
    if (typeof relative !== 'string' || !relative || relative.includes('\\') ||
        path.isAbsolute(relative) || relative.split('/').some(p => !p || p === '..' || p === '.')) {
      errors.push(`${label}: expected safe repository-relative path`);
      return;
    }
    try {
      const real = realpathSync(path.join(rootReal, relative));
      if (!real.startsWith(rootReal + path.sep) || !statSync(real).isFile()) throw Error();
      return real;
    } catch {
      errors.push(`${label}: missing file or outside repository: ${relative}`);
    }
  }
  for (const [i, asset] of manifest.assets.entries()) {
    const label = `assets[${i}]`;
    if (!object(asset)) { errors.push(`${label}: expected object`); continue; }
    const { id, type, status, source, provenance, rights, tags, worlds, sourceRefs } = asset;
    if (typeof id !== 'string' || !/^asset:[a-z0-9-]+(?::[a-z0-9-]+)+$/.test(id)) errors.push(`${label}: invalid asset id`);
    else if (ids.has(id)) errors.push(`${label}: duplicate asset id ${id}`);
    else ids.add(id);
    if (!['image', 'sprite'].includes(type)) errors.push(`${label}: unsupported type`);
    if (!['registered', 'concept'].includes(status)) errors.push(`${label}: invalid status`);
    if (!['existing', 'concept'].includes(source)) errors.push(`${label}: invalid source`);
    if (!object(provenance) || typeof provenance.note !== 'string' || !provenance.note.trim()) errors.push(`${label}: provenance note required`);
    if (!object(rights) || rights.status !== 'unverified') errors.push(`${label}: explicit unverified rights required for this initial convention`);
    if (!list(tags) || !list(worlds) || !list(sourceRefs)) errors.push(`${label}: tags, worlds and sourceRefs must be nonempty string arrays`);
    if (list(sourceRefs)) for (const ref of sourceRefs) file(ref, `${label}.sourceRefs`);
    if (status === 'concept') {
      if (source !== 'concept' || 'path' in asset || 'gitBlobSha' in asset) errors.push(`${label}: concept cannot claim registered bytes`);
    } else if (status === 'registered') {
      if (source !== 'existing') errors.push(`${label}: registered source must be existing`);
      const real = file(asset.path, `${label}.path`);
      if (typeof asset.gitBlobSha !== 'string' || !/^[a-f0-9]{40}$/.test(asset.gitBlobSha)) errors.push(`${label}: gitBlobSha required`);
      else if (real && gitBlob(readFileSync(real)) !== asset.gitBlobSha) errors.push(`${label}: asset bytes differ from recorded gitBlobSha`);
    }
  }
  return errors;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL('../', import.meta.url));
  try {
    const manifest = JSON.parse(readFileSync(path.join(root, 'ICM/projects/asset-library/manifest.json'), 'utf8'));
    const errors = validateManifest(manifest, root);
    if (errors.length) { console.error(errors.join('\n')); process.exitCode = 1; }
    else console.log(`Asset manifest valid: ${manifest.assets.filter(a => a.status === 'registered').length} registered, ${manifest.assets.filter(a => a.status === 'concept').length} concept`);
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
