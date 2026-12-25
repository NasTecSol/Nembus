import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
const PORT = Number(process.env.PORT || 4300);
const DEFAULT_BACKEND = process.env.NEMBUS_API_URL || 'http://localhost:8080';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

function proxyToBackend(req, res) {
  const targetHeader = req.headers['x-nembus-target'];
  const targetBase = (typeof targetHeader === 'string' && targetHeader.trim()) || DEFAULT_BACKEND;

  let targetUrl;
  try {
    targetUrl = new URL(req.url, targetBase);
  } catch (err) {
    res.writeHead(400, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Invalid backend target URL', detail: String(err) }));
    return;
  }

  const client = targetUrl.protocol === 'https:' ? https : http;
  const headers = { ...req.headers };
  delete headers['host'];
  delete headers['origin'];
  delete headers['referer'];
  delete headers['x-nembus-target'];

  const proxyReq = client.request(
    targetUrl,
    { method: req.method, headers },
    (proxyRes) => {
      const respHeaders = { ...proxyRes.headers };
      respHeaders['access-control-allow-origin'] = '*';
      res.writeHead(proxyRes.statusCode || 502, respHeaders);
      proxyRes.pipe(res);
    }
  );

  proxyReq.on('error', (err) => {
    res.writeHead(502, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        error: 'Unable to reach Nembus dev backend',
        target: targetUrl.toString(),
        detail: err.message,
      })
    );
  });

  req.pipe(proxyReq);
}

const server = http.createServer((req, res) => {
  if (!req.url) {
    res.writeHead(400);
    res.end();
    return;
  }

  if (req.url.startsWith('/api/') || req.url === '/health') {
    proxyToBackend(req, res);
    return;
  }

  const cleanPath = req.url.split('?')[0];
  const filePath = path.join(PUBLIC_DIR, cleanPath === '/' ? 'index.html' : cleanPath);
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not Found');
      return;
    }
    const ext = path.extname(filePath);
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    res.end(data);
  });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`\n  Nembus Lite Prototype running at: http://127.0.0.1:${PORT}`);
  console.log(`  Default Dev Backend proxy target: ${DEFAULT_BACKEND}\n`);
});
