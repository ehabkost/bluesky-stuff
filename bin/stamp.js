#!/usr/bin/env node
// Put a version made from the scripts' content on every reference to them, so a browser never runs
// a cached old file next to new ones. Run after changing a script: `npm run stamp`.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';

const root = new URL('..', import.meta.url);
const files = ['alt-text', 'blocks'].flatMap(dir =>
  readdirSync(new URL(dir, root)).filter(f => /\.(js|html)$/.test(f)).sort().map(f => new URL(`${dir}/${f}`, root)));
const bare = text => text.replace(/\.js\?v=[0-9a-f]+/g, '.js');
const texts = files.map(f => bare(readFileSync(f, 'utf8')));
export const version = createHash('sha256').update(texts.join('\0')).digest('hex').slice(0, 10);
export const stamped = texts.map(t => t.replace(/((?:from |import\(|src=)(['"])[\w./-]+\.js)\2/g, `$1?v=${version}$2`));
export { files };

if (process.argv[1]?.endsWith('stamp.js')) files.forEach((f, i) => writeFileSync(f, stamped[i]));
