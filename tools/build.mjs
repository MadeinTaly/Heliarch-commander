// The app comes from Heliarch, built where npm put it; here only the page of Commander is added.
import { build } from 'esbuild';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import 'heliarch/web/build.mjs';

const at = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url)), out = at('dist/commander');
rmSync(at('dist'), { recursive: true, force: true });
mkdirSync(out, { recursive: true });
await build({ entryPoints: [at('commander/shell.mjs')], bundle: true, minify: !process.env.DEBUG, format: 'esm', outfile: `${out}/shell.js` });
for (const f of ['index.html', 'shell.css', 'manifest.webmanifest']) cpSync(at(`commander/${f}`), `${out}/${f}`);
cpSync(at('commander/icons'), out, { recursive: true });
// Its logo is the one of Heliarch with a red star in place of the dot.
const logo = readFileSync(new URL(import.meta.resolve('heliarch/brand/logo.svg')), 'utf8'), dot = /<circle cx="627" cy="150" r="29" fill="(#E8432F)"\/>/;
if (!dot.test(logo)) throw new Error('brand/logo.svg of Heliarch: the red dot has moved, and Commander puts its star there');
writeFileSync(`${out}/commander.svg`, logo.replace(dot, `<path fill="$1" d="M${Array.from({ length: 10 }, (_, i) => { const r = i % 2 ? 46 : 112, a = i * Math.PI / 5; return `${(627 + r * Math.sin(a)).toFixed(1)} ${(212 - r * Math.cos(a)).toFixed(1)}`; }).join('L')}Z"/>`).replace('aria-label="Heliarch"', 'aria-label="Heliarch Commander"'));
