// Lokale testserver die doet wat Vercel doet: bestanden uit public/ serveren
// en /api/<naam> doorsturen naar api/[route].js (die de route in lib/api/<naam>.js aanroept). Zo kun je zonder Vercel-account testen.
//   npm run dev   →  http://localhost:3000
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, extname, normalize } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.wasm': 'application/wasm' };
// Dezelfde beveiligingsheaders als op Vercel (vercel.json), zodat je lokaal ook merkt wat de CSP tegenhoudt.
const vercel = JSON.parse(await readFile(new URL('../vercel.json', import.meta.url), 'utf8'));
const HEADERS = Object.fromEntries((vercel.headers || []).filter((h) => h.source === '/(.*)').flatMap((h) => h.headers.map((x) => [x.key, x.value])));
// Headers voor één pagina (bijv. de scanner, die meerdere processorkernen mag gebruiken).
const PAGE_HEADERS = (vercel.headers || []).filter((h) => h.source !== '/(.*)')
  .map((h) => [new RegExp(`^${h.source.replace(/[.]/g, '\\.').replace('(\\.*)', '(.*)')}$`), Object.fromEntries(h.headers.map((x) => [x.key, x.value]))]);
const pageHeaders = (path) => Object.assign({}, ...PAGE_HEADERS.filter(([re]) => re.test(path)).map(([, h]) => h));

async function runApi(req, res, url) {
  const name = url.pathname.slice('/api/'.length);
  if (!/^[a-z0-9-]+$/.test(name)) return send(res, 404, 'Niet gevonden');
  // Net als op Vercel: alles via de ene functie api/[route].js
  const mod = await import(pathToFileURL(join(root, 'api', '[route].js')).href);
  const fn = mod[req.method];
  if (!fn) return send(res, 405, 'Methode niet toegestaan');

  const chunks = [];
  for await (const c of req) chunks.push(c);
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) headers.set(k, Array.isArray(v) ? v.join(', ') : v);
  headers.set('x-forwarded-for', req.socket.remoteAddress || '');
  const request = new Request(url, { method: req.method, headers, body: chunks.length ? Buffer.concat(chunks) : undefined });

  const response = await fn(request);
  res.writeHead(response.status, { ...HEADERS, ...Object.fromEntries(response.headers) });
  res.end(Buffer.from(await response.arrayBuffer()));
}

async function serveFile(res, url) {
  let path = normalize(decodeURIComponent(url.pathname)).replace(/^([/\\])+/, '');
  if (path === '' || path.endsWith('/')) path += 'index.html';
  const file = join(root, 'public', path);
  if (!file.startsWith(join(root, 'public'))) return send(res, 403, 'Verboden');
  try {
    const body = await readFile(file);
    res.writeHead(200, { ...HEADERS, ...pageHeaders(url.pathname), 'content-type': TYPES[extname(file)] || 'application/octet-stream' });
    res.end(body);
  } catch {
    send(res, 404, 'Niet gevonden');
  }
}

function send(res, status, text) {
  res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8' });
  res.end(text);
}

createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  try {
    if (url.pathname.startsWith('/api/')) await runApi(req, res, url);
    else await serveFile(res, url);
  } catch (err) {
    console.error(err);
    send(res, 500, 'Serverfout');
  }
}).listen(PORT, () => console.log(`Klaar: http://localhost:${PORT}`));
