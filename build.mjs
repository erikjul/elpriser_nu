// node build.mjs samler alt i én fil: elpris.html, og samme fil klar til hosting i web/
import { readFileSync as r, writeFileSync as w, mkdirSync, copyFileSync } from 'node:fs';
const s = f => r(new URL('src/' + f, import.meta.url), 'utf8');
const css = s('style.css').replace('FONT', () => r(new URL('src/font.woff2', import.meta.url)).toString('base64'));
w(new URL('elpris.html', import.meta.url), s('index.html').replace('/*CSS*/', () => css).replace('/*CORE*/', () => s('core.js')).replace('/*APP*/', () => s('app.js').replace('/*SNAPSHOT*/null', () => s('snapshot.json'))));

mkdirSync(new URL('web/', import.meta.url), { recursive: true });
copyFileSync(new URL('elpris.html', import.meta.url), new URL('web/index.html', import.meta.url));
for (const f of ['sw.js', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png']) copyFileSync(new URL('src/' + f, import.meta.url), new URL('web/' + f, import.meta.url));
copyFileSync(new URL('src/snapshot.json', import.meta.url), new URL('web/data.json', import.meta.url));
w(new URL('web/_redirects', import.meta.url), '/eds/*  https://api.energidataservice.dk/dataset/:splat  200\n');
