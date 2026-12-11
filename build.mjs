import { build } from 'esbuild';
import { cpSync, mkdirSync, rmSync, existsSync, writeFileSync, readFileSync, readdirSync } from 'fs';
rmSync('dist', { recursive: true, force: true });
mkdirSync('dist');
cpSync('public', 'dist', { recursive: true });
if (!existsSync('dist/config.js')) writeFileSync('dist/config.js', "window.LEITOR_CONFIG = { supabaseUrl: '', supabaseKey: '' };\n");
// Versão: muda o endereço dos arquivos a cada publicação (a TV e o iPhone não ficam presos à versão antiga).
const d = new Date(Date.now() - 3 * 3600000);
const VERSAO = d.toISOString().slice(0, 16).replace('T', ' ');
const marca = VERSAO.replace(/[^0-9]/g, '');
await build({
  entryPoints: { tv: 'src/tv.js', celular: 'src/celular.js' },
  outdir: 'dist', bundle: true, minify: true, format: 'iife',
  target: ['es2018'], legalComments: 'none', logLevel: 'warning',
  define: { 'process.env.NODE_ENV': '"production"', global: 'window', __VERSAO__: JSON.stringify(VERSAO) }
});
await build({
  entryPoints: { pdfgerador: 'src/pdfgerador.js' },
  outdir: 'dist', bundle: true, minify: true, format: 'iife', globalName: 'LeitorPdf',
  external: ['html2canvas', 'dompurify', 'canvg', 'core-js'],
  target: ['es2018'], legalComments: 'none', logLevel: 'warning',
  define: { 'process.env.NODE_ENV': '"production"', global: 'window', __VERSAO__: JSON.stringify(VERSAO) }
});
for (const f of readdirSync('dist').filter(f => f.endsWith('.html'))) {
  const html = readFileSync('dist/' + f, 'utf8').replace(/(src|href)="([a-z-]+\.(?:js|css))"/g, (m, a, arq) => a + '="' + arq + '?v=' + marca + '"');
  writeFileSync('dist/' + f, html);
}
console.log('ok', VERSAO);
