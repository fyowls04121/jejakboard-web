// 정적 파일 서버 — AX 플레이그라운드 규칙: 0.0.0.0:PORT(기본 8000)
// 사용자 파일은 서버로 올라오지 않고 브라우저 안에서만 처리된다.
const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const PORT = Number(process.env.PORT) || 8000;
const ROOT = path.join(__dirname, 'public');

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.mp4': 'video/mp4',
  '.wasm': 'application/wasm',
  '.woff2': 'font/woff2',
};
const GZIP = new Set(['.html', '.js', '.mjs', '.css', '.json', '.csv', '.svg', '.wasm']);
const gzCache = new Map(); // 경로 → { etag, buf }

http.createServer((req, res) => {
  let p;
  try { p = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { res.writeHead(400); return res.end(); }
  if (p === '/app') { res.writeHead(301, { Location: '/app/' }); return res.end(); }
  if (p.endsWith('/')) p += 'index.html';
  const file = path.normalize(path.join(ROOT, p));
  if (!file.startsWith(ROOT + path.sep)) { res.writeHead(403); return res.end(); }

  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Not found'); }
    const ext = path.extname(file).toLowerCase();
    const etag = `"${st.size.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}"`;
    const head = {
      'Content-Type': TYPES[ext] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
      ETag: etag,
      'X-Content-Type-Options': 'nosniff',
    };
    if (p.endsWith('/sw.js')) head['Service-Worker-Allowed'] = '/app/';
    if (req.headers['if-none-match'] === etag) { res.writeHead(304, head); return res.end(); }

    const wantGz = GZIP.has(ext) && /\bgzip\b/.test(req.headers['accept-encoding'] || '');
    if (wantGz) {
      const c = gzCache.get(file);
      const send = buf => { res.writeHead(200, { ...head, 'Content-Encoding': 'gzip', 'Content-Length': buf.length, Vary: 'Accept-Encoding' }); res.end(req.method === 'HEAD' ? undefined : buf); };
      if (c && c.etag === etag) return send(c.buf);
      return fs.readFile(file, (e2, data) => {
        if (e2) { res.writeHead(500); return res.end(); }
        zlib.gzip(data, { level: 6 }, (e3, buf) => { if (e3) { res.writeHead(500); return res.end(); } gzCache.set(file, { etag, buf }); send(buf); });
      });
    }
    res.writeHead(200, { ...head, 'Content-Length': st.size });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  });
}).listen(PORT, '0.0.0.0', () => console.log(`제작보드 웹: http://0.0.0.0:${PORT}`));
