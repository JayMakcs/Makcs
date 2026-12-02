// Kopieert pdf.js (voor het bekijken van pdf's bij kandidaten) uit node_modules naar public/vendor/pdfjs.
// De site laadt alleen scripts van zichzelf (CSP), dus geen CDN. Opnieuw draaien na een update van pdfjs-dist:
//   npm install && npm run vendor:pdf
import { mkdir, copyFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const root = fileURLToPath(new URL('..', import.meta.url));
const from = join(root, 'node_modules', 'pdfjs-dist');
const to = join(root, 'public', 'vendor', 'pdfjs');

await mkdir(to, { recursive: true });
for (const [src, dest] of [
  ['build/pdf.min.mjs', 'pdf.min.mjs'],
  ['build/pdf.worker.min.mjs', 'pdf.worker.min.mjs'],
  ['LICENSE', 'LICENSE'],
]) {
  await copyFile(join(from, src), join(to, dest));
  console.log(`gekopieerd: public/vendor/pdfjs/${dest}`);
}
