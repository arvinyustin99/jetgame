// Bundles the module script in tools/preview-signs-joglo.html (three + src/taxi-signs.js + src/joglo.js)
// into a standalone page: tools/out/preview-signs-joglo.html.
//   node tools/preview-signs-joglo.mjs
// If three isn't in ./node_modules, point NODE_PATH at a node_modules folder that has it.
import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const src = fs.readFileSync(path.join(dir, 'preview-signs-joglo.html'), 'utf8');
const re = /<script type="module" data-entry>([\s\S]*?)<\/script>/;
const m = src.match(re);
if (!m) throw new Error('entry script not found');
const r = await esbuild.build({
  stdin: { contents: m[1], resolveDir: dir, sourcefile: 'preview-entry.js', loader: 'js' },
  bundle: true, format: 'iife', target: 'es2020', write: false, legalComments: 'none',
  nodePaths: (process.env.NODE_PATH || '').split(path.delimiter).filter(Boolean),
});
const js = r.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const html = src.replace(re, () => `<script>${js}</script>`);
fs.mkdirSync(path.join(dir, 'out'), { recursive: true });
const outFile = path.join(dir, 'out', 'preview-signs-joglo.html');
fs.writeFileSync(outFile, html);
console.log(outFile, (html.length / 1024).toFixed(0), 'KB');
