import { createServer } from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ROOT = path.join(PROJECT_ROOT, 'ui');
const MIME_TYPES = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

const server = createServer(async (request, response) => {
  try {
    const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    const relativePath = pathname === '/' ? 'html/index.html' : pathname.slice(1);
    const d20Texture = /^assets[\\/]textures[\\/](NormalMap\.png|roughnessDado\.png)$/.exec(relativePath);
    const basePath = d20Texture ? path.join(PROJECT_ROOT, 'assets', 'textures') : ROOT;
    const filePath = path.resolve(basePath, d20Texture ? d20Texture[1] : relativePath);
    if (!filePath.startsWith(`${basePath}${path.sep}`)) {
      response.writeHead(403).end('Forbidden');
      return;
    }

    const contents = await fs.readFile(filePath);
    response.writeHead(200, { 'Content-Type': MIME_TYPES[path.extname(filePath)] || 'application/octet-stream' });
    response.end(contents);
  } catch {
    response.writeHead(404).end('Not found');
  }
});

const port = Number(process.env.PORT || 3000);
server.listen(port, () => console.log(`FaB Silver Age static preview -> http://localhost:${port}`));