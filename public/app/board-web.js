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
  if (used + add > LIMIT.project) { await uiAlert(`웹 버전에서는 프로젝트 하나에 ${MB_(LIMIT.project)}까지 권장합니다.\n지금 ${MB_(used)} + 새 파일 ${MB_(add)}\n\n쓰지 않는 생성 영상이나 테이크를 지우거나, 프로젝트를 나눠 주세요.`); return false; }
  return true;
}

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
function download(blob, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }

/* 끌어다 놓은 파일 — 앱은 ‘경로’로 다루므로 임시 경로를 붙여 둠 */
const DROPS = new Map(); let dropN = 0;
function pathOf(f) { if (!f) return ''; const id = 'd' + (++dropN); DROPS.set(id, f); return `/drop/${id}/${f.name}`; }
// 경로 → 파일(Blob). 프로젝트 안(/project/…) · 끌어다 놓은 파일(/drop/…) · 연결한 PC 폴더(/pc/…)
async function fileAt(p) {
  if (p.startsWith('/drop/')) { const f = DROPS.get(p.split('/')[2]); return f ? { blob: f, name: f.name } : null; }
  if (p.startsWith(DIR + '/')) { const rel = p.slice(DIR.length + 1), b = await VFS.blob(rel); return b ? { blob: b, name: baseOf(rel), rel } : null; }
  if (p.startsWith('/pc/')) { const h = await pcHandle(p); if (!h || h.kind !== 'file') return null; const f = await h.getFile(); return { blob: f, name: f.name }; }
  return null;
}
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
  return { duration: durOfLogs(r.logs) || 0, width: v ? +v[1] : 1920, height: v ? +v[2] : 1080, fps: v ? +v[3] : 24, audio: /Stream #[^\n]*Audio:/.test(L) };
}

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
function cutsFromBounds(bounds, total, perScene) {
  const pts = [0, ...bounds.filter(t => t > 0.3 && t < total - 0.3), total].sort((x, y) => x - y).filter((t, i, a) => i === 0 || t - a[i - 1] >= 0.5);
  const cuts = []; for (let i = 0; i + 1 < pts.length; i++) { const sn = 'S' + String(Math.floor(i / perScene) + 1).padStart(2, '0'); cuts.push(blankCut(`${sn}_C${String((i % perScene + 1) * 10).padStart(4, '0')}`, sn, pts[i], pts[i + 1])); }
  return cuts;
}
function parseCsv(text) {
  text = text.replace(/^﻿/, ''); const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) { const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
    else if (ch === '"') q = true; else if (ch === ',') { row.push(cell); cell = ''; } else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; } else cell += ch; }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(c => c.trim()));
}
function cutsFromCsv(text) { return cutsFromRows(parseCsv(text)); }
// 표(행 배열) → 컷: 첫 몇 줄에 제목·빈 줄이 있어도 머리줄(컷·씬·설명·대사 …)을 찾아서 씀
const HEAD_RX = /^(컷ID|컷번호|컷|씬|장면설명|설명|대사|카메라|샷|장소|등장|길이|프롬프트|cut|scene)/i;
function cutsFromRows(rows0) {
  rows0 = rows0.map(r => r.map(c => String(c ?? ''))).filter(r => r.some(c => c.trim()));
  const hi = rows0.findIndex(r => r.filter(c => HEAD_RX.test(c.replace(/\s/g, ''))).length >= 2);
  if (hi < 0) throw new Error('표에서 머리줄(컷 · 씬 · 장면 설명 · 대사 같은 칸 이름)을 찾지 못했습니다');
  const rows = rows0.slice(hi); if (rows.length < 2) throw new Error('표에 컷이 없습니다');
  const H = rows[0].map(h => h.trim()), col = (...names) => { for (const n of names) { const i = H.findIndex(h => h.replace(/\s/g, '').startsWith(n.replace(/\s/g, ''))); if (i >= 0) return i; } return -1; };
  const iId = col('컷 ID', '컷', 'ID', 'cut'), iSc = col('씬', 'scene'), iA = col('3D 릴 시작', '시작'), iB = col('3D 릴 끝', '끝'), iLen = col('길이'), iShot = col('카메라', '샷'), iLoc = col('장소'), iCast = col('등장'), iDesc = col('장면 설명', '설명'), iDlg = col('대사'), iPr = col('컷 프롬프트', '프롬프트'), iNote = col('메모'), iSt = col('상태'), iTitle = col('씬 제목', '씬제목', '장면 제목');
  const cuts = [], titles = {}; let t = 0;
  rows.slice(1).forEach((r, k) => {
    const g = i => (i >= 0 ? (r[i] || '').trim() : '');
    let a = parseFloat(g(iA)), b = parseFloat(g(iB)); const L = parseFloat(g(iLen));
    if (!(b > a)) { a = t; b = t + (L > 0 ? L : 3); }
    t = b;
    const sc = normScene(g(iSc)) || (cuts.length ? cuts[cuts.length - 1].scene : 'S01');
    if (g(iTitle) && !titles[sc]) titles[sc] = g(iTitle);
    let id = g(iId); if (id && /^\d+$/.test(id)) id = 'C' + id.padStart(4, '0'); if (id && !/^S\d+_/i.test(id)) id = `${sc}_${id}`;
    if (!id || cuts.some(x => x.id === id)) id = `${sc}_C${String((k + 1) * 10).padStart(4, '0')}`;
    const c = blankCut(id, sc, a, b);
    c.shot = g(iShot); c.loc = g(iLoc); c.desc = g(iDesc); c.prompt = g(iPr); c.notes = g(iNote);
    c.cast = g(iCast).split(/[\s,]+/).filter(Boolean);
    c.dialog = g(iDlg).split(/\s*(?:\/|\r?\n)\s*/).filter(Boolean).map(x => { const m = /^([^:：]{1,20})[:：]\s*(.*)$/.exec(x); return m ? [m[1].trim(), m[2].trim()] : ['', x]; });
    if (['대기', '프롬프트 작성', '생성 중', '검토', '완료'].includes(g(iSt))) c.status = g(iSt);
    cuts.push(c);
  });
  if (!cuts.length) throw new Error('표에서 컷을 찾지 못했습니다');
  cuts.sceneTitles = titles; return cuts;
}
// 씬 표기 맞추기: '1' · '씬 1' · 'S1' · '#1' → S01
function normScene(v) { v = String(v || '').trim(); if (!v) return ''; const m = /(\d+)/.exec(v); return m && /^(씬|scene|#|s)?\s*\d+\s*$/i.test(v) ? 'S' + m[1].padStart(2, '0') : v; }

/* 엑셀(.xlsx): 압축을 풀어 첫 번째 시트를 표로 읽음 (외부 라이브러리 없이) */
async function rowsFromXlsx(file) {
  let z; try { z = await readZip(file); } catch { throw new Error('엑셀 파일을 열 수 없습니다 (.xlsx만 됩니다 — .xls는 엑셀에서 .xlsx로 저장해 주세요)'); }
  const txt = async n => { const b = await zipEntry(z, n); return b ? await b.text() : null; }, X = s => new DOMParser().parseFromString(s, 'application/xml');
  const tags = (el, name) => [...el.getElementsByTagName('*')].filter(x => x.localName === name);
  // 첫 번째 시트 경로: workbook.xml의 첫 sheet → 관계 파일에서 실제 파일
  let path = 'xl/worksheets/sheet1.xml';
  try {
    const wb = X(await txt('xl/workbook.xml')), sh = tags(wb, 'sheet')[0], ra = sh && [...sh.attributes].find(a => a.localName === 'id'), rid = ra && ra.value;
    const rel = rid && tags(X(await txt('xl/_rels/workbook.xml.rels')), 'Relationship').find(r => r.getAttribute('Id') === rid);
    if (rel) { const tg = rel.getAttribute('Target'); path = tg.startsWith('/') ? tg.slice(1) : 'xl/' + tg; }
  } catch {}
  const sx = await txt(path); if (!sx) throw new Error('엑셀에서 시트를 찾지 못했습니다');
  const ss = await txt('xl/sharedStrings.xml'), shared = ss ? tags(X(ss), 'si').map(si => tags(si, 't').map(t => t.textContent).join('')) : [];
  const colN = ref => { let n = 0; for (const ch of ref.replace(/\d+$/, '')) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };
  const rows = [];
  for (const r of tags(X(sx), 'row')) {
    const row = []; let next = 0;
    for (const c of tags(r, 'c')) {
      const t = c.getAttribute('t'), vv = tags(c, 'v')[0], v = vv ? vv.textContent : '';
      const val = t === 's' ? (shared[+v] ?? '') : t === 'inlineStr' ? tags(c, 't').map(x => x.textContent).join('') : t === 'b' ? (v === '1' ? 'TRUE' : 'FALSE') : v;
      const ref = c.getAttribute('r'), k = ref ? colN(ref) : next; row[k] = val; next = k + 1;
    }
    rows.push(Array.from(row, x => x ?? ''));
  }
  return rows;
}

/* md · txt: ① 표(| 칸 | 칸 |)나 탭으로 나뉜 표가 있으면 표로 ② 아니면 글 시나리오로 읽음
   글 시나리오 쓰는 법 (아는 것만 골라 씀):
     # S01 교실                              ← 씬 (‘#’ 제목, ‘S01’, ‘씬 1’로 시작하는 줄)
     ## C0010 와이드 샷 / 교실 창가 / 3초     ← 컷 (‘##’ 제목, ‘C0010’, ‘컷 1’로 시작하는 줄) · 카메라 / 장소 / 길이
     방과 후 교실. 창가에 선 홍길동이 …       ← 장면 설명
     홍길동: 안녕?                            ← 대사 (이름: 대사)
     카메라: 클로즈업 · 장소: … · 등장: … · 길이: 4초 · 프롬프트: …   ← 칸 지정 (한 줄에 하나)
   컷 머리줄이 하나도 없으면 빈 줄로 나뉜 문단 하나를 컷 하나로 봅니다. */
function rowsFromTextTable(text) {
  const L = text.replace(/^﻿/, '').split(/\r?\n/);
  const pipe = L.filter(l => /^\s*\|.*\|\s*$/.test(l));
  if (pipe.length >= 2) return pipe.filter(l => !/^\s*\|?[\s:|-]+\|?\s*$/.test(l)).map(l => l.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map(c => c.trim().replace(/\\\|/g, '|').replace(/<br\s*\/?>/gi, '\n')));
  const tab = L.filter(l => l.includes('\t'));
  if (tab.length >= 2 && tab[0].split('\t').filter(c => HEAD_RX.test(c.replace(/\s/g, ''))).length >= 2) return tab.map(l => l.split('\t'));
  return null;
}
function cutsFromScript(text) {
  const L = text.replace(/^﻿/, '').split(/\r?\n/), raw = [], titles = {};
  const CUT_HEAD = /^(?:#{2,}\s*(?:(C\d+|컷\s*\d+)\b\.?)?|(C\d+|컷\s*\d+)\b\.?)\s*(.*)$/i;
  const SC_HEAD = /^(?:#\s+)?(S\d+|씬\s*\d+)?\b\.?\s*(.*)$/i;
  const hasCutHead = L.some(l => /^\s*(#{2,}\s|C\d+\b|컷\s*\d+)/i.test(l));
  const sec = v => { const m = /(\d+(?:\.\d+)?)\s*(초|sec\b|s\b)/i.exec(v); return m ? +m[1] : 0; };
  const KEY = { '카메라': 'shot', '샷': 'shot', '장소': 'loc', '등장': 'cast', '인물': 'cast', '길이': 'len', '프롬프트': 'prompt', '메모': 'notes', '설명': 'desc', '장면 설명': 'desc', '장면설명': 'desc' };
  let sc = 'S01', nSc = 0, c = null;
  const start = (id, head) => {
    c = { id, scene: sc, shot: '', loc: '', cast: [], desc: [], dialog: [], prompt: '', notes: '', len: 0 };
    for (const p of String(head || '').split(/\s*[\/·|]\s*/).filter(Boolean)) { if (/^\d+(\.\d+)?\s*(초|s|sec)$/i.test(p)) c.len = sec(p); else if (!c.shot) c.shot = p; else if (!c.loc) c.loc = p; }
    raw.push(c);
  };
  for (const line of L) {
    const l = line.trim();
    if (!l) { if (!hasCutHead) c = null; continue; }
    if (/^#\s/.test(l) || /^(S\d+|씬\s*\d+)\b/i.test(l)) { // 씬
      const m = SC_HEAD.exec(l); nSc++; sc = normScene(m[1]) || 'S' + String(nSc).padStart(2, '0');
      const t = (m[2] || '').replace(/^[\s.:\-–—]+/, '').trim(); if (t && !titles[sc]) titles[sc] = t; c = null; continue;
    }
    if (hasCutHead && (/^#{2,}\s/.test(l) || /^(C\d+|컷\s*\d+)\b/i.test(l))) { const m = CUT_HEAD.exec(l); start((m[1] || m[2] || '').replace(/\s/g, ''), m[3]); continue; }
    if (!c) start('', '');
    const km = /^([가-힣A-Za-z ]{1,6})\s*[:：]\s*(.*)$/.exec(l), key = km && KEY[km[1].trim()];
    if (key === 'cast') c.cast = km[2].split(/[\s,]+/).filter(Boolean);
    else if (key === 'len') c.len = sec(km[2]) || parseFloat(km[2]) || c.len;
    else if (key === 'desc') c.desc.push(km[2]);
    else if (key) c[key] = km[2];
    else { const dm = /^([^\s:：][^:：]{0,11})\s*[:：]\s*(.+)$/.exec(l);
      if (dm && !/^https?$/i.test(dm[1])) c.dialog.push([dm[1].trim(), dm[2].trim()]);
      else if (/^[“"「『].*[”"」』]$/.test(l)) c.dialog.push(['', l.slice(1, -1)]);
      else c.desc.push(l.replace(/^[-*]\s+/, '')); }
  }
  const out = []; let t = 0;
  for (const x of raw) {
    if (!x.desc.length && !x.dialog.length && !x.shot && !x.prompt) continue;
    const s = x.scene, L2 = x.len > 0 ? x.len : 3, num = /(\d+)/.exec(x.id || '');
    let id = num ? `${s}_C${num[1].padStart(4, '0')}` : '';
    if (!id || out.some(o => o.id === id)) id = `${s}_C${String((out.length + 1) * 10).padStart(4, '0')}`;
    const cc = blankCut(id, s, t, t + L2); t += L2;
    cc.shot = x.shot; cc.loc = x.loc; cc.cast = x.cast.length ? x.cast : [...new Set(x.dialog.map(d => d[0]).filter(Boolean))];
    cc.desc = x.desc.join('\n'); cc.dialog = x.dialog; cc.prompt = x.prompt; cc.notes = x.notes;
    out.push(cc);
  }
  if (!out.length) throw new Error('글에서 컷을 찾지 못했습니다 — 빈 줄로 컷을 나누거나 ‘## C0010’처럼 컷 머리줄을 달아 주세요');
  out.sceneTitles = titles; return out;
}
// 파일 종류에 맞게 읽어서 컷으로 (엑셀 · CSV · TSV · md · txt)
async function cutsFromDoc(f) {
  const ext = (f.name.split('.').pop() || '').toLowerCase();
  if (ext === 'xlsx' || ext === 'xlsm') return cutsFromRows(await rowsFromXlsx(f));
  if (ext === 'xls') throw new Error('예전 엑셀 형식(.xls)은 읽을 수 없습니다 — 엑셀에서 ‘다른 이름으로 저장 → .xlsx’ 후 다시 불러 주세요');
  const buf = await f.arrayBuffer(); let text = new TextDecoder('utf-8').decode(buf);
  if (text.includes('�')) { try { text = new TextDecoder('euc-kr').decode(buf); } catch {} } // 한글 윈도우 메모장·엑셀 기본 CSV(ANSI)
  if (ext === 'csv') return cutsFromCsv(text);
  if (ext === 'tsv') return cutsFromRows(text.split(/\r?\n/).map(l => l.split('\t')));
  const tb = rowsFromTextTable(text); if (tb) { try { return cutsFromRows(tb); } catch {} }
  return cutsFromScript(text);
}
// 원래 작품 전용 자동 고침(배치도·3D 릴 교체)은 새 프로젝트·가져온 프로젝트에 돌지 않게 표시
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
      <div class="jb-dlg-act">${o.kind === 'alert' ? '' : `<button class="btn" type="button" data-v="0">${escH(o.cancel || '취소')}</button>`}<button class="btn primary${o.danger ? ' danger' : ''}" type="button" data-v="1">${escH(o.ok || '확인')}</button></div></div>`;
    wrap.querySelector('p').textContent = String(msg ?? '');
    const inp = wrap.querySelector('input'); if (inp) inp.value = o.value ?? '';
    const close = v => { document.removeEventListener('keydown', key, true); wrap.classList.add('jb-out'); setTimeout(() => wrap.remove(), 170); try { prev && prev.focus && prev.focus(); } catch {} res(o.kind === 'prompt' ? (v ? inp.value : null) : o.kind === 'alert' ? undefined : !!v); };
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
window.uiPrompt = (msg, value, o) => uiDialog(msg, { ...o, kind: 'prompt', value });
function limitHtml() {
  return `<div class="wl-limit"><b>웹 버전 안내 — 용량 제한</b> 이 웹사이트는 대회 양식에 맞춘 체험판입니다. 파일은 서버로 올라가지 않고 <b>이 브라우저 안에만</b> 저장됩니다.
  <ul><li>파일 하나 <b>${MB_(LIMIT.file)}</b>까지, 프로젝트 하나 <b>${MB_(LIMIT.project)}</b>까지 권장 (브라우저 저장 공간 기준)</li>
  <li>영상 자르기·묶기는 브라우저 안(ffmpeg.wasm)에서 돌아가서 데스크톱 앱보다 느립니다</li>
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
    $w('wlZip').onclick = async () => { const [f] = await pickFiles('.zip,application/zip', false); if (!f) return; if (f.size > LIMIT.project) { uiAlert(`웹 버전에서는 프로젝트 하나에 ${MB_(LIMIT.project)}까지 권장합니다.\n이 ZIP은 ${MB_(f.size)}라 열 수 없습니다.\n\n쓰지 않는 영상을 빼고 다시 받거나, 프로젝트를 나눠 주세요.`); return; } try { done(await importProjectZip(f)); } catch (e) { busy(null); uiAlert('열지 못했습니다: ' + e.message); } };
    $w('wlGo').onclick = async () => { try { busy('새 프로젝트를 여는 중…'); done(await createBlank()); } catch (er) { uiAlert('만들지 못했습니다: ' + er.message); } busy(null); };
  });
}
// 빈 프로젝트 바로 만들기 — 나머지는 작업 화면 안 ‘처음 시작하기’ 안내에서
async function createBlank() {
  const L0 = await projList(); let title = '새 프로젝트', n = 2; while (L0.some(x => x.title === title)) title = '새 프로젝트 ' + n++;
  PID = await newProjectId();
  const data = projectFrom(title, [blankCut('S01_C0010', 'S01', 0, 3)], '');
  for (const [k, p] of Object.entries((await kvGet('myModels')) || {})) if (!data.presets[k] && p.kind !== 'image') data.presets[k] = { ...p, custom: true }; // 직접 추가해 둔 모델
  for (const d of ['미디어', '프리비즈', '레퍼런스/캐릭터', '레퍼런스/배경', '레퍼런스/소품', '생성단위', '생성영상']) await dirsAdd(d);
  await kvSet('proj:' + PID, data); await projTouch(PID, title, { draft: true });
  localStorage.setItem('jb-guide-' + PID, '1');
  return openProject(PID);
}
/* 컷 경계 찾기: 프레임마다 장면 변화 점수(0~1)를 받아서
   ① 아주 큰 변화(th 이상)는 무조건 경계
   ② 작아도 앞뒤 프레임들보다 툭 튀는 변화(주변 보통 값의 여러 배)면 경계 — 같은 세트·비슷한 구도로 넘어가는 컷도 잡음
   카메라가 계속 움직이는 구간(주변 값이 다 높음)은 튀지 않으므로 잘못 나누지 않음 */
async function detectScores(blob) {
  const r = await runFF(['-i', '/in/v', '-vf', "scale=320:-2,select='gte(scene,0)',metadata=print:key=lavfi.scene_score", '-an', '-f', 'null', '-'], { v: blob }, [], { allowFail: true });
  const pts = []; let t = null;
  for (const l of r.logs) {
    const m = /pts_time:([0-9.]+)/.exec(l); if (m) { t = +m[1]; continue; }
    const k = /lavfi\.scene_score=([0-9.]+)/.exec(l); if (k && t != null) { pts.push([t, +k[1]]); t = null; }
  }
  return pts;
}
function pickCuts(pts, th) {
  const S = pts.map(p => p[1]), n = S.length, out = []; if (n < 3) return out;
  const W = 12, MIN = 0.012, K = 4, GAP = 6;
  const med = a => { const b = a.slice().sort((x, y) => x - y); return b.length ? b[b.length >> 1] : 0; };
  let last = -1e9;
  for (let i = 1; i < n; i++) {
    const s = S[i]; if (s < MIN) continue;
    let peak = true; for (let j = Math.max(0, i - 3); j <= Math.min(n - 1, i + 3); j++) if (j !== i && S[j] > s) { peak = false; break; }
    if (!peak) continue;
    const around = []; for (let j = Math.max(0, i - W); j <= Math.min(n - 1, i + W); j++) if (Math.abs(j - i) > 1) around.push(S[j]);
    const base = Math.max(med(around), 0.003);
    if (s >= th || s >= base * K) { if (i - last < GAP) { if (S[last] < s) out[out.length - 1] = pts[i][0]; else continue; } else out.push(pts[i][0]); last = i; }
  }
  return out;
}
async function detect(blob, th) {
  const pts = await detectScores(blob);
  if (pts.length) return pickCuts(pts, Math.max(th || 0.3, 0.2));
  // 점수를 못 받으면 예전 방식
  const r = await runFF(['-i', '/in/v', '-vf', `scale=256:-2,select='gt(scene,${th || 0.1})',showinfo`, '-an', '-f', 'null', '-'], { v: blob }, [], { allowFail: true });
  const out = []; for (const l of r.logs) { const m = /pts_time:([0-9.]+)/.exec(l); if (m && l.includes('showinfo')) out.push(+m[1]); }
  return out;
}

/* 프로젝트 ZIP 받기 · 열기 */
const SKIP_DIR = /^\.(cache|backup)(\/|$)/;
async function projectZip(prefix) {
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
B.load = async () => {
  await swReady;
  await pcRestore().catch(() => {});
  const last = localStorage.getItem('jb-web-pid');
  // 저장 안 한 새 프로젝트는 다시 열 때(새로고침)만 남기고 나머지는 정리 · 예전 샘플(이전 버전·예전 작품 샘플)도 정리
  const reopen = !SAMPLE && !NEW && !START ? last : null;
  for (const p of await projList()) if ((p.draft && p.id !== reopen) || (isSampleTitle(p.title) && p.title !== SAMPLE_TITLE)) { try { await projDrop(p.id); } catch {} }
  const L = await projList();
  if (SAMPLE) { try { return await openSample(); } catch (e) { busy(null); return welcome('샘플을 열지 못했습니다: ' + e.message); } }
  if (NEW) { try { return await createBlank(); } catch (e) { return welcome('새 프로젝트를 만들지 못했습니다: ' + e.message); } }
  if (last && L.some(x => x.id === last) && !START) { try { return await (L.find(x => x.id === last).title === SAMPLE_TITLE ? openSample() : openProject(last)); } catch {} }
  return welcome();
};
B.save = save;
B.isDraft = async () => !!((await projList()).find(x => x.id === PID) || {}).draft;
B.backup = backup;
B.changeDir = async () => { await saveChain.catch(() => {}); return welcome(); };
B.renameProject = async name => { name = String(name || '').trim(); if (!name) throw new Error('이름이 비어 있습니다'); DATA.title = name; await save(DATA); return projectInfo(DATA); };
B.open = async rel => { // 폴더 열기 → ZIP으로 받기 · 파일 → 새 탭
  rel = rel || '';
  if (rel && await VFS.exists(rel)) { window.open(vfsUrl(rel), '_blank'); return ''; }
  if (rel) { try { const r = await outSave(rel, true); if (r && r.ok) { const t = window.__boardWeb && window.__boardWeb.toast; const m = `PC 폴더 ‘${r.name}’ 안 ${rel}에 저장했습니다${r.n ? ` (파일 ${r.n}개)` : ''}`; if (t) t(m, 5000); else uiAlert(m); return ''; } } catch (e) { uiAlert(e.message); return ''; } }
  const name = (rel ? sanitize(rel.split('/').pop()) : sanitize(DATA.title || '프로젝트')) + '.zip';
  busy('ZIP 파일로 묶는 중…');
  try {
    let entries = await projectZip(rel);
    // 프리미어 XML: 영상도 같은 폴더 구조로 함께 넣음 (XML은 편집_프리미어/, 영상은 원래 경로)
    if (rel === '편집_프리미어' && lastPremiere) { for (const r of lastPremiere) { const b = await VFS.blob(r); if (b && !entries.some(e => e.name === r)) entries.push({ name: r, blob: b }); } }
    else if (rel) entries = entries.map(e => ({ ...e, name: e.name.slice(rel.length + 1) }));
    if (!entries.length) { busy(null); uiAlert('아직 이 폴더에 파일이 없습니다.'); return ''; }
    download(await makeZip(entries), name);
  } finally { busy(null); }
  return '';
};
B.choosePrevis = async () => {
  const fs = checkSize(await pickFiles(ACC_VIDEO, false)); if (!fs.length) return null;
  const f = fs[0], rel = await uniqueRel('프리비즈/' + sanitize(f.name)); await VFS.put(rel, f); thumbCacheClear();
  return { rel, url: fresh(vfsUrl(rel)), path: DIR + '/' + rel };
};
// 처음 시작하기: 컷을 새로 나눔 (지금 컷·생성 단위는 바뀜) — 저장된 프로젝트를 고친 뒤 화면을 다시 불러옴
B.webCuts = async (how, step) => {
  await saveChain.catch(() => {});
  const data = await kvGet('proj:' + PID); let cuts, total = 0;
  const pb = data.previs ? await VFS.blob(data.previs) : null;
  if (pb) { try { const v = await loadVideo(pb); total = v.duration; freeVideo(v); } catch {} }
  if (how === 'detect') {
    if (!pb) throw new Error('먼저 3D 프리비즈 영상을 넣어 주세요');
    busy('장면이 바뀌는 곳을 찾는 중… (처음에는 영상 처리 도구 30MB를 받습니다)');
    try { cuts = cutsFromBounds(await detect(pb, 0.12), total || 10, 10); } finally { busy(null); }
  } else if (how === 'csv') {
    const [f] = await pickFiles('.xlsx,.xlsm,.xls,.csv,.tsv,.md,.markdown,.txt,text/csv,text/plain,text/markdown', false); if (!f) return false; cuts = await cutsFromDoc(f);
  } else { const st = Math.max(0.5, +step || 3), T = total || st * 10, b = []; for (let t = st; t < T - 0.25; t += st) b.push(t); cuts = cutsFromBounds(b, T, 10); }
  if (!cuts || !cuts.length) throw new Error('컷을 만들지 못했습니다');
  const old = new Map((data.scenes || []).map(x => [x.id, x]));
  data.cuts = cuts; const st = cuts.sceneTitles || {}; data.scenes = [...new Set(cuts.map(c => c.scene))].map(id => { const o = old.get(id) || { id, title: '', costume: '' }; return st[id] ? { ...o, title: st[id] } : o; }); data.units = []; data.nextUnit = 1;
  await kvSet('proj:' + PID, data); DATA = data; return cuts.length;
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
  if (rel === '편집_프리미어' && lastPremiere) for (const r of lastPremiere) { const b2 = await VFS.blob(r); if (b2 && !entries.some(e => e.name === r)) entries.push({ name: r, blob: b2 }); }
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
B.detectCuts = async (rel, th) => { const b = await VFS.blob(rel); if (!b) throw new Error('3D 릴 파일이 없습니다'); return detect(b, th); };
B.detectScores = async rel => { const b = await VFS.blob(rel); return b ? detectScores(b) : []; };
B.addRef = async group => {
  const fs = checkSize(await pickFiles(ACC_IMAGE, true)); if (!fs.length) return [];
  if (!(await checkProjectRoom(fs.reduce((a, f) => a + f.size, 0)))) return [];
  const out = []; for (const f of fs) { const rel = await uniqueRel(`레퍼런스/${group}/${sanitize(f.name)}`); await VFS.put(rel, f); out.push({ file: rel, name: stemOf(f.name) }); }
  return out;
};
// 끌어다 놓은 이미지 → 레퍼런스 폴더로 복사
B.addRefPaths = async (group, paths) => {
  const fs = []; for (const p of paths || []) { const x = await fileAt(p); if (x) fs.push(new File([x.blob], x.name)); }
  const ok = checkSize(fs); if (!ok.length) return [];
  if (!(await checkProjectRoom(ok.reduce((a, f) => a + f.size, 0)))) return [];
  const out = []; for (const f of ok) { const rel = await uniqueRel(`레퍼런스/${group}/${sanitize(f.name)}`); await VFS.put(rel, f); out.push({ file: rel, name: stemOf(f.name) }); }
  return out;
};
async function importTakeFiles(unitFolder, files) {
  files = checkSize(files.filter(f => VIDEO_RE.test(f.name))); if (!files.length) return [];
  if (!(await checkProjectRoom(files.reduce((a, f) => a + f.size, 0)))) return [];
  const out = []; for (const f of files) { const rel = await uniqueRel('생성영상/' + unitFolder + '/' + sanitize(f.name)); await VFS.put(rel, f); out.push({ file: rel, name: baseOf(rel), at: Date.now() }); }
  return out;
}
B.importTakes = async folder => importTakeFiles(folder, await pickFiles(ACC_VIDEO, true));
B.importTakePaths = async (folder, paths) => { const fs = []; for (const p of paths || []) { const x = await fileAt(p); if (!x) continue; if (x.rel && x.rel.startsWith('생성영상/' + folder + '/')) continue; fs.push(new File([x.blob], x.name)); } return importTakeFiles(folder, fs); };
B.setPrevisPath = async p => {
  const x = await fileAt(p); if (!x || !VIDEO_RE.test(x.name)) throw new Error('영상 파일을 찾을 수 없습니다');
  if (x.rel) return { rel: x.rel, url: fresh(vfsUrl(x.rel)), path: p };
  if (x.blob.size > LIMIT.file) throw new Error(`웹 버전은 파일 하나 ${MB_(LIMIT.file)}까지입니다 (${MB_(x.blob.size)})`);
  const rel = await uniqueRel('프리비즈/' + sanitize(x.name)); await VFS.put(rel, x.blob); thumbCacheClear();
  return { rel, url: fresh(vfsUrl(rel)), path: DIR + '/' + rel };
};
B.pathOf = pathOf;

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
const SLOT_OWN = { prompt: '프롬프트.txt', settings: '설정값.txt', refs: '참조 이미지', previs: '참조 영상' };
const txt = s => new Blob([String(s).replace(/\r?\n/g, '\r\n')], { type: 'text/plain' });
async function renderPrevis(src, pieces) { // → Blob(mp4) | null
  const args = [], filters = []; let n = 0; const has = !!src;
  for (const pc of pieces) {
    if (pc.dur <= 0.001) continue;
    if (pc.type === 'black' || !has) { args.push('-f', 'lavfi', '-t', pc.dur.toFixed(4), '-i', 'color=c=black:s=1280x720:r=24'); filters.push(`[${n}:v]fps=24,scale=1280:720,setsar=1,format=yuv420p,trim=duration=${pc.dur.toFixed(4)},setpts=PTS-STARTPTS[v${n}]`); }
    else {
      const inDur = Math.max(1 / 24, pc.b - pc.a); args.push('-ss', pc.a.toFixed(4), '-t', (inDur + 0.05).toFixed(4), '-i', '/in/src');
      let f = `[${n}:v]trim=duration=${inDur.toFixed(4)},setpts=PTS-STARTPTS`; if (Math.abs(pc.speed - 1) > 1e-3) f += `,setpts=PTS/${pc.speed.toFixed(6)}`;
      f += ',fps=24,scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2,setsar=1,format=yuv420p';
      if (pc.hold > 0.001) f += `,tpad=stop_mode=clone:stop_duration=${pc.hold.toFixed(4)}`;
      f += `,trim=duration=${pc.dur.toFixed(4)},setpts=PTS-STARTPTS[v${n}]`; filters.push(f);
    }
    n++;
  }
  if (!n) return null;
  const fc = filters.join(';') + ';' + Array.from({ length: n }, (_, i) => `[v${i}]`).join('') + `concat=n=${n}:v=1:a=0[out]`;
  const r = await runFF(['-loglevel', 'error', '-y', ...args, '-filter_complex', fc, '-map', '[out]', '-an', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '23', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', 'out.mp4'], has ? { src } : {}, ['out.mp4']);
  return r.out['out.mp4'] ? new Blob([r.out['out.mp4']], { type: 'video/mp4' }) : null;
}
B.exportUnits = async payload => {
  const items = new Set(payload.items || EX_ITEMS), all = EX_ITEMS.every(x => items.has(x)), results = [], total = payload.units.length;
  const src = payload.previs ? await VFS.blob(payload.previs) : null;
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
        for (const sl of slots) for (const [it, nm] of Object.entries(SLOT_OWN)) if (items.has(it)) { const p = P2(dir, sl.dir + '/' + nm); await VFS.rm(p); await VFS.del(p); }
      }
      await dirsAdd(dir);
      step('문서 쓰는 중');
      const missing = [];
      for (const sl of slots) {
        const sd = P2(dir, sl.dir);
        if (items.has('prompt')) await VFS.put(sd + '/프롬프트.txt', txt(sl.prompt));
        if (items.has('settings')) await VFS.put(sd + '/설정값.txt', txt(sl.settings));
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
            if (!made[sl.video]) made[sl.video] = await renderPrevis(src, u.videos[sl.video]);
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
  const FPS = 24, files = {}; let fileN = 0;
  for (const c of [...job.v1, ...job.v2]) {
    if (c.rel in files) continue; const b = await VFS.blob(c.rel);
    if (!b) { files[c.rel] = null; continue; }
    files[c.rel] = { id: 'file-' + (++fileN), rel: c.rel, name: baseOf(c.rel), m: await probe(b), written: false };
  }
  let clipN = 0;
  // 영상 경로: ZIP을 푼 폴더 기준 상대 경로 → 프리미어에서 ‘미디어 연결’로 첫 파일만 찾아 주면 나머지는 자동으로 연결됨
  const pathUrl = rel => '../' + rel.split('/').map(encodeURIComponent).join('/');
  const fileXml = f => { if (f.written) return `<file id="${f.id}"/>`; f.written = true; const fr = Math.max(1, Math.round(f.m.duration * FPS));
    return `<file id="${f.id}"><name>${xe(f.name)}</name><pathurl>${xe(pathUrl(f.rel))}</pathurl>${rateXml(FPS)}<duration>${fr}</duration>` +
      `<media><video><samplecharacteristics>${rateXml(FPS)}<width>${f.m.width}</width><height>${f.m.height}</height><pixelaspectratio>square</pixelaspectratio><anamorphic>FALSE</anamorphic><fielddominance>none</fielddominance></samplecharacteristics></video>` +
      (f.m.audio ? `<audio><samplecharacteristics><depth>16</depth><samplerate>48000</samplerate></samplecharacteristics><channelcount>2</channelcount></audio>` : '') + `</media></file>`; };
  const clipXml = (c, kind) => { const f = files[c.rel]; if (!f) return ''; const fr = Math.max(1, Math.round(f.m.duration * FPS)), id = 'clipitem-' + (++clipN), speed = c.speed && Math.abs(c.speed - 100) > 1e-3 ? speedFilter(c.speed) : '';
    if (kind === 'audio') return `<clipitem id="${id}"><name>${xe(c.name)}</name><enabled>TRUE</enabled><duration>${fr}</duration>${rateXml(FPS)}<start>${c.start}</start><end>${c.end}</end><in>${c.inF}</in><out>${c.outF}</out>${fileXml(f)}<sourcetrack><mediatype>audio</mediatype><trackindex>1</trackindex></sourcetrack></clipitem>`;
    return `<clipitem id="${id}"><name>${xe(c.name)}</name><enabled>TRUE</enabled><duration>${fr}</duration>${rateXml(FPS)}<start>${c.start}</start><end>${c.end}</end><in>${c.inF}</in><out>${c.outF}</out>${fileXml(f)}${speed}` + (c.label ? `<labels><label2>${xe(c.label)}</label2></labels>` : '') + `</clipitem>`; };
  const missing = Object.entries(files).filter(([, f]) => !f).map(([r]) => r);
  const v1 = job.v1.map(c => clipXml(c, 'video')).join(''), v2 = job.v2.map(c => clipXml(c, 'video')).join('');
  const a1 = job.v2.filter(c => files[c.rel] && files[c.rel].m.audio && !(c.speed && Math.abs(c.speed - 100) > 1e-3)).map(c => clipXml(c, 'audio')).join('');
  const fmt = `<format><samplecharacteristics>${rateXml(FPS)}<width>1920</width><height>1080</height><pixelaspectratio>square</pixelaspectratio><anamorphic>FALSE</anamorphic><fielddominance>none</fielddominance><colordepth>24</colordepth></samplecharacteristics></format>`;
  const markers = (job.markers || []).map(m => `<marker><name>${xe(m.name)}</name><comment>${xe(m.comment || '')}</comment><in>${m.f}</in><out>-1</out></marker>`).join('');
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE xmeml>\n<xmeml version="4"><sequence id="sequence-1"><name>${xe(job.seqName)}</name><duration>${job.durationF}</duration>${rateXml(FPS)}` +
    `<timecode>${rateXml(FPS)}<string>00:00:00:00</string><frame>0</frame><displayformat>NDF</displayformat></timecode>` +
    `<media><video>${fmt}<track>${v1}<enabled>TRUE</enabled><locked>FALSE</locked></track><track>${v2}<enabled>TRUE</enabled><locked>FALSE</locked></track></video>` +
    `<audio><numOutputChannels>2</numOutputChannels><format><samplecharacteristics><depth>16</depth><samplerate>48000</samplerate></samplecharacteristics></format><track>${a1}<enabled>TRUE</enabled><locked>FALSE</locked></track></audio></media>${markers}</sequence></xmeml>\n`;
  const rel = '편집_프리미어/' + sanitize(job.fileBase) + '.xml';
  await VFS.put(rel, new Blob([xml], { type: 'application/xml' }));
  lastPremiere = Object.values(files).filter(Boolean).map(f => f.rel);
  return { path: DIR + '/' + rel, rel, missing, clips: clipN };
};

/* ---------- 팀 공유 (.zip = share.json + files/…) ---------- */
B.sharePick = async name => name || ('공유_' + stamp() + '.zip');
B.shareDropPlan = async st => { if (!/^[\d-]+$/.test(String(st))) return false; await VFS.rm('공유/배치도 영상/' + st); return true; };
B.shareExport = async ({ name, data, files, filePath }) => {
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
  return { home: { name: '연결한 PC 폴더', path: '/pc' }, quick, drives: [], project: DIR, sep: '/' };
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
  if (dir === '/pc') return { dirs: [...PCH].map(([id, h]) => ({ name: h.name, path: '/pc/' + id })), files: [] };
  if (dir.startsWith('/pc/')) {
    const h = await pcHandle(dir); if (!h) return { dirs: [], files: [], error: '이 폴더를 열 권한이 없습니다 — 새로 고침(⟳) 후 다시 눌러 허용해 주세요' };
    const dirs = [], files = [];
    for await (const [n, c] of h.entries()) { if (n.startsWith('.')) continue; const p = dir + '/' + n;
      if (c.kind === 'directory') dirs.push({ name: n, path: p }); else { const kind = MB_KIND(n); if (!kind) continue; const f = await c.getFile(); files.push({ name: n, path: p, kind, size: f.size, mtime: f.lastModified, url: kind === 'image' ? pcUrl(f) : '' }); } }
    const cmp = (a, b) => a.name.localeCompare(b.name, 'ko', { numeric: true });
    return { dirs: dirs.sort(cmp), files: files.sort(cmp) };
  }
  const rel = relOfPath(dir); if (rel == null) return { dirs: [], files: [], error: '폴더를 열 수 없습니다' };
  const keys = await VFS.keys(rel), pre = rel ? rel + '/' : '', dset = new Set(), files = [];
  for (const d of await dirsAll()) if (d.startsWith(pre) && d.length > pre.length && !d.slice(pre.length).includes('/')) dset.add(d.slice(pre.length));
  for (const k of keys) { const rest = k.slice(pre.length); if (rest.includes('/')) { dset.add(rest.split('/')[0]); continue; } const kind = MB_KIND(rest); if (!kind) continue; const r = await VFS.get(k); files.push({ name: rest, path: DIR + '/' + k, kind, size: r ? r.size : 0, mtime: r ? r.mtime : 0, url: vfsUrl(k) }); }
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
  const list = got.filter(g => okSize.has(g.p) && MB_KIND(g.x.name));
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
B.mbReveal = async p => { const rel = relOfPath(p); if (rel == null) { const x = await fileAt(p); if (x) download(x.blob, x.name); return true; } return B.open(rel); };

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
  if (!navigator.serviceWorker.controller) { location.reload(); await new Promise(() => {}); }
})();

B._doc = { cutsFromDoc, cutsFromScript, rowsFromTextTable, rowsFromXlsx, cutsFromRows }; // 점검용
window.board = B;
})();

