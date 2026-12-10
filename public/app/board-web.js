/* 제작보드 웹 — 데스크톱 앱(Electron)의 window.board API를 브라우저 안에서 그대로 제공
   · 프로젝트 파일: IndexedDB (서버로 올라가지 않음)  · 화면 표시: 서비스 워커 /app/vfs/…
   · 영상 처리: ffmpeg.wasm (브라우저 안에서 실행)    · 폴더 열기 → ZIP으로 내려받기 */
(() => {
'use strict';
const WEB_VERSION = '1.0 웹 (데스크톱 0.33 기반)';
const LIMIT = { file: 500 * 1024 * 1024, project: 2 * 1024 * 1024 * 1024 }; // 웹 버전 용량 기준
const MB_ = n => n >= 1073741824 ? +(n / 1073741824).toFixed(1) + 'GB' : (n / 1048576).toFixed(n < 10485760 ? 1 : 0) + 'MB';
const START = new URLSearchParams(location.search).has('start'); // ?start = 시작 화면(프로젝트 목록)부터
const NEW = new URLSearchParams(location.search).has('new'); // ?new = 새 프로젝트 만들기 화면
const SAMPLE_TITLE = '샘플';
const isSampleTitle = t => t === SAMPLE_TITLE || /^샘플 — /.test(t || ''); // 예전 샘플 이름('샘플 — …')도 샘플로
const SAMPLE = new URLSearchParams(location.search).has('sample'); // ?sample = 샘플 프로젝트 바로 열기
const DIR = '/project';                    // 앱 화면에서 쓰는 프로젝트 폴더 경로
const VIDEO_RE = /\.(mp4|mov|m4v|webm)$/i;
const MB_KIND = n => /\.(mp4|mov|m4v|webm|mkv|avi|wmv|mpg|mpeg)$/i.test(n) ? 'video' : /\.(png|jpe?g|webp|gif|bmp)$/i.test(n) ? 'image' : /\.(mp3|wav|m4a|aac|ogg|flac)$/i.test(n) ? 'audio' : null;
const sanitize = s => String(s).replace(/[\\/:*?"<>|]/g, '_').replace(/\s+/g, ' ').trim();
const extOf = n => { const m = /\.[^./]+$/.exec(n); return m ? m[0] : ''; };
const baseOf = n => n.split('/').pop();
const stemOf = n => { const b = baseOf(n), e = extOf(b); return e ? b.slice(0, -e.length) : b; };
const stamp = (sec) => { const n = new Date(), p2 = v => String(v).padStart(2, '0'); return `${n.getFullYear()}${p2(n.getMonth() + 1)}${p2(n.getDate())}-${p2(n.getHours())}${p2(n.getMinutes())}${sec ? p2(n.getSeconds()) : ''}`; };
const enc = new TextEncoder();

/* ================= IndexedDB ================= */
let dbP = null;
function db() {
  if (dbP) return dbP;
  dbP = new Promise((res, rej) => {
    const r = indexedDB.open('jejakboard', 1);
    r.onupgradeneeded = () => { const d = r.result; if (!d.objectStoreNames.contains('files')) d.createObjectStore('files'); if (!d.objectStoreNames.contains('kv')) d.createObjectStore('kv'); };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  return dbP;
}
async function tx(store, mode, fn) {
  const d = await db();
  return new Promise((res, rej) => { const t = d.transaction(store, mode), s = t.objectStore(store); let out; const r = fn(s); if (r) r.onsuccess = () => { out = r.result; }; t.oncomplete = () => res(out); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error || new Error('저장소 작업이 취소되었습니다 (저장 공간이 부족할 수 있습니다)')); });
}
const kvGet = k => tx('kv', 'readonly', s => s.get(k));
const kvSet = (k, v) => tx('kv', 'readwrite', s => s.put(v, k));
const kvDel = k => tx('kv', 'readwrite', s => s.delete(k));

/* 프로젝트 목록 — 여러 프로젝트를 이 브라우저에 둘 수 있음 */
let PID = null;
const projList = async () => (await kvGet('projects')) || [];
async function projTouch(id, title, extra) { const L = await projList(); const i = L.findIndex(x => x.id === id); const e = { id, title, updated: Date.now(), ...(extra || {}) }; if (i >= 0) L[i] = { ...L[i], ...e }; else L.unshift(e); await kvSet('projects', L); }
// 저장 버튼을 누르기 전의 새 프로젝트(draft)는 목록에 안 보임 · 지울 때는 파일까지 지움
async function projKeep(id) { const L = await projList(); const x = L.find(p => p.id === id); if (x && x.draft) { delete x.draft; await kvSet('projects', L); } }
async function projDrop(id) { const keep = PID; PID = id; try { await VFS.rm(''); await kvDel('proj:' + id); await kvDel('bak:' + id); await kvDel(dirsKey()); } finally { PID = keep; } await kvSet('projects', (await projList()).filter(x => x.id !== id)); }

/* 가상 파일 시스템 — 키: <프로젝트 id>/<상대 경로> */
const fkey = rel => PID + '/' + rel;
const VFS = {
  get: rel => tx('files', 'readonly', s => s.get(fkey(rel))),
  async blob(rel) { const r = await VFS.get(rel); return r ? r.blob : null; },
  async exists(rel) { return !!(await tx('files', 'readonly', s => s.getKey(fkey(rel)))); },
  put: (rel, blob) => tx('files', 'readwrite', s => s.put({ blob, size: blob.size, mtime: Date.now() }, fkey(rel))),
  del: rel => tx('files', 'readwrite', s => s.delete(fkey(rel))),
  async keys(prefix) { // prefix: '' = 전체, 'a/b' = 그 폴더 안
    const lo = PID + '/' + (prefix ? prefix + '/' : ''), all = await tx('files', 'readonly', s => s.getAllKeys(IDBKeyRange.bound(lo, lo + '￿')));
    return (all || []).map(k => k.slice(PID.length + 1));
  },
  async rm(rel) { const ks = await VFS.keys(rel); ks.push(rel); await tx('files', 'readwrite', s => { for (const k of ks) s.delete(fkey(k)); }); await dirsDel(rel); },
  async move(a, b) { const r = await VFS.get(a); if (!r) return; await VFS.put(b, r.blob); await VFS.del(a); },
  async size() { let n = 0; const lo = PID + '/'; await new Promise(async (res, rej) => { const d = await db(); const c = d.transaction('files').objectStore('files').openCursor(IDBKeyRange.bound(lo, lo + '￿')); c.onsuccess = () => { const cur = c.result; if (!cur) return res(); n += cur.value.size || 0; cur.continue(); }; c.onerror = () => rej(c.error); }); return n; },
};
// 빈 폴더 기억 (파일이 없어도 보이게)
const dirsKey = () => 'dirs:' + PID;
async function dirsAll() { return new Set((await kvGet(dirsKey())) || []); }
async function dirsAdd(rel) { const s = await dirsAll(); let p = rel; while (p) { s.add(p); p = p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : ''; } await kvSet(dirsKey(), [...s]); }
async function dirsDel(rel) { const s = await dirsAll(); for (const d of [...s]) if (d === rel || d.startsWith(rel + '/')) s.delete(d); await kvSet(dirsKey(), [...s]); }
async function uniqueRel(rel) { if (!(await VFS.exists(rel))) return rel; const dir = rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/') + 1) : '', st = stemOf(rel), ex = extOf(rel); let n = 2; while (await VFS.exists(`${dir}${st}_${n}${ex}`)) n++; return `${dir}${st}_${n}${ex}`; }

const vfsUrl = rel => location.origin + '/app/vfs/' + [PID, ...rel.split('/')].map(encodeURIComponent).join('/');
const fresh = u => u + '?v=' + Date.now();

/* ================= 용량 검사 ================= */
function checkSize(files) {
  const big = files.filter(f => f.size > LIMIT.file);
  if (big.length) {
    uiAlert(`웹 버전에서는 파일 하나에 ${MB_(LIMIT.file)}까지 넣을 수 있습니다.\n\n너무 큰 파일 (${big.length}개):\n${big.map(f => `· ${f.name} — ${MB_(f.size)}`).join('\n')}\n\n영상을 낮은 해상도로 줄이거나 구간을 나눠서 넣어 주세요.\n(설치형 앱으로 발전하면 용량 제한 없이 쓸 수 있게 만들 예정입니다)`);
  }
  return files.filter(f => f.size <= LIMIT.file);
}
async function checkProjectRoom(add) {
  const used = await VFS.size();
  if (used + add > LIMIT.project) { await uiAlert(`웹 버전에서는 프로젝트 하나에 ${MB_(LIMIT.project)}까지 넣을 수 있습니다.\n지금 ${MB_(used)} + 새 파일 ${MB_(add)}\n\n쓰지 않는 생성 영상이나 테이크를 지우거나, 프로젝트를 나눠 주세요.`); return false; }
  return true;
}

/* ================= 형식 검사 — 화면에서 재생되고, 내보낼 때 쓰는 변환기(ffmpeg.wasm)도 읽을 수 있는 파일만 받음 ================= */
const FMT_HELP = '영상은 mp4(H.264), 이미지는 png·jpg·webp, 소리는 mp3·wav·m4a로 다시 저장해서 넣어 주세요.\n(편집 프로그램·인코더에서 ‘H.264 / MP4’로 내보내면 됩니다. ProRes·AV1·AVI·WMV 등은 받지 않습니다.)';
function playTest(blob, kind) { // 브라우저가 실제로 첫 화면·소리를 읽는지 (10초 안에 답이 없으면 통과로 봄)
  return new Promise(res => {
    const el = document.createElement(kind === 'audio' ? 'audio' : 'video'); el.muted = true; el.preload = 'auto';
    const url = URL.createObjectURL(blob); let done = false;
    const end = v => { if (done) return; done = true; clearTimeout(t); try { el.removeAttribute('src'); el.load(); } catch {} URL.revokeObjectURL(url); res(v); };
    const t = setTimeout(() => end(true), 10000);
    el.onloadeddata = () => end(kind === 'audio' || el.videoWidth > 0);
    el.onerror = () => end(false);
    el.src = url;
  });
}
async function mediaProblem(blob, name) {
  const kind = MB_KIND(name);
  if (!kind) return null;
  if (kind === 'image') { try { const bm = await createImageBitmap(blob); bm.close(); return null; } catch { return '이 브라우저에서 열 수 없는 이미지입니다'; } }
  if (!(await playTest(blob, kind))) return kind === 'audio' ? '이 브라우저에서 재생할 수 없는 소리 형식입니다' : '이 브라우저에서 재생할 수 없는 영상 형식(코덱)입니다';
  // 내보내기(생성 패키지 · 프리미어 · 프리비즈 잘라 붙이기)에서 쓰는 변환기로 첫 장면을 실제로 풀어 봄
  const sel = kind === 'audio' ? ['-map', '0:a:0', '-t', '0.2'] : ['-map', '0:v:0', '-frames:v', '1'];
  const probe = async () => { try { return await runFF(['-i', '/in/src', ...sel, '-f', 'null', '-'], { src: blob }, [], { allowFail: true }); } catch { return null; } };
  const read = x => !!x && /Input #0/.test(x.logs.join('\n')); // 변환기가 파일을 실제로 열었는지
  let r = await probe(); if (!r) return null; // 변환기를 못 불러온 경우는 막지 않음
  if (!read(r)) { ffKill(); r = await probe(); if (!read(r)) return null; } // 앞 작업(생성 패키지 등) 뒤 변환기가 엉킨 경우: 새로 띄워 한 번 더 — 그래도 못 열면 파일 탓이 아니므로 막지 않음
  // 종료 코드는 앞서 실패한 작업 뒤에 틀리게 나올 수 있어서 로그로 판정 (실제로 풀린 장면·소리가 있고 오류 줄이 없어야 통과)
  const L = r.logs.join('\n'), head = L.split(/Output #0/)[0];
  const bad = /Error while decoding|Could not find codec|not found|Invalid data found|does not contain any stream|matches no streams/i.test(L);
  const okOut = kind === 'audio' ? /time=\d+:\d+:[\d.]+/.test(L) : /frame=\s*[1-9]/.test(L);
  if (r.code !== 0) ffKill(); // 실패 뒤 변환기 상태가 망가져 다음 작업까지 틀어지지 않게 새로 띄움
  if (okOut && !bad) return null;
  const m = (kind === 'audio' ? /Stream #0:\d+[^\n]*?Audio: (\w+)/ : /Stream #0:\d+[^\n]*?Video: (\w+)/).exec(head);
  return `내보내기에 쓰는 변환기가 읽지 못하는 ${kind === 'audio' ? '소리' : '영상'} 형식입니다${m ? ` (${m[1]})` : ''}`;
}
// items: [{ blob, name, ... }] → 쓸 수 있는 것만 돌려주고, 뺀 파일은 이유와 함께 한 번에 알림
async function mediaFilter(items) {
  const ok = [], bad = []; let k = 0;
  const media = items.filter(x => MB_KIND(x.name));
  for (const x of items) {
    if (!MB_KIND(x.name)) { ok.push(x); continue; }
    k++; if (media.length > 1 || x.blob.size > 20e6) busy(`파일 형식 확인 중… ${k}/${media.length}`);
    const why = await mediaProblem(x.blob, x.name).catch(() => null);
    if (why) bad.push(`· ${x.name} — ${why}`); else ok.push(x);
  }
  busy(null);
  if (bad.length) await uiAlert(`지원하지 않는 파일 형식이라 넣지 않았습니다 (${bad.length}개)\n\n${bad.join('\n')}\n\n여기서 재생은 되더라도 내보내기에서 빠지면 작업한 의미가 없어서 미리 막습니다.\n${FMT_HELP}`);
  return ok;
}
const filesOk = async fs => (await mediaFilter(fs.map(f => ({ blob: f, name: f.name, f })))).map(x => x.f);

/* ================= 파일 고르기 · 내려받기 ================= */
function pickFiles(accept, multiple) {
  return new Promise(res => {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = accept || ''; inp.multiple = !!multiple; inp.style.display = 'none';
    let done = false; const fin = v => { if (done) return; done = true; inp.remove(); res(v); };
    inp.onchange = () => fin([...inp.files]);
    inp.addEventListener('cancel', () => fin([]));
    window.addEventListener('focus', () => setTimeout(() => { if (!inp.files || !inp.files.length) setTimeout(() => fin([]), 1500); }, 300), { once: true });
    document.body.appendChild(inp); inp.click();
  });
}
const ACC_VIDEO = 'video/mp4,video/quicktime,video/webm,.mp4,.mov,.m4v,.webm';
const ACC_IMAGE = 'image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp';
const ACC_MEDIA = ACC_VIDEO + ',' + ACC_IMAGE + ',.gif,.mp3,.wav,.m4a,audio/*';
function download(blob, name) { if (name !== 'app_errors.log') noExport(); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }

/* 끌어다 놓은 파일 — 앱은 ‘경로’로 다루므로 임시 경로를 붙여 둠 */
const DROPS = new Map(); let dropN = 0;
function pathOf(f) { if (!f) return ''; const id = 'd' + (++dropN); DROPS.set(id, f); return `/drop/${id}/${f.name}`; }
// 경로 → 파일(Blob). 프로젝트 안(/project/…) · 끌어다 놓은 파일(/drop/…) · 연결한 PC 폴더(/pc/…)
async function fileAt(p) {
  if (p.startsWith('/drop/')) { const f = DROPS.get(p.split('/')[2]); return f ? { blob: f, name: f.name } : null; }
  if (p.startsWith(DIR + '/')) { const rel = p.slice(DIR.length + 1), b = await VFS.blob(rel); return b ? { blob: b, name: baseOf(rel), rel } : null; }
  if (p.startsWith('/pc/')) { const h = await pcHandle(p); if (!h || h.kind !== 'file') return null; const f = await h.getFile(); return { blob: f, name: f.name }; }
  if (p.startsWith(SMP + '/')) { const rel = p.slice(SMP.length + 1), m = await smpList(); if (!m.files.some(f => f.rel === rel)) return null; const r = await fetch(await smpUrl(rel)); if (!r.ok) return null; return { blob: await r.blob(), name: baseOf(rel) }; }
  return null;
}
// 파일 패널 맨 위 ‘샘플 프로젝트’: 서버에 둔 연습용 파일(읽기 전용) · 타임라인·프로젝트로 끌면 프로젝트로 복사됨
const SMP = '/smp', SMP_BASE = '/sample/paper/';
let smpMan = null;
const smpList = () => smpMan || (smpMan = fetch(SMP_BASE + 'manifest.json', { cache: 'no-cache' }).then(r => r.json()).then(m => ({ rev: m.rev || 0, files: (m.files || []).map(([rel, size]) => ({ rel, size })) })).catch(e => { smpMan = null; throw e; }));
const smpUrl = async rel => SMP_BASE + rel.split('/').map(encodeURIComponent).join('/') + '?v=' + (await smpList()).rev;
const relOfPath = p => p.startsWith(DIR + '/') ? p.slice(DIR.length + 1) : p === DIR ? '' : null;

/* ================= ZIP (압축 없이 묶기 · 읽기) ================= */
const CRC_T = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crcUpd(c, u8) { c = c ^ 0xFFFFFFFF; for (let i = 0; i < u8.length; i++) c = CRC_T[(c ^ u8[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
async function crcBlob(b) { let c = 0; const CH = 8 << 20; for (let o = 0; o < b.size; o += CH) { checkCancel(); c = crcUpd(c, new Uint8Array(await b.slice(o, o + CH).arrayBuffer())); } return c; }
async function makeZip(entries, onProg) { // entries: [{name, blob}]
  const parts = [], cd = []; let off = 0;
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i], nameB = enc.encode(e.name), size = e.blob.size, crc = await crcBlob(e.blob);
    if (off + size > 0xFFFFFFF0) throw new Error('ZIP 파일이 4GB를 넘습니다. 나눠서 내려받아 주세요.');
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, 0, true); lh.setUint32(10, 0x00210000, true);
    lh.setUint32(14, crc, true); lh.setUint32(18, size, true); lh.setUint32(22, size, true); lh.setUint16(26, nameB.length, true); lh.setUint16(28, 0, true);
    parts.push(lh.buffer, nameB, e.blob); cd.push({ nameB, crc, size, off }); off += 30 + nameB.length + size;
    if (onProg) onProg(i + 1, entries.length);
  }
  const cdStart = off; let cdSize = 0;
  for (const c of cd) {
    const h = new DataView(new ArrayBuffer(46));
    h.setUint32(0, 0x02014b50, true); h.setUint16(4, 20, true); h.setUint16(6, 20, true); h.setUint16(8, 0x0800, true); h.setUint16(10, 0, true); h.setUint32(12, 0x00210000, true);
    h.setUint32(16, c.crc, true); h.setUint32(20, c.size, true); h.setUint32(24, c.size, true); h.setUint16(28, c.nameB.length, true); h.setUint32(42, c.off, true);
    parts.push(h.buffer, c.nameB); cdSize += 46 + c.nameB.length;
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, cd.length, true); end.setUint16(10, cd.length, true); end.setUint32(12, cdSize, true); end.setUint32(16, cdStart, true);
  parts.push(end.buffer);
  return new Blob(parts, { type: 'application/zip' });
}
async function readZip(blob) {
  const tail = Math.min(blob.size, 65557), buf = new DataView(await blob.slice(blob.size - tail).arrayBuffer());
  let e = -1; for (let i = tail - 22; i >= 0; i--) if (buf.getUint32(i, true) === 0x06054b50) { e = i; break; }
  if (e < 0) throw new Error('ZIP 파일을 읽을 수 없습니다');
  const n = buf.getUint16(e + 10, true), cdSize = buf.getUint32(e + 12, true), cdOff = buf.getUint32(e + 16, true);
  const cd = new DataView(await blob.slice(cdOff, cdOff + cdSize).arrayBuffer()), dec = new TextDecoder();
  const out = {}; let o = 0;
  for (let i = 0; i < n; i++) {
    const method = cd.getUint16(o + 10, true), size = cd.getUint32(o + 20, true), nl = cd.getUint16(o + 28, true), xl = cd.getUint16(o + 30, true), cl = cd.getUint16(o + 32, true), lho = cd.getUint32(o + 42, true);
    const name = dec.decode(new Uint8Array(cd.buffer, o + 46, nl)); o += 46 + nl + xl + cl;
    out[name] = { lho, size, method };
  }
  return { blob, idx: out };
}
async function zipEntry(z, name) {
  const ent = z.idx[name]; if (!ent) return null;
  const lh = new DataView(await z.blob.slice(ent.lho, ent.lho + 30).arrayBuffer());
  const start = ent.lho + 30 + lh.getUint16(26, true) + lh.getUint16(28, true), raw = z.blob.slice(start, start + ent.size);
  if (ent.method === 8) return await new Response(raw.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob();
  return raw;
}

/* ================= 작업 취소 ================= */
let jobCancel = false, jobActive = false;
class Cancelled extends Error { constructor() { super('취소했습니다'); this.cancelled = true; } }
const checkCancel = () => { if (jobCancel) throw new Cancelled(); };

/* ================= ffmpeg.wasm (브라우저 안에서 영상 처리) ================= */
let ffP = null, ffQ = Promise.resolve(), ffLog = null, ffInst = null;
function ff() {
  if (ffP) return ffP;
  ffP = (async () => {
    const { FFmpeg } = await import('./vendor/ffmpeg/index.js');
    const f = new FFmpeg(); f.on('log', ({ message }) => { if (ffLog) ffLog.push(message); });
    const base = new URL('./vendor/core/', location.href).href;
    await f.load({ coreURL: base + 'ffmpeg-core.js', wasmURL: base + 'ffmpeg-core.wasm' });
    ffInst = f; return f;
  })();
  ffP.catch(() => { ffP = null; });
  return ffP;
}
function ffKill() { try { if (ffInst) ffInst.terminate(); } catch {} ffInst = null; ffP = null; }
// args 안의 입력은 /in/<이름>, 출력은 /<이름> 으로 씀
function runFF(args, inputs = {}, outputs = [], opts = {}) {
  const job = ffQ.then(async () => {
    checkCancel();
    const f = await ff(); const names = Object.keys(inputs); let mounted = false;
    try {
      if (names.length) { try { await f.createDir('/in'); } catch {} await f.mount('WORKERFS', { blobs: names.map(n => ({ name: n, data: inputs[n] })) }, '/in'); mounted = true; }
      for (const [n, data] of Object.entries(opts.write || {})) await f.writeFile(n, data);
      ffLog = []; const code = await f.exec(opts.quiet === false ? args : ['-hide_banner', ...args]); const logs = ffLog; ffLog = null;
      checkCancel();
      const out = {}; for (const n of outputs) { try { out[n] = await f.readFile(n); } catch { out[n] = null; } try { await f.deleteFile(n); } catch {} }
      if (opts.allowFail !== true && code !== 0 && outputs.length && outputs.some(n => !out[n] || !out[n].length)) throw new Error(logs.slice(-3).join(' ') || ('ffmpeg ' + code));
      return { code, logs, out };
    } finally {
      for (const n of Object.keys(opts.write || {})) { try { await f.deleteFile(n); } catch {} }
      if (mounted) { try { await f.unmount('/in'); } catch {} }
    }
  });
  ffQ = job.catch(() => {});
  return job;
}
const durOfLogs = logs => { const m = /Duration:\s*(\d+):(\d+):([\d.]+)/.exec(logs.join('\n')); return m ? (+m[1]) * 3600 + (+m[2]) * 60 + (+m[3]) : null; };
async function probe(blob) {
  const r = await runFF(['-i', '/in/src'], { src: blob }, [], { allowFail: true }); const L = r.logs.join('\n');
  const v = /Stream #[^\n]*Video:[^\n]*?(\d{2,5})x(\d{2,5})[^\n]*?([\d.]+) fps/.exec(L);
  return { duration: durOfLogs(r.logs) || 0, width: v ? +v[1] : 1920, height: v ? +v[2] : 1080, dimOk: !!v, fps: v ? +v[3] : 24, audio: /Stream #[^\n]*Audio:/.test(L), video: /Stream #[^\n]*Video:/.test(L) };
}
// 이미지: 크기만 읽고 길이는 넉넉히 (프리미어에서 정지 화면으로 원하는 만큼 늘림)
async function probeImg(blob) { let w = 1920, h = 1080; try { const bm = await createImageBitmap(blob); w = bm.width; h = bm.height; bm.close(); } catch {} return { duration: 3600, width: w, height: h, fps: 24, audio: false, video: true, still: true }; }

/* ================= 브라우저 영상 디코더로 프레임 뽑기 (썸네일·필름스트립) ================= */
function loadVideo(blob) {
  return new Promise((res, rej) => {
    const v = document.createElement('video'); v.muted = true; v.preload = 'auto'; v.playsInline = true; v.src = URL.createObjectURL(blob);
    v.onloadedmetadata = () => res(v); v.onerror = () => { URL.revokeObjectURL(v.src); rej(new Error('이 브라우저에서 열 수 없는 영상 형식입니다')); };
  });
}
function seekTo(v, t) { return new Promise(res => { const done = () => { v.removeEventListener('seeked', done); res(); }; v.addEventListener('seeked', done); v.currentTime = Math.max(0, Math.min(t, (v.duration || 0) - 0.001)); setTimeout(done, 4000); }); }
function grab(v, h, q = 0.72) { const H = h, W = Math.max(2, Math.round(v.videoWidth / v.videoHeight * H / 2) * 2) || Math.round(H * 16 / 9); const c = document.createElement('canvas'); c.width = W; c.height = H; c.getContext('2d').drawImage(v, 0, 0, W, H); return new Promise(r => c.toBlob(r, 'image/jpeg', q)); }
const freeVideo = v => { try { URL.revokeObjectURL(v.src); v.removeAttribute('src'); v.load(); } catch {} };

/* ================= 이벤트 ================= */
const LIS = {};
const emit = (ch, d) => { for (const fn of LIS[ch] || []) { try { fn(d); } catch (e) { console.error(e); } } };

/* ================= 프로젝트 ================= */
const SEED_PRESETS = {"seedance25":{"kind":"video","name":"Seedance 2.5","minSec":4,"maxSec":30,"fixed":[],"maxImages":30,"maxVideos":10,"maxAudio":10,"note":"ByteDance. 4~30초, 최대 4K. 참조 이미지 30장 · 영상 10개 · 오디오 10개까지. 긴 구간·여러 샷을 한 번에."},"kling4":{"kind":"video","name":"Kling 4.0","minSec":3,"maxSec":30,"fixed":[],"maxImages":10,"maxVideos":5,"maxAudio":0,"note":"Kuaishou. 3~30초, 최대 4K. 참조 이미지 10장 · 영상 5개까지(입력 합계 15개)."},"veo31":{"kind":"video","name":"Veo 3.1","minSec":4,"maxSec":8,"fixed":[4,6,8],"maxImages":3,"maxVideos":0,"maxAudio":0,"note":"Google. 4·6·8초, 1080p, 소리 포함. 짧고 완성도 높은 컷에. 참조 이미지 3장까지."},"wan3":{"kind":"video","name":"Wan 3.0","minSec":2,"maxSec":30,"fixed":[],"maxImages":4,"maxVideos":0,"maxAudio":0,"note":"Alibaba. 2~30초, 1080p, 소리 포함. 참조 개수는 쓰는 서비스에서 확인하세요."},"minimax_h3":{"kind":"video","name":"MiniMax H3","minSec":5,"maxSec":15,"fixed":[],"maxImages":9,"maxVideos":3,"maxAudio":3,"note":"MiniMax. 5~15초, 최대 2K. 참조 이미지 9장 · 영상 3개 · 오디오 3개까지."}};
let DATA = null; // 마지막으로 저장한 프로젝트 내용
// 샘플(참가자의 실무 작품 일부)은 밖으로 내보내지 못하게 잠금: 생성 패키지 · 프리미어 · ZIP · 공유 · 파일 내려받기 · PC 폴더 저장 모두
const LOCK_MSG = '샘플 프로젝트는 참가자의 실무 작품이라 밖으로 내보낼 수 없습니다. 내가 만든 프로젝트에서는 내보내기가 모두 됩니다.';
const sampleLocked = () => !!DATA && (DATA.sampleRev != null || isSampleTitle(DATA.title));
function noExport() { if (sampleLocked()) { const e = new Error(LOCK_MSG); e.locked = true; throw e; } }
async function projectInfo(data) {
  DATA = data;
  const prevOk = data.previs ? await VFS.exists(data.previs) : false;
  return { dir: DIR, dirUrl: location.origin + '/app/vfs/' + encodeURIComponent(PID) + '/', data, previsUrl: prevOk ? fresh(vfsUrl(data.previs)) : null, previsPath: data.previs || null, ffmpeg: 'ffmpeg.wasm', version: WEB_VERSION, reelV2: false, reelV3: false };
}
async function openProject(id) {
  PID = id; localStorage.setItem('jb-web-pid', id);
  const data = await kvGet('proj:' + id); if (!data) throw new Error('프로젝트를 찾을 수 없습니다');
  await projTouch(id, data.title);
  return projectInfo(data);
}
let saveChain = Promise.resolve();
function save(data) {
  saveChain = saveChain.then(async () => { DATA = data; await kvSet('proj:' + PID, data); await projTouch(PID, data.title || '제목 없음'); });
  return saveChain.then(() => true);
}
async function backup(kind) {
  await saveChain.catch(() => {});
  const tag = kind === 'manual' ? '수동저장' : '자동저장', name = `프로젝트_${tag}_${stamp(true)}.json`, k = 'bak:' + PID;
  const L = (await kvGet(k)) || []; L.push({ name, at: Date.now(), data: DATA }); const keep = L.filter(x => x.name.includes(tag)).slice(-12).concat(L.filter(x => !x.name.includes(tag)));
  await kvSet(k, keep);
  if (kind === 'manual') await projKeep(PID);
  return { name, at: new Date().toISOString() };
}
async function newProjectId() { return 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }

/* 컷 목록 만들기 (새 프로젝트) */
function blankCut(id, scene, a, b) { return { id, scene, desc: '', shot: '', loc: '', snd: '', dialog: [], cast: [], srcIn: +a.toFixed(4), srcOut: +b.toFixed(4), len: null, fit: 'speed', status: '대기', tool: '', prompt: '', notes: '', refs: [], plan: '', marks: {}, costume: '' }; }
// 원래 작품 전용 자동 고침(배치도·3D 프리비즈 교체)은 새 프로젝트·가져온 프로젝트에 돌지 않게 표시
const DONE_MIG = { modelsV3: 1, modelsV4: 1, placeV1: 1, placeS01v2: 1, placeS01v3: 1, reelV2: 1, reelV3: 1 };
function projectFrom(title, cuts, previs, on) {
  const scenes = [...new Set(cuts.map(c => c.scene))].map(id => ({ id, title: '', costume: '' }));
  const presets = JSON.parse(JSON.stringify(SEED_PRESETS));
  if (on && on.length) for (const [k, p] of Object.entries(presets)) { if (on.includes(k)) delete p.off; else p.off = true; }
  const first = Object.keys(presets).find(k => !presets[k].off && presets[k].kind === 'video') || Object.keys(presets).find(k => !presets[k].off);
  return { version: 1, title, previs: previs || '', scenes, cuts, refs: {}, units: [], presets, lastTool: first, nextUnit: 1, ...DONE_MIG };
}

/* ================= 시작 화면 (프로젝트 고르기 · 새로 만들기 · 샘플) ================= */
const WCSS = `
.wl{position:fixed;inset:0;z-index:9999;background:var(--bg);overflow:auto;display:flex;justify-content:center;padding:40px 20px}
.wl *{box-sizing:border-box}.wl-in{width:min(920px,100%)}
.wl h1{font-size:26px;margin:0 0 4px}.wl h2{font-size:16px;margin:0 0 10px}.wl .sub{color:var(--muted);margin:0 0 22px}
.wl-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:14px;margin-bottom:18px}
.wl-card{background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:18px;display:flex;flex-direction:column;gap:10px}
.wl-card p{margin:0;color:var(--muted);font-size:13px}.wl-card .btn{align-self:flex-start}
.wl label{display:flex;flex-direction:column;gap:4px;font-size:12px;color:var(--muted)}
.wl input[type=text],.wl input[type=number]{background:var(--panel2);border:1px solid var(--line);border-radius:5px;padding:7px 9px;color:var(--fg)}
.wl .opt{display:flex;gap:8px;align-items:flex-start;font-size:13px;color:var(--fg);flex-direction:row}
.wl .opt input{margin-top:3px}.wl .opt small{display:block;color:var(--muted);font-size:12px}
.wl-list{display:flex;flex-direction:column;gap:6px}.wl-item{display:flex;align-items:center;gap:10px;background:var(--panel2);border:1px solid var(--line);border-radius:6px;padding:8px 10px}
.wl-item b{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.wl-item small{color:var(--muted)}
.wl-limit{background:color-mix(in srgb,var(--warn) 12%,var(--panel));border:1px solid color-mix(in srgb,var(--warn) 45%,var(--line));border-radius:10px;padding:14px 16px;margin-bottom:18px;font-size:13px}
.wl-limit b{color:var(--warn)}.wl-limit ul{margin:6px 0 0;padding-left:18px}
.wl-msg{min-height:18px;font-size:12px;color:var(--warn)}
.wl a{color:var(--accent)}
.wl-models{display:flex;flex-direction:column;gap:8px}.wl-mrow{display:flex;flex-wrap:wrap;gap:6px;align-items:center}.wl-mrow>span{width:72px;font-size:12px;color:var(--muted)}
.wl .wl-mc{display:inline-flex;flex-direction:row;align-items:center;gap:6px;border:1px solid var(--line);background:var(--panel2);color:var(--muted);border-radius:999px;padding:5px 12px;font-size:13px;cursor:pointer}
.wl-mc input{display:none}.wl-mc:has(input:checked){border-color:var(--accent);color:var(--fg);background:color-mix(in srgb,var(--accent) 16%,var(--panel2))}
.wl-mc:has(input:checked)::before{content:"✓";color:var(--accent);font-weight:700}
.wl-busy{position:fixed;inset:0;z-index:10000;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;color:#fff;font-size:15px;text-align:center;padding:20px}`;
function busy(msg) { let el = document.getElementById('wlBusy'); if (msg == null) { if (el) el.remove(); return; } if (!el) { el = document.createElement('div'); el.id = 'wlBusy'; el.className = 'wl-busy'; document.body.appendChild(el); } el.textContent = msg; }
const escH = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
/* ================= 유리 창 확인 · 알림 · 이름 입력 (브라우저 기본 창 대신) =================
   uiAlert(글) · uiConfirm(글, {ok, cancel, danger}) → true/false · uiPrompt(글, 기본값) → 글자 또는 null */
function uiDialog(msg, o = {}) {
  return new Promise(res => {
    const prev = document.activeElement, wrap = document.createElement('div');
    wrap.className = 'jb-dlg'; wrap.innerHTML = `<div class="jb-dlg-card" role="${o.kind === 'alert' ? 'alertdialog' : 'dialog'}" aria-modal="true" aria-labelledby="jbDlgMsg">
      ${o.title ? `<h3>${escH(o.title)}</h3>` : ''}<p id="jbDlgMsg"></p>${o.kind === 'prompt' ? '<input type="text" class="jb-dlg-in" aria-labelledby="jbDlgMsg">' : ''}
      <div class="jb-dlg-act">${o.kind === 'alert' ? '' : `<button class="btn" type="button" data-v="0">${escH(o.cancel || '취소')}</button>`}${o.alt ? `<button class="btn" type="button" data-v="2">${escH(o.alt)}</button>` : ''}<button class="btn primary${o.danger ? ' danger' : ''}" type="button" data-v="1">${escH(o.ok || '확인')}</button></div></div>`;
    wrap.querySelector('p').textContent = String(msg ?? '');
    const inp = wrap.querySelector('input'); if (inp) inp.value = o.value ?? '';
    const close = v => { document.removeEventListener('keydown', key, true); wrap.classList.add('jb-out'); setTimeout(() => wrap.remove(), 170); try { prev && prev.focus && prev.focus(); } catch {} res(o.kind === 'prompt' ? (v ? inp.value : null) : o.kind === 'alert' ? undefined : v === 2 ? 'alt' : !!v); };
    const key = e => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(0); }
      else if (e.key === 'Enter' && !e.isComposing && (e.target === inp || !e.target.closest('.jb-dlg-act'))) { e.preventDefault(); e.stopPropagation(); close(1); }
      else if (e.key === 'Tab') { const f = [...wrap.querySelectorAll('input,button')], i = f.indexOf(document.activeElement); e.preventDefault(); f[(i + (e.shiftKey ? -1 : 1) + f.length) % f.length].focus(); }
      else if (!wrap.contains(e.target)) e.stopPropagation(); // 창이 떠 있는 동안 단축키(Space 재생 등)가 뒤에서 돌지 않게
    };
    wrap.addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (b) close(+b.dataset.v); else if (e.target === wrap && o.kind !== 'alert') close(0); });
    document.addEventListener('keydown', key, true);
    document.body.appendChild(wrap);
    if (inp) { inp.focus(); inp.select(); } else wrap.querySelector('[data-v="1"]').focus();
  });
}
function fadeHide(el) {
  if (!el || el._fadeHide) return; el._fadeHide = 1;
  const d = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'hidden'); let t = 0;
  Object.defineProperty(el, 'hidden', { configurable: true, get() { return d.get.call(this) || this.classList.contains('jb-out'); }, set(v) {
    clearTimeout(t);
    if (!v) { this.classList.remove('jb-out'); d.set.call(this, false); return; }
    if (d.get.call(this) || this.classList.contains('jb-out')) { d.set.call(this, true); return; }
    this.classList.add('jb-out'); t = setTimeout(() => { d.set.call(this, true); this.classList.remove('jb-out'); }, 170);
  } });
}
window.fadeHide = fadeHide;
document.addEventListener('DOMContentLoaded', () => document.querySelectorAll('.modal,#toast').forEach(fadeHide));
window.uiAlert = (msg, o) => uiDialog(msg, { ...o, kind: 'alert' });
window.uiConfirm = (msg, o) => uiDialog(msg, { ...o, kind: 'confirm' });
window.uiDialog = uiDialog;
window.uiPrompt = (msg, value, o) => uiDialog(msg, { ...o, kind: 'prompt', value });
function limitHtml() {
  return `<div class="wl-limit"><b>웹 버전 안내 — 용량 제한</b> 이 웹사이트는 대회 양식에 맞춘 체험판입니다. 파일은 서버로 올라가지 않고 <b>이 브라우저 안에만</b> 저장됩니다.
  <ul><li>파일 하나 <b>${MB_(LIMIT.file)}</b>까지, 프로젝트 하나 <b>${MB_(LIMIT.project)}</b>까지 (브라우저 저장 공간 기준) — 파일 하나에 1080p 영상 약 4~8분, 4K 약 1분 30초. AI 생성 클립(5~10초)은 수백 개도 넉넉합니다</li>
  <li>넣을 수 있는 형식: 영상 <b>mp4·mov·m4v·webm</b> (어느 PC에서나 되는 H.264 mp4 권장) · 이미지 png·jpg·webp · 소리 mp3·wav·m4a — 확장자가 맞아도 안의 영상 방식이 ProRes·AV1처럼 재생이나 내보내기가 안 되면 넣을 때 막습니다</li>
  <li>영상 자르기·묶기는 브라우저 안(ffmpeg.wasm)에서 돌아가서 데스크톱 앱보다 느립니다. 4K 영상을 길게 쓰면 몇 분씩 걸리거나 멈출 수 있으니 3D 프리비즈는 1080p 이하를 권장합니다</li>
  <li>다른 컴퓨터·브라우저로 옮길 때는 <b>프로젝트 ZIP으로 받기</b> → 다른 곳에서 <b>프로젝트 ZIP 열기</b></li>
  <li>앞으로 설치형 앱으로 발전시켜, 대용량 이미지·영상 파일도 용량 제한 없이 첨부하게 만들 계획입니다</li></ul></div>`;
}
async function welcome(msg, mode) {
  if (!document.getElementById('wlCss')) { const st = document.createElement('style'); st.id = 'wlCss'; st.textContent = WCSS; document.head.appendChild(st); }
  let list = await projList();
  return new Promise(resolve => {
    const el = document.createElement('div'); el.className = 'wl'; el.id = 'wl';
    el.innerHTML = `<div class="wl-in">
      <p class="sub" style="margin:0 0 6px"><a href="/">← 소개 페이지</a></p>
      <h1>생성형 AI 영상 제작보드</h1>
      <p class="sub">${'컷마다 레퍼런스·프리비즈·프롬프트를 한 화면에서 관리하고, 생성형 AI 모델에 넣을 ‘생성 패키지’를 자동으로 정리합니다.'}</p>
      ${msg ? `<p class="wl-msg">${escH(msg)}</p>` : ''}
      ${limitHtml()}
      ${(list = list.filter(p => !p.draft)).length ? `<div class="wl-card" style="margin-bottom:14px"><h2>이 브라우저에 저장된 프로젝트</h2><div class="wl-list">${list.map(p => `<div class="wl-item"><b>${escH(p.title || '제목 없음')}</b><small>${new Date(p.updated).toLocaleString('ko-KR')}</small><button class="btn sm primary" data-open="${p.id}">열기</button><button class="btn sm danger" data-del="${p.id}">삭제</button></div>`).join('')}</div></div>` : ''}
      <div class="wl-grid">
        <div class="wl-card"><h2>샘플 프로젝트로 둘러보기</h2><p>참가자가 실제로 작업 중인 작품 ‘변학도를 거절해야 하는데 너무 잘생겼습니다’의 컷 7개(약 35초)입니다. 3D 프리비즈 · 레퍼런스 · 프롬프트 · 생성 영상이 다 들어 있어 바로 눌러 볼 수 있습니다.</p><button class="btn primary" id="wlSample">샘플 열기</button></div>
        <div class="wl-card"><h2>프로젝트 ZIP 열기</h2><p>‘프로젝트 ZIP으로 받기’로 저장한 파일을 다시 엽니다. 다른 컴퓨터에서 하던 작업을 이어갈 때 씁니다.</p><button class="btn" id="wlZip">ZIP 파일 고르기</button></div>
      </div>
      <div class="wl-card" id="wlNew" style="border-color:var(--accent)"><h2>새 프로젝트 시작</h2><p>빈 프로젝트가 바로 열립니다. 프리비즈 영상 넣기 · 컷 나누기 · 생성형 AI 모델 고르기는 작업 화면 안의 ‘처음 시작하기’ 안내를 따라 하면 됩니다.</p><button class="btn primary" id="wlGo">빈 프로젝트로 시작 →</button></div>
    </div>`;
    document.body.appendChild(el);
    const $w = id => el.querySelector('#' + id), say = t => { $w('wlMsg').textContent = t; };
    const done = async info => { el.remove(); resolve(info); };
    el.querySelectorAll('[data-open]').forEach(b => b.onclick = async () => { busy('여는 중…'); try { const p = list.find(x => x.id === b.dataset.open); done(await (p && p.title === SAMPLE_TITLE ? openSample() : openProject(b.dataset.open))); } catch (e) { uiAlert(e.message); } busy(null); });
    el.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
      const p = list.find(x => x.id === b.dataset.del); if (!(await uiConfirm(`‘${p.title}’ 프로젝트와 그 안의 파일을 이 브라우저에서 지웁니다.\n되돌릴 수 없습니다. 필요하면 먼저 ‘프로젝트 ZIP으로 받기’를 해 두세요.`, { title: '프로젝트 지우기', ok: '지우기', danger: true }))) return;
      busy('지우는 중…'); await projDrop(p.id); busy(null); el.remove(); resolve(await welcome());
    });
    $w('wlSample').onclick = async () => { try { done(await openSample()); } catch (e) { busy(null); uiAlert('샘플을 열지 못했습니다: ' + e.message); } };
    $w('wlZip').onclick = async () => { const [f] = await pickFiles('.zip,application/zip', false); if (!f) return; if (f.size > LIMIT.project) { uiAlert(`웹 버전에서는 프로젝트 하나에 ${MB_(LIMIT.project)}까지 넣을 수 있습니다.\n이 ZIP은 ${MB_(f.size)}라 열 수 없습니다.\n\n쓰지 않는 영상을 빼고 다시 받거나, 프로젝트를 나눠 주세요.`); return; } try { done(await importProjectZip(f)); } catch (e) { busy(null); uiAlert('열지 못했습니다: ' + e.message); } };
    $w('wlGo').onclick = async () => { try { busy('새 프로젝트를 여는 중…'); done(await createBlank()); } catch (er) { uiAlert('만들지 못했습니다: ' + er.message); } busy(null); };
  });
}
// 빈 프로젝트 바로 만들기 — 나머지는 작업 화면 안 ‘처음 시작하기’ 안내에서
async function createBlank() {
  const L0 = await projList(); let title = '새 프로젝트', n = 2; while (L0.some(x => x.title === title)) title = '새 프로젝트 ' + n++;
  PID = await newProjectId();
  const data = projectFrom(title, [blankCut('S01_C0010', 'S01', 0, 3)], '');
  data.lockScen = false; data.lockPlan = false; // 새 프로젝트는 잠금 풀린 채로 — 바로 적고, 필요하면 직접 잠금
  data.arPick = true; // 처음 열 때 화면 비율부터 고르게
  for (const [k, p] of Object.entries((await kvGet('myModels')) || {})) if (!data.presets[k] && p.kind !== 'image') data.presets[k] = { ...p, custom: true }; // 직접 추가해 둔 모델
  for (const d of ['미디어', '프리비즈', '레퍼런스/캐릭터', '레퍼런스/배경', '레퍼런스/소품', '생성단위', '생성영상']) await dirsAdd(d);
  await kvSet('proj:' + PID, data); await projTouch(PID, title, { draft: true });
  localStorage.setItem('jb-guide-' + PID, '1');
  return openProject(PID);
}
/* 프로젝트 ZIP 받기 · 열기 */
const SKIP_DIR = /^\.(cache|backup)(\/|$)/;
async function projectZip(prefix) {
  noExport();
  const keys = (await VFS.keys(prefix)).filter(k => !SKIP_DIR.test(k));
  const entries = []; for (const k of keys) { const b = await VFS.blob(k); if (b) entries.push({ name: k, blob: b }); }
  if (!prefix) entries.unshift({ name: '프로젝트.json', blob: new Blob([JSON.stringify({ ...DATA, webExport: { at: new Date().toISOString(), version: WEB_VERSION } }, null, 1)], { type: 'application/json' }) });
  return entries;
}
async function importProjectZip(file) {
  busy('ZIP을 읽는 중…');
  const z = await readZip(file), pj = Object.keys(z.idx).find(n => n.split('/').pop() === '프로젝트.json');
  if (!pj) throw new Error('프로젝트.json이 없는 ZIP입니다 (제작보드에서 받은 프로젝트 ZIP을 골라 주세요)');
  const base = pj.slice(0, -'프로젝트.json'.length), data = JSON.parse(await (await zipEntry(z, pj)).text()); delete data.webExport; for (const [k, v] of Object.entries(DONE_MIG)) if (data[k] == null) data[k] = v;
  PID = await newProjectId(); const names = Object.keys(z.idx).filter(n => n.startsWith(base) && n !== pj && !n.endsWith('/'));
  let k = 0; for (const n of names) { k++; busy(`파일 넣는 중… ${k}/${names.length}`); await VFS.put(n.slice(base.length), await zipEntry(z, n)); }
  await kvSet('proj:' + PID, data); await projTouch(PID, data.title || '가져온 프로젝트'); busy(null);
  return openProject(PID);
}
// 샘플은 늘 최신 1개만: 받은 파일이 최신이면 그것을 열고(내용은 처음 상태로), 바뀌었거나 여러 개면 지우고 새로 받음
async function openSample() {
  const S = (await projList()).filter(x => x.title === SAMPLE_TITLE || x.title === SAMPLE_TITLE + ' (이전 버전)');
  const cur = await (await fetch('/sample/project.json', { cache: 'no-cache' })).json().catch(() => null);
  if (cur) { cur.lockScen = true; cur.lockPlan = true; cur.lockPrompt = true; cur.lockRefs = true; } // 샘플은 탭의 잠금을 모두 잠근 채로 시작
  let keep = null;
  for (const s of S) { const mine = await kvGet('proj:' + s.id); if (!keep && s.title === SAMPLE_TITLE && mine && (!cur || (mine.sampleRev || 0) === (cur.sampleRev || 0))) keep = s; }
  for (const s of S) if (s !== keep) { try { await projDrop(s.id); } catch {} }
  // 샘플은 열 때마다 처음 상태로 (둘러보다 끌어 늘린 컷 길이 등이 남아 ‘부족’처럼 보이지 않게)
  if (keep && cur) await kvSet('proj:' + keep.id, cur);
  return keep ? openProject(keep.id) : loadSample();
}
async function loadSample() {
  busy('샘플 프로젝트를 받는 중…');
  const man = await (await fetch('/sample/manifest.json', { cache: 'no-cache' })).json();
  PID = await newProjectId(); let k = 0;
  const q = [...man.files], one = async () => { for (let rel; (rel = q.shift());) { const r = await fetch('/sample/files/' + rel.split('/').map(encodeURIComponent).join('/') + '?v=' + (man.rev || 0)); /* 샘플이 바뀌면 캐시된 옛 파일 대신 새 파일 */ if (!r.ok) throw new Error(rel + ' 파일을 받지 못했습니다'); await VFS.put(rel, await r.blob()); k++; busy(`샘플 파일 받는 중… ${k}/${man.files.length}`); } };
  await Promise.all(Array.from({ length: Math.min(6, q.length) }, one));
  const data = await (await fetch('/sample/project.json', { cache: 'no-cache' })).json();
  data.lockScen = true; data.lockPlan = true; data.lockPrompt = true; data.lockRefs = true; // 샘플은 탭의 잠금을 모두 잠근 채로 시작
  for (const d of ['미디어', '생성단위', '생성영상']) await dirsAdd(d);
  await kvSet('proj:' + PID, data); await projTouch(PID, data.title); busy(null);
  return openProject(PID);
}

/* ================= 미디어 브라우저: 연결한 PC 폴더 (File System Access API) ================= */
const PCH = new Map(); // id → 디렉터리 핸들
async function pcRestore() { const L = (await kvGet('pcdirs')) || []; for (const x of L) PCH.set(x.id, x.h); }
async function pcHandle(p) { // /pc/<id>/a/b
  const parts = p.split('/').slice(2).filter(Boolean); if (!parts.length) return null;
  let h = PCH.get(parts[0]); if (!h) return null;
  if (h.queryPermission && (await h.queryPermission({ mode: 'read' })) !== 'granted') { try { if ((await h.requestPermission({ mode: 'read' })) !== 'granted') return null; } catch { return null; } }
  for (let i = 1; i < parts.length; i++) { const n = parts[i]; try { h = await h.getDirectoryHandle(n); } catch { try { h = await h.getFileHandle(n); } catch { return null; } } }
  return h;
}
const pcUrls = []; const pcUrl = f => { const u = URL.createObjectURL(f); pcUrls.push(u); if (pcUrls.length > 400) URL.revokeObjectURL(pcUrls.shift()); return u; };
let pcLast = 0;
async function pcConnect() {
  if (!window.showDirectoryPicker) { uiAlert('이 브라우저는 PC 폴더 연결을 지원하지 않습니다.\n크롬이나 엣지를 쓰거나, ＋ 버튼으로 파일을 골라 가져오세요.'); return null; }
  if (Date.now() - pcLast < 4000) return null; pcLast = Date.now(); // 창이 연달아 뜨지 않게
  let h; try { h = await window.showDirectoryPicker({ mode: 'read' }); } catch { return null; }
  for (const [oid, oh] of PCH) { try { if (await oh.isSameEntry(h)) return { id: oid, name: oh.name }; } catch {} } // 이미 연결한 폴더면 그대로
  const id = 'f' + Date.now().toString(36); PCH.set(id, h);
  const L = (await kvGet('pcdirs')) || []; L.push({ id, name: h.name, h }); await kvSet('pcdirs', L.slice(-12));
  return { id, name: h.name };
}

/* ================= window.board ================= */
const B = {};
// 이미 프로젝트에 들어 있는 파일도 같은 형식 검사 (형식 검사가 생기기 전에 넣은 파일) — 한 번 본 파일은 크기로 기억해 다시 안 봄
B.scanMedia = async onStep => {
  if (sampleLocked()) return [];
  const key = 'fmtchk:' + PID, memo = (await kvGet(key)) || {}, keep = {}, bad = [];
  const rels = (await VFS.keys('')).filter(r => MB_KIND(r) && !/^(\.|편집_프리미어\/|생성단위\/)/.test(r));
  let k = 0;
  for (const rel of rels) {
    const rec = await VFS.get(rel); if (!rec || !rec.blob) continue;
    const sig = String(rec.blob.size); let why;
    if (memo[rel] && memo[rel].sig === sig) why = memo[rel].why;
    else { k++; if (onStep) onStep(k); why = await mediaProblem(rec.blob, baseOf(rel)).catch(() => null) || ''; }
    keep[rel] = { sig, why }; if (why) bad.push({ rel, why });
  }
  await kvSet(key, keep);
  return bad;
};
B.loadStage = '';
B.load = async () => {
  B.loadStage = '브라우저 파일 연결(서비스 워커) 준비';
  await swReady;
  B.loadStage = '이 브라우저에 저장된 프로젝트 목록 읽기';
  await pcRestore().catch(() => {});
  const last = localStorage.getItem('jb-web-pid');
  // 저장 안 한 새 프로젝트는 다시 열 때(새로고침)만 남기고 나머지는 정리 · 예전 샘플(이전 버전·예전 작품 샘플)도 정리
  const reopen = !SAMPLE && !NEW && !START ? last : null;
  for (const p of await projList()) if ((p.draft && p.id !== reopen) || (isSampleTitle(p.title) && p.title !== SAMPLE_TITLE)) { try { await projDrop(p.id); } catch {} }
  const L = await projList();
  B.loadStage = '프로젝트 열기';
  if (SAMPLE) { try { return await openSample(); } catch (e) { busy(null); return welcome('샘플을 열지 못했습니다: ' + e.message); } }
  if (NEW) { try { return await createBlank(); } catch (e) { return welcome('새 프로젝트를 만들지 못했습니다: ' + e.message); } }
  B.loadStage = '';
  if (last && L.some(x => x.id === last) && !START) { try { return await (L.find(x => x.id === last).title === SAMPLE_TITLE ? openSample() : openProject(last)); } catch {} }
  return welcome();
};
B.save = save;
B.isDraft = async () => !!((await projList()).find(x => x.id === PID) || {}).draft;
B.backup = backup;
B.changeDir = async () => { await saveChain.catch(() => {}); return welcome(); };
B.renameProject = async name => { name = String(name || '').trim(); if (!name) throw new Error('이름이 비어 있습니다'); DATA.title = name; await save(DATA); return projectInfo(DATA); };
B.open = async rel => { // 폴더 열기 → ZIP으로 받기 · 파일 → 새 탭
  if (sampleLocked()) { uiAlert(LOCK_MSG); return ''; }
  rel = rel || '';
  if (rel && await VFS.exists(rel)) { window.open(vfsUrl(rel), '_blank'); return ''; }
  if (rel) { try { const r = await outSave(rel, true); if (r && r.ok) { const t = window.__boardWeb && window.__boardWeb.toast; const m = `PC 폴더 ‘${r.name}’ 안 ${rel}에 저장했습니다${r.n ? ` (파일 ${r.n}개)` : ''}`; if (t) t(m, 5000); else uiAlert(m); return ''; } } catch (e) { uiAlert(e.message); return ''; } }
  const name = (rel ? sanitize(rel.split('/').pop()) : sanitize(DATA.title || '프로젝트')) + '.zip';
  busy('ZIP 파일로 묶는 중…');
  try {
    let entries = await projectZip(rel);
    // 프리미어 XML: 영상도 같은 폴더 구조로 함께 넣음 (XML은 편집_프리미어/, 영상은 원래 경로)
    if (rel === '편집_프리미어' && lastPremiere) { for (const r of lastPremiere) { const b = await VFS.blob(r.rel); if (b && !entries.some(e => e.name === r.as)) entries.push({ name: r.as, blob: b }); } }
    else if (rel) entries = entries.map(e => ({ ...e, name: e.name.slice(rel.length + 1) }));
    if (!entries.length) { busy(null); uiAlert('아직 이 폴더에 파일이 없습니다.'); return ''; }
    download(await makeZip(entries), name);
  } finally { busy(null); }
  return '';
};
B.choosePrevis = async () => {
  const fs = await filesOk(checkSize(await pickFiles(ACC_VIDEO, false))); if (!fs.length) return null;
  const f = fs[0], rel = await uniqueRel('프리비즈/' + sanitize(f.name)); await VFS.put(rel, f); thumbCacheClear();
  return { rel, url: fresh(vfsUrl(rel)), path: DIR + '/' + rel };
};
// 직접 추가한 생성형 AI 모델 — 이 브라우저의 모든 프로젝트에서 씀
/* ================= PC 프로젝트 폴더 (크롬·엣지): 내보낸 파일을 ZIP 대신 맞는 폴더에 바로 저장 =================
   설정 탭에서 폴더를 한 번 고르면 그 안에 프로젝트 폴더 구조를 만들고, 생성 패키지·프리미어 XML·공유 파일을 같은 경로로 씀 */
const OUT_TREE = ['미디어', '프리비즈', '레퍼런스/캐릭터', '레퍼런스/배경', '레퍼런스/소품', '생성단위', '생성영상', '편집_프리미어', '공유'];
const outKey = () => 'outdir:' + PID;
async function outGet() { try { return (await kvGet(outKey())) || null; } catch { return null; } }
async function outPerm(h, ask) {
  if (!h.queryPermission) return true;
  if ((await h.queryPermission({ mode: 'readwrite' })) === 'granted') return true;
  if (!ask) return false;
  try { return (await h.requestPermission({ mode: 'readwrite' })) === 'granted'; } catch { return false; }
}
async function outDir(root, rel) { let h = root; for (const n of String(rel || '').split('/').filter(Boolean)) h = await h.getDirectoryHandle(n, { create: true }); return h; }
async function outFile(root, rel, blob) {
  noExport();
  const parts = rel.split('/'), name = parts.pop(), d = await outDir(root, parts.join('/'));
  const fh = await d.getFileHandle(name, { create: true });
  if (blob.size > 2e6) { try { const f = await fh.getFile(); if (f.size === blob.size) return false; } catch {} } // 큰 영상·이미지는 이미 같은 파일이면 건너뜀
  const w = await fh.createWritable(); await w.write(blob); await w.close(); return true;
}
// rel 폴더(예: '생성단위', '편집_프리미어')의 파일을 PC 폴더의 같은 경로로 씀 → { ok, name, n } · { denied } · null(연결 안 됨)
async function outSave(rel, ask) {
  const o = await outGet(); if (!o || !o.h) return null;
  if (!(await outPerm(o.h, ask))) return { denied: true, name: o.name };
  let entries = await projectZip(rel);
  if (rel === '생성단위') { const b2 = await VFS.blob('장면구성표_전체.csv'); if (b2) entries.push({ name: '장면구성표_전체.csv', blob: b2 }); }
  if (rel === '편집_프리미어' && lastPremiere) for (const r of lastPremiere) { const b2 = await VFS.blob(r.rel); if (b2 && !entries.some(e => e.name === r.as)) entries.push({ name: r.as, blob: b2 }); }
  if (!entries.length) return { ok: true, name: o.name, n: 0 };
  let n = 0;
  try { for (let k = 0; k < entries.length; k++) { busy(`PC 폴더에 저장하는 중… ${k + 1}/${entries.length}`); await outFile(o.h, entries[k].name, entries[k].blob); n++; } }
  catch (e) { busy(null); throw new Error('PC 폴더에 쓰지 못했습니다: ' + e.message); }
  busy(null);
  return { ok: true, name: o.name, n };
}
B.outSupported = () => !!window.showDirectoryPicker;
B.outInfo = async () => { const o = await outGet(); if (!o || !o.h) return null; return { name: o.name, granted: await outPerm(o.h, false) }; };
B.outConnect = async () => {
  if (!window.showDirectoryPicker) { uiAlert('이 브라우저는 PC 폴더에 바로 저장하는 기능을 지원하지 않습니다.\n크롬이나 엣지에서 열거나, ZIP으로 받아 주세요.'); return null; }
  let h; try { h = await window.showDirectoryPicker({ id: 'jb-out', mode: 'readwrite', startIn: 'documents' }); } catch { return null; }
  if (!(await outPerm(h, true))) return null;
  try { for (const d of OUT_TREE) await outDir(h, d); } catch (e) { uiAlert('이 폴더에는 쓸 수 없습니다: ' + e.message); return null; }
  await kvSet(outKey(), { name: h.name, h });
  return { name: h.name };
};
B.outForget = async () => { await kvSet(outKey(), null); return true; };
B.outSave = outSave;
B.myModels = async () => (await kvGet('myModels')) || {};
B.saveMyModel = async (k, p) => { const m = (await kvGet('myModels')) || {}; if (p) m[k] = { ...p, off: undefined, custom: true }; else delete m[k]; await kvSet('myModels', m); };
B.addRef = async group => {
  const fs = await filesOk(checkSize(await pickFiles(ACC_IMAGE, true))); if (!fs.length) return [];
  if (!(await checkProjectRoom(fs.reduce((a, f) => a + f.size, 0)))) return [];
  const out = []; for (const f of fs) { const rel = await uniqueRel(`레퍼런스/${group}/${sanitize(f.name)}`); await VFS.put(rel, f); out.push({ file: rel, name: stemOf(f.name) }); }
  return out;
};
// 끌어다 놓은 이미지 → 레퍼런스 폴더로 복사
B.addRefPaths = async (group, paths) => {
  const fs = []; for (const p of paths || []) { const x = await fileAt(p); if (x) fs.push(new File([x.blob], x.name)); }
  const ok = await filesOk(checkSize(fs)); if (!ok.length) return [];
  if (!(await checkProjectRoom(ok.reduce((a, f) => a + f.size, 0)))) return [];
  const out = []; for (const f of ok) { const rel = await uniqueRel(`레퍼런스/${group}/${sanitize(f.name)}`); await VFS.put(rel, f); out.push({ file: rel, name: stemOf(f.name) }); }
  return out;
};
async function importTakeFiles(unitFolder, files) {
  files = await filesOk(checkSize(files.filter(f => VIDEO_RE.test(f.name) || /\.(png|jpe?g|webp)$/i.test(f.name)))); if (!files.length) return [];
  if (!(await checkProjectRoom(files.reduce((a, f) => a + f.size, 0)))) return [];
  const out = []; for (const f of files) { const rel = await uniqueRel('생성영상/' + unitFolder + '/' + sanitize(f.name)); await VFS.put(rel, f); out.push({ file: rel, name: baseOf(rel), at: Date.now() }); }
  return out;
}
B.importTakes = async folder => importTakeFiles(folder, await pickFiles(ACC_VIDEO + ',' + ACC_IMAGE, true));
B.importTakePaths = async (folder, paths) => { const fs = []; for (const p of paths || []) { const x = await fileAt(p); if (!x) continue; if (x.rel && x.rel.startsWith('생성영상/' + folder + '/')) continue; fs.push(new File([x.blob], x.name)); } return importTakeFiles(folder, fs); };
B.setPrevisPath = async p => {
  const x = await fileAt(p); if (!x || !VIDEO_RE.test(x.name)) throw new Error('영상 파일을 찾을 수 없습니다');
  if (x.rel) return { rel: x.rel, url: fresh(vfsUrl(x.rel)), path: p };
  if (x.blob.size > LIMIT.file) throw new Error(`웹 버전은 파일 하나 ${MB_(LIMIT.file)}까지입니다 (${MB_(x.blob.size)})`);
  if (!(await mediaFilter([{ blob: x.blob, name: x.name }])).length) throw new Error('지원하지 않는 파일 형식입니다');
  const rel = await uniqueRel('프리비즈/' + sanitize(x.name)); await VFS.put(rel, x.blob); thumbCacheClear();
  return { rel, url: fresh(vfsUrl(rel)), path: DIR + '/' + rel };
};
B.pathOf = pathOf;
// 영상 길이만 빨리 읽기 (썸네일 없이)
const PDUR = new Map(); // 파일 패널에서 끌어올 때 놓일 길이를 미리 보여 주려고 (경로 → 길이)
B.pathDur = async p => { if (PDUR.has(p)) return PDUR.get(p); const x = await fileAt(p); if (!x) return null; const v = await Promise.race([loadVideo(x.blob), new Promise((_, rj) => setTimeout(() => rj(new Error('timeout')), 8000))]); const d = v.duration; freeVideo(v); const r = isFinite(d) && d > 0 ? d : null; PDUR.set(p, r); return r; };
// 영상에서 장면이 바뀌는 시간(초) 찾기 — 컷 자동 나누기에 씀. 작게 줄여서 프레임끼리 비교 (thr: 0~1, 클수록 확실히 바뀐 곳만)
B.detectCuts = async (rel, thr = 0.3, onStep) => {
  const bl = (await VFS.blob(rel)) || ((await fileAt(rel)) || {}).blob; if (!bl) throw new Error('파일을 찾을 수 없습니다');
  const dur = await B.mediaDur(rel).catch(() => null);
  const tick = setInterval(() => { if (!onStep || !ffLog || !dur) return; for (let k = ffLog.length - 1; k >= 0 && k > ffLog.length - 40; k--) { const m = /time=(\d+):(\d+):([\d.]+)/.exec(ffLog[k]); if (m) { onStep(Math.min(.99, ((+m[1]) * 3600 + (+m[2]) * 60 + (+m[3])) / dur)); break; } } }, 400);
  let r; try { r = await runFF(['-i', '/in/src', '-an', '-sn', '-vf', `scale=192:-2,select='gt(scene,${thr})',showinfo`, '-f', 'null', '-'], { src: bl }, [], { allowFail: true }); } finally { clearInterval(tick); }
  if (r.code !== 0 && !r.logs.some(l => /pts_time:/.test(l))) { ffKill(); throw new Error('영상을 읽지 못했습니다'); }
  const ts = []; for (const l of r.logs) { const m = /pts_time:([\d.]+)/.exec(l); if (m) ts.push(+m[1]); }
  return ts.sort((a, b) => a - b);
};
B.mediaDur = async rel => { const bl = await VFS.blob(rel); if (!bl) return null; const v = await Promise.race([loadVideo(bl), new Promise((_, rj) => setTimeout(() => rj(new Error('timeout')), 15000))]); const d = v.duration; freeVideo(v); return isFinite(d) && d > 0 ? d : null; };

/* 컷 썸네일 */
let thumbVid = null;
const thumbCacheClear = async () => { for (const k of await VFS.keys('.cache/thumbs')) await VFS.del(k); };
B.makeThumbs = async (list, previsRel) => {
  const b = await VFS.blob(previsRel); if (!b) return {};
  const out = {}; let v = null;
  try {
    for (const { key, t } of list) {
      const rel = `.cache/thumbs/${key}.jpg`;
      if (!(await VFS.exists(rel))) { if (!v) v = await loadVideo(b); await seekTo(v, t + 0.02); const j = await grab(v, 180); if (!j) continue; await VFS.put(rel, j); }
      out[key] = vfsUrl(rel); emit('thumbs:progress', { key, url: out[key] });
    }
  } catch (e) { console.warn('썸네일', e); } finally { if (v) freeVideo(v); }
  return out;
};

/* 생성 영상 필름스트립 */
B.takeStrip = async rel => {
  const r = await VFS.get(rel); if (!r) return null;
  const key = (rel + '|' + r.size + '|' + r.mtime).split('').reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7).toString(36);
  const dir = '.cache/takes/' + key, metaRel = dir + '/meta.json';
  const mb = await VFS.blob(metaRel); if (mb) { const m = JSON.parse(await mb.text()); return { ...m, frames: m.frames.map(f => vfsUrl(dir + '/' + f)) }; }
  let v; try { v = await loadVideo(r.blob); } catch { return { duration: null, step: 1, frames: [] }; }
  const duration = v.duration, frames = [];
  try { for (let i = 0; i < Math.min(600, Math.ceil(duration)); i++) { await seekTo(v, i + 0.5); const j = await grab(v, 96, 0.6); if (!j) continue; const f = `f_${String(i + 1).padStart(3, '0')}.jpg`; await VFS.put(dir + '/' + f, j); frames.push(f); } }
  finally { freeVideo(v); }
  await VFS.put(metaRel, new Blob([JSON.stringify({ duration, step: 1, frames })]));
  return { duration, step: 1, frames: frames.map(f => vfsUrl(dir + '/' + f)) };
};

/* 오디오 파형 */
const waveMem = new Map();
B.audioWave = async file => {
  const x = file.startsWith('/') ? await fileAt(file) : (await VFS.blob(file)) ? { blob: await VFS.blob(file), rel: file } : null;
  if (!x) return { none: true, missing: true };
  const key = file + '|' + x.blob.size; if (waveMem.has(key)) return waveMem.get(key);
  let r;
  try {
    if (x.blob.size > 300 * 1048576) throw new Error('big');
    const AC = window.OfflineAudioContext || window.webkitOfflineAudioContext, ac = new AC(1, 2, 44100);
    const buf = await ac.decodeAudioData(await x.blob.arrayBuffer()); const ch = buf.getChannelData(0), W = 2400, H = 96, step = Math.max(1, Math.floor(ch.length / W));
    const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'); g.fillStyle = '#E6F2FF';
    for (let i = 0; i < W; i++) { let m = 0; for (let j = i * step, e = Math.min(ch.length, j + step); j < e; j += 4) { const a = Math.abs(ch[j]); if (a > m) m = a; } const h = Math.max(1, Math.sqrt(m) * H); g.fillRect(i, (H - h) / 2, 1, h); }
    const png = await new Promise(res => c.toBlob(res, 'image/png')); r = { url: URL.createObjectURL(png), dur: buf.duration };
  } catch { let dur = null; try { const v = await loadVideo(x.blob); dur = v.duration; freeVideo(v); } catch {} r = { none: true, dur }; }
  waveMem.set(key, r); return r;
};

/* CSV */
const csvCell = v => { const s = v == null ? '' : String(v); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
B.csv = async rows => '﻿' + rows.map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n';

/* ---------- 생성 패키지 ---------- */
const EX_ITEMS = ['prompt', 'settings', 'refs', 'previs', 'plan', 'cuts', 'info'];
const SLOT_OWN = { prompt: '설정값_프롬프트.txt', refs: '참조 이미지', previs: '참조 영상' }; // 설정값·프롬프트는 한 파일 (위: 설정값, 아래: 프롬프트)
const txt = s => new Blob([String(s).replace(/\r?\n/g, '\r\n')], { type: 'text/plain' });
async function renderPrevis(srcOf, pieces, ar) { // → Blob(mp4) | null · srcOf(file) → Blob · ar [W,H]
  const args = [], filters = [], ins = {}; let n = 0;
  const [AW, AH] = ar || [1920, 1080], k = 1280 / Math.max(AW, AH), W = Math.round(AW * k / 2) * 2, H = Math.round(AH * k / 2) * 2; // 긴 쪽 1280
  const fitF = fm => fm === 'fill' ? `scale=${W}:${H}` : fm === 'cover' ? `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H}` : `scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2`;
  for (const pc of pieces) {
    if (pc.dur <= 0.001) continue;
    const sb = pc.type === 'black' ? null : await srcOf(pc.file); let key = null;
    if (sb) { key = Object.keys(ins).find(k => ins[k] === sb) || 's' + Object.keys(ins).length; ins[key] = sb; }
    if (!sb) { args.push('-f', 'lavfi', '-t', pc.dur.toFixed(4), '-i', `color=c=black:s=${W}x${H}:r=24`); filters.push(`[${n}:v]fps=24,scale=${W}:${H},setsar=1,format=yuv420p,trim=duration=${pc.dur.toFixed(4)},setpts=PTS-STARTPTS[v${n}]`); }
    else if (pc.type === 'img') { args.push('-loop', '1', '-t', pc.dur.toFixed(4), '-i', '/in/' + key); filters.push(`[${n}:v]fps=24,${fitF(pc.fm)},setsar=1,format=yuv420p,trim=duration=${pc.dur.toFixed(4)},setpts=PTS-STARTPTS[v${n}]`); }
    else {
      const inDur = Math.max(1 / 24, pc.b - pc.a); args.push('-ss', pc.a.toFixed(4), '-t', (inDur + 0.05).toFixed(4), '-i', '/in/' + key);
      let f = `[${n}:v]trim=duration=${inDur.toFixed(4)},setpts=PTS-STARTPTS`; if (Math.abs(pc.speed - 1) > 1e-3) f += `,setpts=PTS/${pc.speed.toFixed(6)}`;
      f += `,fps=24,${fitF(pc.fm)},setsar=1,format=yuv420p`;
      if (pc.hold > 0.001) f += `,tpad=stop_mode=clone:stop_duration=${pc.hold.toFixed(4)}`;
      f += `,trim=duration=${pc.dur.toFixed(4)},setpts=PTS-STARTPTS[v${n}]`; filters.push(f);
    }
    n++;
  }
  if (!n) return null;
  const fc = filters.join(';') + ';' + Array.from({ length: n }, (_, i) => `[v${i}]`).join('') + `concat=n=${n}:v=1:a=0[out]`;
  const r = await runFF(['-loglevel', 'error', '-y', ...args, '-filter_complex', fc, '-map', '[out]', '-an', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '23', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', 'out.mp4'], ins, ['out.mp4']);
  return r.out['out.mp4'] ? new Blob([r.out['out.mp4']], { type: 'video/mp4' }) : null;
}
B.exportUnits = async payload => {
  noExport();
  const items = new Set(payload.items || EX_ITEMS), all = EX_ITEMS.every(x => items.has(x)), results = [], total = payload.units.length;
  const blobC = {}; const srcOf = async f => { f = f || payload.previs; if (!f) return null; if (!(f in blobC)) blobC[f] = await VFS.blob(f); return blobC[f]; };
  const P2 = (dir, rel) => dir + '/' + rel.split('/').map(sanitize).join('/');
  await dirsAdd('생성단위');
  for (let k = 0; k < total; k++) {
    const u = payload.units[k], dir = '생성단위/' + sanitize(u.folder);
    const step = msg => { checkCancel(); emit('export:progress', { k, total, folder: u.folder, msg }); };
    if (jobCancel) { results.push({ folder: u.folder, ok: false, cancelled: true, untouched: true }); continue; }
    try {
      // 같은 단위의 예전 폴더(이름이 바뀐 것) 정리
      const tops = new Set((await VFS.keys('생성단위')).map(x => x.split('/')[0]));
      for (const f of tops) if (f !== sanitize(u.folder) && f.startsWith(u.prefix + '_')) { if (all) await VFS.rm('생성단위/' + f); else for (const kk of await VFS.keys('생성단위/' + f)) await VFS.move('생성단위/' + f + '/' + kk, dir + '/' + kk); }
      step('예전 파일 정리 중');
      const slots = u.slots.filter(sl => !sl.cut || items.has('cuts'));
      if (all) await VFS.rm(dir);
      else {
        if (items.has('plan')) await VFS.rm(dir + '/배치도');
        if (items.has('info')) await VFS.rm(dir + '/참고');
        for (const sl of slots) for (const nm of ['프롬프트.txt', '설정값.txt']) if (items.has('prompt') || items.has('settings')) { const p = P2(dir, sl.dir + '/' + nm); await VFS.del(p); }
        for (const sl of slots) for (const [it, nm] of Object.entries(SLOT_OWN)) if (items.has(it) || (it === 'prompt' && items.has('settings'))) { const p = P2(dir, sl.dir + '/' + nm); await VFS.rm(p); await VFS.del(p); }
      }
      await dirsAdd(dir);
      step('문서 쓰는 중');
      const missing = [];
      for (const sl of slots) {
        const sd = P2(dir, sl.dir);
        if (items.has('prompt') || items.has('settings')) await VFS.put(sd + '/설정값_프롬프트.txt', txt(String(sl.settings).replace(/\s+$/, '') + '\n\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n[프롬프트] 아래 내용을 그대로 복사해 붙여 넣기\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n\n' + (String(sl.prompt || '').trim() || '(비어 있음 — 제작보드 생성 단위 탭에서 프롬프트를 쓰거나 붙여 넣으세요)')));
        if (items.has('refs')) for (const r of sl.refs) { const b = await VFS.blob(r.src); if (b) await VFS.put(sd + '/참조 이미지/' + sanitize(r.name) + extOf(r.src), b); else if (!missing.includes(r.src)) missing.push(r.src); }
        await dirsAdd(sd);
      }
      let previsOk = false, previsErr = null;
      if (items.has('previs') && payload.renderPrevis) {
        const made = {};
        try {
          let n = 0; const need = slots.filter(sl => sl.video && u.videos[sl.video]);
          for (const sl of need) {
            n++; step(`프리비즈 영상 만드는 중 ${n}/${need.length} (브라우저 안에서 처리 — 시간이 걸립니다)`);
            const out = P2(dir, sl.dir) + '/참조 영상/프리비즈.mp4';
            if (!made[sl.video]) made[sl.video] = await renderPrevis(srcOf, u.videos[sl.video], payload.ar);
            if (made[sl.video]) await VFS.put(out, made[sl.video]);
          }
          previsOk = !!made.unit;
          if (made.unit && items.has('info')) {
            const r = await runFF(['-loglevel', 'error', '-y', '-i', '/in/v', '-frames:v', '1', 'first.png'], { v: made.unit }, ['first.png'], { allowFail: true });
            if (r.out['first.png']) await VFS.put(dir + '/참고/첫프레임.png', new Blob([r.out['first.png']], { type: 'image/png' }));
            const r2 = await runFF(['-loglevel', 'error', '-y', '-sseof', '-0.1', '-i', '/in/v', '-update', '1', '-frames:v', '1', 'last.png'], { v: made.unit }, ['last.png'], { allowFail: true });
            if (r2.out['last.png']) await VFS.put(dir + '/참고/마지막프레임.png', new Blob([r2.out['last.png']], { type: 'image/png' }));
          }
        } catch (e) { if (e.cancelled) throw e; previsErr = e.message; }
      }
      if (items.has('info')) {
        await VFS.put(dir + '/참고/단위 요약.txt', txt(u.info.summary));
        await VFS.put(dir + '/참고/컷정보.csv', new Blob([u.info.cutsCsv]));
        await VFS.put(dir + '/참고/컷정보.md', new Blob([u.info.cutsMd]));
        await VFS.put(dir + '/참고/단위정보.json', new Blob([JSON.stringify(u.info.json, null, 1)]));
      }
      results.push({ folder: u.folder, rel: dir, ok: true, missing, previsOk, previsErr });
    } catch (e) {
      if (e.cancelled) { results.push({ folder: u.folder, ok: false, cancelled: true }); continue; }
      results.push({ folder: u.folder, ok: false, error: e.message });
    }
  }
  if (jobCancel) return results;
  await VFS.put('생성단위/_생성단위_목록.csv', new Blob([payload.summaryCsv]));
  await VFS.put('장면구성표_전체.csv', new Blob([payload.sheetCsv]));
  return results;
};

/* ---------- 프리미어 XML ---------- */
let lastPremiere = null;
const xe = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const rateXml = fps => { const nt = Math.abs(fps - Math.round(fps)) > 0.01; return `<rate><timebase>${Math.round(fps)}</timebase><ntsc>${nt ? 'TRUE' : 'FALSE'}</ntsc></rate>`; };
function speedFilter(pct) {
  return `<filter><effect><name>Time Remap</name><effectid>timeremap</effectid><effectcategory>motion</effectcategory><effecttype>motion</effecttype><mediatype>video</mediatype>` +
    `<parameter authoringApp="PremierePro"><parameterid>variablespeed</parameterid><name>variablespeed</name><valuemin>0</valuemin><valuemax>1</valuemax><value>0</value></parameter>` +
    `<parameter authoringApp="PremierePro"><parameterid>speed</parameterid><name>speed</name><valuemin>-100000</valuemin><valuemax>100000</valuemax><value>${pct.toFixed(4)}</value></parameter>` +
    `<parameter authoringApp="PremierePro"><parameterid>reverse</parameterid><name>reverse</name><value>FALSE</value></parameter>` +
    `<parameter authoringApp="PremierePro"><parameterid>frameblending</parameterid><name>frameblending</name><value>FALSE</value></parameter></effect></filter>`;
}
B.exportPremiere = async job => {
  noExport();
  const FPS = 24, files = {}; let fileN = 0;
  const AUD = job.aud || [[], [], []], V3 = job.v3 || [];
  const SW = job.W || 1920, SH = job.H || 1080, ALL = [...job.v1, ...job.v2, ...V3, ...AUD.flat()];
  // 늘려 채우기: 프리미어 XML은 배율을 하나만 담을 수 있어 → 시퀀스 크기로 늘린 사본을 만들어 그걸 씀 (프리미어에서 100%로 꽉 차게 열림)
  for (const c of ALL) c.fk = c.fm === 'fill' && !AUD.flat().includes(c) ? c.rel + '|fill' : c.rel;
  const FILLDIR = '편집_프리미어/늘린 클립'; await VFS.rm(FILLDIR);
  const nFill = new Set(ALL.filter(c => c.fk !== c.rel).map(c => c.fk)).size; let kFill = 0;
  for (const c of ALL) {
    if (c.fk in files) continue; const b = await VFS.blob(c.rel);
    if (!b) { files[c.fk] = null; continue; }
    const as = c.as || c.rel; // ZIP 안 자리 (생성 영상은 생성 단위 이름 폴더로)
    const isImg = /\.(png|jpe?g|webp|gif|bmp)$/i.test(c.rel);
    const f = files[c.fk] = { id: 'file-' + (++fileN), rel: c.rel, as, name: baseOf(as), m: isImg ? await probeImg(b) : await probe(b), written: false };
    const fm = f.m; if (!isImg && !fm.dimOk && VIDEO_RE.test(c.rel)) { try { const v = await loadVideo(b); if (v.videoWidth) { fm.width = v.videoWidth; fm.height = v.videoHeight; fm.video = true; if (!fm.duration && isFinite(v.duration)) fm.duration = v.duration; } freeVideo(v); } catch {} } // 변환기가 크기를 못 읽은 영상 → 브라우저로
    if (c.fk !== c.rel) {
      if (Math.abs(fm.width / fm.height - SW / SH) < 0.005) { f.fill = 'same'; continue; } // 이미 같은 비율 → 배율만
      emit('premiere:progress', { msg: `늘린 클립 만드는 중 ${++kFill}/${nFill} — ${baseOf(c.rel)} (브라우저 안에서 처리 · 시간이 걸립니다)` });
      const stem = baseOf(c.rel).replace(/\.[^.]+$/, ''), out = isImg ? 'o.png' : 'o.mp4';
      const args = isImg ? ['-loglevel', 'error', '-y', '-i', '/in/s', '-vf', `scale=${SW}:${SH},setsar=1`, out]
        : ['-loglevel', 'error', '-y', '-i', '/in/s', '-vf', `scale=${SW}:${SH},setsar=1`, '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '18', '-pix_fmt', 'yuv420p', ...(fm.audio ? ['-c:a', 'aac', '-b:a', '192k'] : ['-an']), '-movflags', '+faststart', out];
      try { const r = await runFF(args, { s: b }, [out], { allowFail: true }); const o = r.out && r.out[out];
        if (o) { const rel = await uniqueRel(`${FILLDIR}/${sanitize(stem)}_${SW}x${SH}${isImg ? '.png' : '.mp4'}`); await VFS.put(rel, new Blob([o], { type: isImg ? 'image/png' : 'video/mp4' })); Object.assign(f, { rel, as: rel, name: baseOf(rel), fill: 'made' }); fm.width = SW; fm.height = SH; }
        else f.fill = 'fail';
      } catch { f.fill = 'fail'; }
    }
  }
  let clipN = 0;
  // 영상 경로: ZIP을 푼 폴더 기준 상대 경로 → 프리미어에서 ‘미디어 연결’로 첫 파일만 찾아 주면 나머지는 자동으로 연결됨
  // 영상 폴더 주소를 적었으면 그 폴더 기준 절대 경로 → 프리미어가 가져오자마자 영상을 찾음. 없으면 XML 기준 상대 경로 (미디어 연결 한 번)
  const BASE = String(job.base || '').trim().replace(/^["']|["']$/g, '').replace(/\\/g, '/').replace(/\/+$/, '');
  const encSeg = s => /^[A-Za-z]:$/.test(s) ? s[0] + '%3a' : encodeURIComponent(s);
  const pathUrl = rel => BASE ? 'file://localhost/' + BASE.replace(/^\/+/, '').split('/').map(encSeg).join('/') + '/' + rel.split('/').map(encodeURIComponent).join('/') : '../' + rel.split('/').map(encodeURIComponent).join('/');
  const fileXml = f => { if (f.written) return `<file id="${f.id}"/>`; f.written = true; const fr = Math.max(1, Math.round(f.m.duration * FPS));
    return `<file id="${f.id}"><name>${xe(f.name)}</name><pathurl>${xe(pathUrl(f.as))}</pathurl>${rateXml(FPS)}<duration>${fr}</duration>` +
      `<media>` + (f.m.video === false ? '' : `<video><samplecharacteristics>${rateXml(FPS)}<width>${f.m.width}</width><height>${f.m.height}</height><pixelaspectratio>square</pixelaspectratio><anamorphic>FALSE</anamorphic><fielddominance>none</fielddominance></samplecharacteristics></video>`) +
      (f.m.audio ? `<audio><samplecharacteristics><depth>16</depth><samplerate>48000</samplerate></samplecharacteristics><channelcount>2</channelcount></audio>` : '') + `</media></file>`; };
  const motion = (c, f) => { const w = f.m.width, h = f.m.height; if (!w || !h) return ''; const s = (c.fm === 'cover' || c.fm === 'fill' ? Math.max(SW / w, SH / h) : Math.min(SW / w, SH / h)) * 100; if (Math.abs(s - 100) < 0.01) return '';
    return `<filter><effect><name>Basic Motion</name><effectid>basic</effectid><effectcategory>motion</effectcategory><effecttype>motion</effecttype><mediatype>video</mediatype><parameter authoringApp="PremierePro"><parameterid>scale</parameterid><name>Scale</name><valuemin>0</valuemin><valuemax>1000</valuemax><value>${s.toFixed(2)}</value></parameter></effect></filter>`; };
  const clipXml = (c, kind) => { const f = files[c.fk]; if (!f) return ''; const fr = Math.max(1, Math.round(f.m.duration * FPS)), id = 'clipitem-' + (++clipN), speed = c.speed && Math.abs(c.speed - 100) > 1e-3 ? speedFilter(c.speed) : '';
    if (kind === 'audio') return `<clipitem id="${id}"><name>${xe(c.name)}</name><enabled>TRUE</enabled><duration>${fr}</duration>${rateXml(FPS)}<start>${c.start}</start><end>${c.end}</end><in>${c.inF}</in><out>${c.outF}</out>${fileXml(f)}${speed}<sourcetrack><mediatype>audio</mediatype><trackindex>1</trackindex></sourcetrack></clipitem>`;
    return `<clipitem id="${id}"><name>${xe(c.name)}</name><enabled>TRUE</enabled><duration>${fr}</duration>${rateXml(FPS)}<start>${c.start}</start><end>${c.end}</end><in>${c.inF}</in><out>${c.outF}</out>${fileXml(f)}${speed}${motion(c, f)}` + (c.label ? `<labels><label2>${xe(c.label)}</label2></labels>` : '') + `</clipitem>`; };
  const missing = [...new Set(Object.entries(files).filter(([, f]) => !f).map(([r]) => r.split('|')[0]))];
  const fillFail = Object.values(files).filter(f => f && f.fill === 'fail').map(f => baseOf(f.rel));
  const v1 = job.v1.map(c => clipXml(c, 'video')).join(''), v2 = job.v2.map(c => clipXml(c, 'video')).join(''), v3 = V3.map(c => clipXml(c, 'video')).join('');
  const a1 = (job.a1Gen === false ? '' : job.v2.filter(c => files[c.fk] && files[c.fk].m.audio && !(c.speed && Math.abs(c.speed - 100) > 1e-3)).map(c => clipXml(c, 'audio')).join('')) + AUD[0].map(c => clipXml(c, 'audio')).join('');
  const aMore = AUD.slice(1).map(t => (t || []).map(c => clipXml(c, 'audio')).join('')); while (aMore.length > 2 && !aMore[aMore.length - 1]) aMore.pop(); // A2~A8 (빈 줄은 A3까지만 남김)
  const atr = x => `<track>${x}<enabled>TRUE</enabled><locked>FALSE</locked></track>`;
  const fmt = `<format><samplecharacteristics>${rateXml(FPS)}<width>${SW}</width><height>${SH}</height><pixelaspectratio>square</pixelaspectratio><anamorphic>FALSE</anamorphic><fielddominance>none</fielddominance><colordepth>24</colordepth></samplecharacteristics></format>`;
  const markers = (job.markers || []).map(m => `<marker><name>${xe(m.name)}</name><comment>${xe(m.comment || '')}</comment><in>${m.f}</in><out>-1</out></marker>`).join('');
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE xmeml>\n<xmeml version="4"><sequence id="sequence-1"><name>${xe(job.seqName)}</name><duration>${job.durationF}</duration>${rateXml(FPS)}` +
    `<timecode>${rateXml(FPS)}<string>00:00:00:00</string><frame>0</frame><displayformat>NDF</displayformat></timecode>` +
    `<media><video>${fmt}<track>${v1}<enabled>TRUE</enabled><locked>FALSE</locked></track><track>${v2}<enabled>TRUE</enabled><locked>FALSE</locked></track>${V3.length ? `<track>${v3}<enabled>FALSE</enabled><locked>FALSE</locked></track>` : ''}</video>` +
    `<audio><numOutputChannels>2</numOutputChannels><format><samplecharacteristics><depth>16</depth><samplerate>48000</samplerate></samplecharacteristics></format>${atr(a1)}${aMore.map(atr).join('')}</audio></media>${markers}</sequence></xmeml>\n`;
  const rel = '편집_프리미어/' + sanitize(job.fileBase) + '.xml';
  await VFS.put(rel, new Blob([xml], { type: 'application/xml' }));
  lastPremiere = Object.values(files).filter(Boolean).map(f => ({ rel: f.rel, as: f.as }));
  return { path: DIR + '/' + rel, rel, missing, clips: clipN, filled: Object.values(files).filter(f => f && f.fill === 'made').length, fillFail };
};

/* ---------- 팀 공유 (.zip = share.json + files/…) ---------- */
B.sharePick = async name => name || ('공유_' + stamp() + '.zip');
B.shareDropPlan = async st => { if (!/^[\d-]+$/.test(String(st))) return false; await VFS.rm('공유/배치도 영상/' + st); return true; };
B.shareExport = async ({ name, data, files, filePath }) => {
  noExport();
  const fname = baseOf(filePath || name || ('공유_' + stamp() + '.zip'));
  const list = [], missing = [];
  for (const rel of [...new Set(files || [])]) { const b = await VFS.blob(rel); if (b) list.push({ name: 'files/' + rel, blob: b }); else missing.push(rel); }
  const entries = [{ name: 'share.json', blob: new Blob([JSON.stringify({ ...data, fileList: list.map(x => x.name.slice(6)) })]) }, ...list];
  let zip; try { zip = await makeZip(entries, (k, n) => emit('share:progress', { k, n })); } catch (e) { if (e.cancelled) return { cancelled: true }; throw e; }
  const zname = fname.endsWith('.zip') ? fname : fname + '.zip';
  const o = await outGet();
  if (o && o.h && await outPerm(o.h, false)) { try { await outFile(o.h, '공유/' + zname, zip); return { path: zname, size: zip.size, files: list.length, missing, outName: o.name }; } catch {} }
  download(zip, zname);
  return { path: zname, size: zip.size, files: list.length, missing };
};
let shareSrc = null;
B.shareOpen = async () => {
  const [f] = await pickFiles('.zip,.json,application/zip,application/json', false); if (!f) return null;
  let data, z = null;
  if (/\.json$/i.test(f.name)) data = JSON.parse(await f.text());
  else { z = await readZip(f); if (!z.idx['share.json']) throw new Error('share.json이 없는 파일입니다'); data = JSON.parse(await (await zipEntry(z, 'share.json')).text()); }
  if (data.kind !== 'jejak-board-share') throw new Error('제작보드 공유 파일이 아닙니다');
  const legacy = data.files || []; delete data.files;
  const rels = z ? Object.keys(z.idx).filter(n => n.startsWith('files/')).map(n => n.slice(6)) : legacy.map(x => x.rel);
  data.fileStatus = {}; for (const rel of rels) { const r = await VFS.get(rel); data.fileStatus[rel] = r ? ((z && r.size === z.idx['files/' + rel].size) || !z ? 'same' : 'differ') : 'new'; }
  data.source = f.name; shareSrc = { z, legacy };
  return data;
};
B.shareApply = async rels => {
  const bk = `.backup/프로젝트_가져오기전_${stamp()}.json`; await VFS.put(bk, new Blob([JSON.stringify(DATA)]));
  const s = shareSrc || {}; let wrote = 0; const remap = {};
  for (const rel of rels || []) {
    let out = rel; const ent = s.z ? s.z.idx['files/' + rel] : null, leg = !s.z ? (s.legacy || []).find(x => x.rel === rel) : null;
    if (!ent && !leg) continue;
    const cur = await VFS.get(rel);
    if (cur) { if (ent ? cur.size === ent.size : true) continue; const ex = extOf(rel), base = rel.slice(0, rel.length - ex.length); let k = 2; while (await VFS.exists(`${base}_받음${k}${ex}`)) k++; out = `${base}_받음${k}${ex}`; remap[rel] = out; }
    const blob = ent ? await zipEntry(s.z, 'files/' + rel) : new Blob([Uint8Array.from(atob(leg.b64), c => c.charCodeAt(0))]);
    await VFS.put(out, blob); wrote++; emit('share:progress', { k: wrote, n: rels.length, apply: true });
  }
  shareSrc = null;
  return { wrote, remap, backup: bk };
};

/* ---------- 작업 · 배치도 영상 ---------- */
B.jobStart = async () => { jobCancel = false; jobActive = true; return true; };
B.jobEnd = async () => { jobCancel = false; jobActive = false; return true; };
B.jobCancel = async () => { if (!jobActive) return false; jobCancel = true; ffKill(); return true; };
const planJobs = new Map(); let planN = 0;
B.planOpen = async (rel, fps) => { const id = ++planN; planJobs.set(id, { rel, fps: fps || 24, frames: [] }); return id; };
B.planFrame = async (id, buf) => { if (jobCancel) throw new Cancelled(); const j = planJobs.get(id); if (!j) throw new Error('배치도 영상 작업이 없습니다'); j.frames.push(new Uint8Array(buf instanceof ArrayBuffer ? buf : buf.buffer || buf)); return true; };
B.planAbort = async id => { planJobs.delete(id); return true; };
B.planClose = async id => {
  const j = planJobs.get(id); if (!j) return false; planJobs.delete(id); if (!j.frames.length) return true;
  const write = {}; j.frames.forEach((f, i) => { write[`pf_${String(i).padStart(5, '0')}.jpg`] = f; });
  const r = await runFF(['-loglevel', 'error', '-y', '-framerate', String(j.fps), '-i', 'pf_%05d.jpg', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-crf', '22', '-movflags', '+faststart', 'plan.mp4'], {}, ['plan.mp4'], { write });
  await VFS.put(j.rel, new Blob([r.out['plan.mp4']], { type: 'video/mp4' })); return true;
};
B.planTrim = async (srcRel, outRel, a, b) => {
  const src = await VFS.blob(srcRel); if (!src) throw new Error('배치도 영상이 없습니다');
  const r = await runFF(['-loglevel', 'error', '-y', '-ss', String(Math.max(0, a)), '-i', '/in/src', '-t', String(Math.max(0.05, b - a)), '-an', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-crf', '22', '-movflags', '+faststart', 'trim.mp4'], { src }, ['trim.mp4']);
  await VFS.put(outRel, new Blob([r.out['trim.mp4']], { type: 'video/mp4' })); return true;
};

/* ---------- 기타 ---------- */
B.openLog = async () => { const L = (await kvGet('log')) || []; if (!L.length) return 'none'; download(new Blob([L.join('\n')], { type: 'text/plain' }), 'app_errors.log'); return 'ok'; };
B.log = msg => { kvGet('log').then(L => kvSet('log', [...(L || []), new Date().toISOString() + ' ' + String(msg).slice(0, 2000)].slice(-300))).catch(() => {}); };
B.appUpdate = async () => { throw new Error('웹 버전은 접속할 때마다 자동으로 최신 버전이 됩니다'); };
B.relaunch = () => location.reload();
B.on = (ch, fn) => { (LIS[ch] = LIS[ch] || []).push(fn); return () => { LIS[ch] = (LIS[ch] || []).filter(f => f !== fn); }; };

/* ---------- 미디어 브라우저 ---------- */
B.mbRoots = async () => {
  await swReady; const quick = [{ name: '＋ PC 폴더 연결하기', path: '/pc/+' }];
  for (const [id, h] of PCH) quick.push({ name: h.name, path: '/pc/' + id });
  return { home: { name: '연결한 PC 폴더', path: '/pc' }, quick, drives: [], project: DIR, sample: { name: '샘플 프로젝트', path: SMP }, sep: '/' };
};
const DOC_KIND = n => /\.(xml|txt|csv)$/i.test(n) ? 'doc' : null; // 내보낸 문서 (프리미어 XML · 설정값_프롬프트 · 장면구성표)
B.mbSaveDoc = async path => { // 파일 패널에서 문서 파일 내려받기
  const name = path.split('/').pop(); let b = null;
  if (path.startsWith('/pc/')) { const h = await pcHandle(path.slice(0, path.lastIndexOf('/'))); if (h) { try { b = await (await h.getFileHandle(name)).getFile(); } catch {} } }
  else { const rel = relOfPath(path); if (rel != null) b = await VFS.blob(rel); }
  if (!b) { uiAlert('파일을 찾지 못했습니다.'); return; } download(b, name);
};
B.mbList = async dir => {
  if (dir === '/pc/+') {
    const hint = { dirs: [...PCH].map(([id, h]) => ({ name: h.name, path: '/pc/' + id })), files: [], error: PCH.size ? '' : '왼쪽 ‘＋ PC 폴더 연결’을 누르고 영상·이미지가 있는 폴더를 고르세요. 연결한 폴더의 파일을 타임라인으로 끌어다 놓을 수 있습니다. (크롬·엣지 · 파일은 서버로 올라가지 않습니다)' };
    if (!(navigator.userActivation && navigator.userActivation.isActive) || Date.now() - pcLast < 4000) return hint; // 화면을 열 때·방금 연결한 직후엔 창을 띄우지 않음
    const r = await pcConnect();
    if (!r) return { dirs: [], files: [], error: '폴더를 연결하지 않았습니다. 왼쪽 ‘＋ PC 폴더 연결’을 눌러 영상·이미지가 있는 폴더를 고르세요. (크롬·엣지에서 됩니다 · 파일은 서버로 올라가지 않습니다)' };
    setTimeout(() => { const b = document.getElementById('mbRefresh'); if (b) b.click(); }, 50);
    return { dirs: [{ name: r.name, path: '/pc/' + r.id }], files: [] };
  }
  if (dir === SMP || dir.startsWith(SMP + '/')) {
    const m = await smpList(), pre = dir === SMP ? '' : dir.slice(SMP.length + 1) + '/', dset = new Set(), files = [];
    for (const f of m.files) { if (!f.rel.startsWith(pre)) continue; const rest = f.rel.slice(pre.length); if (rest.includes('/')) { dset.add(rest.split('/')[0]); continue; } const kind = MB_KIND(rest); if (kind) files.push({ name: rest, path: SMP + '/' + f.rel, kind, size: f.size, mtime: 0, url: kind === 'image' ? await smpUrl(f.rel) : '' }); }
    const cmp = (a, b) => a.name.localeCompare(b.name, 'ko', { numeric: true });
    return { dirs: [...dset].map(n => ({ name: n, path: SMP + '/' + pre + n })).sort(cmp), files: files.sort(cmp) };
  }
  if (dir === '/pc') return { dirs: [...PCH].map(([id, h]) => ({ name: h.name, path: '/pc/' + id })), files: [] };
  if (dir.startsWith('/pc/')) {
    const h = await pcHandle(dir); if (!h) return { dirs: [], files: [], error: '이 폴더를 열 권한이 없습니다 — 새로 고침(⟳) 후 다시 눌러 허용해 주세요' };
    const dirs = [], files = [];
    for await (const [n, c] of h.entries()) { if (n.startsWith('.')) continue; const p = dir + '/' + n;
      if (c.kind === 'directory') dirs.push({ name: n, path: p }); else { const kind = MB_KIND(n) || DOC_KIND(n); if (!kind) continue; const f = await c.getFile(); files.push({ name: n, path: p, kind, size: f.size, mtime: f.lastModified, url: kind === 'image' ? pcUrl(f) : '' }); } }
    const cmp = (a, b) => a.name.localeCompare(b.name, 'ko', { numeric: true });
    return { dirs: dirs.sort(cmp), files: files.sort(cmp) };
  }
  const rel = relOfPath(dir); if (rel == null) return { dirs: [], files: [], error: '폴더를 열 수 없습니다' };
  const keys = await VFS.keys(rel), pre = rel ? rel + '/' : '', dset = new Set(), files = [];
  for (const d of await dirsAll()) if (d.startsWith(pre) && d.length > pre.length && !d.slice(pre.length).includes('/')) dset.add(d.slice(pre.length));
  for (const k of keys) { const rest = k.slice(pre.length); if (rest.includes('/')) { dset.add(rest.split('/')[0]); continue; } const kind = MB_KIND(rest) || DOC_KIND(rest); if (!kind) continue; const r = await VFS.get(k); files.push({ name: rest, path: DIR + '/' + k, kind, size: r ? r.size : 0, mtime: r ? r.mtime : 0, url: vfsUrl(k) }); }
  const cmp = (a, b) => a.name.localeCompare(b.name, 'ko', { numeric: true });
  return { dirs: [...dset].filter(n => !(rel === '' && n.startsWith('.'))).map(n => ({ name: n, path: DIR + '/' + pre + n })).sort(cmp), files: files.sort(cmp) };
};
B.mbHasSub = async dirs => { const out = {}; for (const d of dirs || []) { try { const r = await B.mbList(d); out[d] = !!(r.dirs && r.dirs.length); } catch { out[d] = false; } } return out; };
const mbThumbMem = new Map();
B.mbThumb = async p => {
  if (mbThumbMem.has(p)) return mbThumbMem.get(p);
  const x = await fileAt(p); if (!x) return null;
  let r = { url: null, dur: null };
  try { const v = await loadVideo(x.blob); r.dur = v.duration; await seekTo(v, Math.min(1, v.duration / 3)); const j = await grab(v, 180); freeVideo(v); if (j) r.url = URL.createObjectURL(j); } catch {}
  mbThumbMem.set(p, r); return r;
};
B.mbImport = async (paths, destDir) => {
  let dest = destDir && relOfPath(destDir); if (!dest || /^\.(cache|backup)/.test(dest)) dest = '미디어';
  const got = []; for (const p of paths || []) { const x = await fileAt(p); if (x) got.push({ p, x }); }
  const okSize = new Set(checkSize(got.map(g => ({ name: g.x.name, size: g.x.rel ? 0 : g.x.blob.size, p: g.p }))).map(f => f.p));
  const list = (await mediaFilter(got.filter(g => okSize.has(g.p) && MB_KIND(g.x.name)).map(g => ({ blob: g.x.blob, name: g.x.name, g })))).map(o => o.g);
  if (!(await checkProjectRoom(list.filter(g => !g.x.rel).reduce((a, g) => a + g.x.blob.size, 0)))) return [];
  const out = [];
  for (const { p, x } of list) { if (x.rel) { out.push({ path: p, same: true }); continue; } const rel = await uniqueRel(dest + '/' + sanitize(x.name)); await VFS.put(rel, x.blob); out.push({ path: DIR + '/' + rel, rel }); }
  await dirsAdd(dest);
  return out;
};
B.mbPick = async () => (await pickFiles(ACC_MEDIA, true)).map(pathOf);
B.mbMkdir = async (dir, name) => { const rel = relOfPath(dir); if (rel == null) throw new Error('프로젝트 안에만 폴더를 만들 수 있습니다'); const r = (rel ? rel + '/' : '') + sanitize(name); await dirsAdd(r); return DIR + '/' + r; };
/* 프로젝트 안 파일 지우기·옮기기 (되돌리기용으로 지운 내용을 돌려줌) */
const fsRel = p => { const r = relOfPath(p); if (r == null || r === '' || /^\.(cache|backup)/.test(r)) throw new Error('프로젝트 안 파일만 고칠 수 있습니다'); return r; };
B.fsRel = p => relOfPath(p);
B.fsKind = async p => { const r = relOfPath(p); if (r == null) return null; if (await VFS.exists(r)) return 'file'; if ((await VFS.keys(r)).length || (await dirsAll()).has(r)) return 'dir'; return null; };
B.fsRemove = async paths => {
  const t = { files: [], dirs: [] };
  for (const p of paths) { const r = fsRel(p);
    if (await VFS.exists(r)) { t.files.push({ rel: r, blob: await VFS.blob(r) }); await VFS.del(r); continue; }
    for (const k of await VFS.keys(r)) t.files.push({ rel: k, blob: await VFS.blob(k) });
    for (const d of await dirsAll()) if (d === r || d.startsWith(r + '/')) t.dirs.push(d);
    await VFS.rm(r); }
  mbThumbMem.clear(); return t;
};
B.fsRestore = async t => { for (const f of t.files) if (f.blob) await VFS.put(f.rel, f.blob); for (const d of t.dirs) await dirsAdd(d); for (const f of t.files) if (f.rel.includes('/')) await dirsAdd(f.rel.slice(0, f.rel.lastIndexOf('/'))); mbThumbMem.clear(); return true; };
B.fsDelete = async rels => { for (const r of rels) { if (await VFS.exists(r)) await VFS.del(r); else await VFS.rm(r); } mbThumbMem.clear(); };
// pairs: [{from, to}] 프로젝트 안 상대 경로 · 파일이나 폴더 · 이미 있는 이름이면 멈춤
B.fsMove = async pairs => {
  for (const { from, to } of pairs) { if (!from || !to || from === to) continue;
    if (to.startsWith(from + '/')) throw new Error('폴더를 자기 안으로 옮길 수 없습니다');
    if (await VFS.exists(to) || (await VFS.keys(to)).length) throw new Error(`‘${to}’ 이름이 이미 있습니다`); }
  for (const { from, to } of pairs) { if (!from || !to || from === to) continue;
    if (await VFS.exists(from)) { await VFS.move(from, to); }
    else { for (const k of await VFS.keys(from)) await VFS.move(k, to + k.slice(from.length));
      const ds = [...(await dirsAll())].filter(d => d === from || d.startsWith(from + '/')); await dirsDel(from); for (const d of ds) await dirsAdd(to + d.slice(from.length)); await dirsAdd(to); }
    if (to.includes('/')) await dirsAdd(to.slice(0, to.lastIndexOf('/'))); }
  mbThumbMem.clear(); return true;
};
B.exportLocked = () => sampleLocked() ? LOCK_MSG : '';
B.mbReveal = async p => { if (sampleLocked()) { uiAlert(LOCK_MSG); return true; } const rel = relOfPath(p); if (rel == null) { const x = await fileAt(p); if (x) download(x.blob, x.name); return true; } return B.open(rel); };

B._zip = { makeZip, readZip, zipEntry }; // 점검용

/* 웹 전용: 저장 공간 */
B.webInfo = async () => { let est = null; try { est = await navigator.storage.estimate(); } catch {} return { used: await VFS.size(), limit: LIMIT, est, version: WEB_VERSION }; };

/* ================= 서비스 워커 준비 ================= */
const swReady = (async () => {
  if (!('serviceWorker' in navigator)) throw new Error('이 브라우저는 서비스 워커를 지원하지 않습니다. 크롬·엣지 최신 버전을 써 주세요.');
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch {}
  await navigator.serviceWorker.register('/app/sw.js', { scope: '/app/' });
  await navigator.serviceWorker.ready;
  if (!navigator.serviceWorker.controller) await new Promise(r => { navigator.serviceWorker.addEventListener('controllerchange', r, { once: true }); setTimeout(r, 3000); });
  if (!navigator.serviceWorker.controller) {
    // 강력 새로 고침(Ctrl+Shift+R)·개발자 도구의 'Bypass for network'는 서비스 워커를 건너뜀 → 한 번만 다시 열고, 그래도 안 되면 알림 (무한 새로 고침 방지)
    if (sessionStorage.getItem('jb-sw-retry')) { sessionStorage.removeItem('jb-sw-retry'); throw new Error('브라우저가 이 페이지의 파일 연결(서비스 워커)을 건너뛰었습니다. Ctrl+Shift+R(강력 새로 고침) 대신 F5로 새로 고쳐 주세요. 개발자 도구를 열어 두었다면 Application → Service workers의 ‘Bypass for network’를 꺼 주세요.');
    }
    sessionStorage.setItem('jb-sw-retry', '1'); location.reload(); await new Promise(() => {});
  }
  sessionStorage.removeItem('jb-sw-retry');
})();

window.board = B;
})();

