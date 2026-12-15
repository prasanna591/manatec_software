import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const mobileRoot = path.resolve(here, '..');
const repoRoot = path.resolve(mobileRoot, '..');
const specPath = path.join(repoRoot, 'backend', 'openapi.json');
const clientPath = path.join(mobileRoot, 'src', 'api', 'client.ts');
const spec = JSON.parse(readFileSync(specPath, 'utf8'));
const client = readFileSync(clientPath, 'utf8');

const specPaths = new Set();
for (const [p, methods] of Object.entries(spec.paths || {})) {
  for (const m of Object.keys(methods || {})) {
    if (['get', 'post', 'put', 'patch', 'delete'].includes(m)) specPaths.add(`${m.toUpperCase()} ${p.replace(/^\//, '')}`);
  }
}

const pathOnly = [...new Set([...specPaths].map((s) => s.split(' ')[1]))];
const missing = new Set();
const re = /['"`]\/(?!\/)([a-zA-Z0-9_./${}?=&-]+)['"`]/g;
for (const m of client.matchAll(re)) {
  let p = m[1].split('?')[0];
  if (!p.startsWith('api/')) continue;
  p = p.replace(/\/\$\{[^}]+\}/g, '/{id}').replace(/\/\d+(?=\/|$)/g, '/{id}');
  const ok = pathOnly.some((sp) => {
    const rx = new RegExp('^' + sp.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\\\{[^/]+\\\}/g, '[^/]+') + '$');
    return rx.test(p);
  });
  if (!ok) missing.add(p);
}

if (missing.size) {
  console.error('API paths used by mobile client but not found in backend/openapi.json:');
  for (const p of [...missing].sort()) console.error(' - ' + p);
  process.exit(1);
}
console.log(`OpenAPI check OK (${specPaths.size} spec operations, client paths matched).`);
