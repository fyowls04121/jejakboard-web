/* 제작보드 웹 — 브라우저 저장소(IndexedDB)의 파일을 /app/vfs/<프로젝트>/<경로> 주소로 보여 주는 서비스 워커
   (영상 구간 재생을 위해 Range 요청을 지원) */
const DB = 'jejakboard', VER = 1;
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

let dbP = null;
function db() {
  if (dbP) return dbP;
  dbP = new Promise((res, rej) => {
    const r = indexedDB.open(DB, VER);
    r.onupgradeneeded = () => { const d = r.result; if (!d.objectStoreNames.contains('files')) d.createObjectStore('files'); if (!d.objectStoreNames.contains('kv')) d.createObjectStore('kv'); };
    r.onsuccess = () => { const d = r.result; d.onversionchange = () => { d.close(); dbP = null; }; res(d); };
    r.onerror = () => { dbP = null; rej(r.error); };
  });
  return dbP;
}
async function getRec(key) {
  const d = await db();
  return new Promise((res, rej) => { const q = d.transaction('files').objectStore('files').get(key); q.onsuccess = () => res(q.result || null); q.onerror = () => rej(q.error); });
}
const TYPES = { mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mkv: 'video/x-matroska', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp', mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', aac: 'audio/aac', ogg: 'audio/ogg', flac: 'audio/flac', txt: 'text/plain; charset=utf-8', csv: 'text/csv; charset=utf-8', md: 'text/markdown; charset=utf-8', json: 'application/json; charset=utf-8', xml: 'application/xml; charset=utf-8' };
const typeOf = k => TYPES[(k.split('.').pop() || '').toLowerCase()] || 'application/octet-stream';

self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  const at = u.pathname.indexOf('/app/vfs/');
  if (u.origin !== location.origin || at < 0) return;
  e.respondWith((async () => {
    let key;
    try { key = decodeURIComponent(u.pathname.slice(at + 9)); } catch { return new Response('bad path', { status: 400 }); }
    const rec = await getRec(key).catch(() => null);
    if (!rec || !rec.blob) return new Response('파일이 없습니다', { status: 404 });
    const blob = rec.blob, size = blob.size, type = typeOf(key);
    const range = e.request.headers.get('range');
    const base = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' };
    if (range) {
      const m = /bytes=(\d*)-(\d*)/.exec(range);
      let a = m && m[1] !== '' ? +m[1] : 0, b = m && m[2] !== '' ? +m[2] : size - 1;
      if (m && m[1] === '' && m[2] !== '') { a = Math.max(0, size - +m[2]); b = size - 1; }
      b = Math.min(b, size - 1);
      if (a >= size || a > b) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
      return new Response(blob.slice(a, b + 1), { status: 206, headers: { ...base, 'Content-Range': `bytes ${a}-${b}/${size}`, 'Content-Length': String(b - a + 1) } });
    }
    return new Response(blob, { status: 200, headers: { ...base, 'Content-Length': String(size) } });
  })());
});
