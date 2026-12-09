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
  '.m4a': 'audio/mp4',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.wasm': 'application/wasm',
  '.woff2': 'font/woff2',
};
const GZIP = new Set(['.html', '.js', '.mjs', '.css', '.json', '.csv', '.svg', '.wasm']);
const gzCache = new Map(); // 경로 → { etag, buf }

http.createServer((req, res) => {
  let p;
  try { p = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { res.writeHead(400); return res.end(); }
  if (p === '/app') { res.writeHead(301, { Location: '/app/' }); return res.end(); }
  // 샘플(실무 작품) 파일은 앱·소개 화면 안에서만: 주소창에 직접 열어 저장하는 것은 막음
  if (/^\/sample\/(files|landing)\//.test(p) && req.headers['sec-fetch-mode'] === 'navigate') { res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('샘플 파일은 제작보드 안에서만 볼 수 있습니다.'); }
  if (p.endsWith('/')) p += 'index.html';
  const file = path.normalize(path.join(ROOT, p));
  if (!file.startsWith(ROOT + path.sep)) { res.writeHead(403); return res.end(); }

  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Not found'); }
    const ext = path.extname(file).toLowerCase();
    const etag = `"${st.size.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}"`;
    const head = {
      'Content-Type': TYPES[ext] || 'application/octet-stream',
      // 샘플 파일·ffmpeg 라이브러리는 바뀔 일이 드물어 하루 동안 다시 묻지 않음 (나머지는 배포 즉시 반영되게 매번 확인)
      'Cache-Control': /^\/(sample\/files|app\/vendor)\//.test(p) ? 'public, max-age=86400' : 'no-cache',
      'Accept-Ranges': 'bytes',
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
    // 영상·소리: 필요한 구간만 보냄 → 건너뛰기(탐색)가 전체 내려받기를 기다리지 않음
    const range = !wantGz && req.headers.range && /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
    if (range) {
      let a = range[1] === '' ? Math.max(0, st.size - +range[2]) : +range[1], b = range[1] !== '' && range[2] !== '' ? Math.min(+range[2], st.size - 1) : st.size - 1;
      if (a >= st.size || a > b) { res.writeHead(416, { ...head, 'Content-Range': `bytes */${st.size}` }); return res.end(); }
      res.writeHead(206, { ...head, 'Content-Range': `bytes ${a}-${b}/${st.size}`, 'Content-Length': b - a + 1 });
      if (req.method === 'HEAD') return res.end();
      return fs.createReadStream(file, { start: a, end: b }).pipe(res);
    }
    res.writeHead(200, { ...head, 'Content-Length': st.size });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  });
}).listen(PORT, '0.0.0.0', () => console.log(`제작보드 웹: http://0.0.0.0:${PORT}`));
