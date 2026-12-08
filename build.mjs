import { build } from 'esbuild';
import { cpSync, mkdirSync, rmSync, existsSync, writeFileSync } from 'fs';
rmSync('dist', { recursive: true, force: true });
mkdirSync('dist');
cpSync('public', 'dist', { recursive: true });
if (!existsSync('dist/config.js')) writeFileSync('dist/config.js', "window.LEITOR_CONFIG = { supabaseUrl: '', supabaseKey: '' };\n");
await build({
  entryPoints: { tv: 'src/tv.js', celular: 'src/celular.js' },
  outdir: 'dist', bundle: true, minify: true, format: 'iife',
  target: ['es2018'], legalComments: 'none', logLevel: 'warning',
  define: { 'process.env.NODE_ENV': '"production"', global: 'window' }
});
console.log('ok');
