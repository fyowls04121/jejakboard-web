/* 제작보드 — renderer */
(() => {
'use strict';
const api = window.board;
window.addEventListener('error', e => { try { api.log && api.log(String(e.message) + ' @' + (e.filename || '') + ':' + (e.lineno || '')); } catch {} });
window.addEventListener('unhandledrejection', e => { try { api.log && api.log('promise: ' + (e.reason && e.reason.message || e.reason)); } catch {} });
const $ = id => document.getElementById(id);
const FR = 1 / 24;
const snapF = t => Math.round(t * 24) / 24;
const PPSMAX = 24 * 48;
const BOOTV = Date.now(); // 이미지 파일을 바꿔 넣었을 때 예전 그림이 남지 않게
const phX = () => pps / 24 >= 8 ? Math.floor(et * 24 + 1e-4) / 24 * pps : et * pps; // 최대 확대: 한 프레임 48px
let SNAP = (() => { try { return localStorage.getItem('jb-snap') !== '0'; } catch { return true; } })();
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
/* 색 — 15색 팔레트 (레이블·캐릭터 공용, 라이트·다크·그레이 어디서나 차분하게 보이는 중간 톤) */
const PALETTE = [['빨강', '#C8504A'], ['산호', '#D97B5E'], ['주황', '#D9913F'], ['겨자', '#C7A43A'], ['올리브', '#8DA544'], ['초록', '#4F9D63'], ['청록', '#3C9C93'], ['하늘', '#4A9FCB'], ['파랑', '#4F78C6'], ['남보라', '#6E68C4'], ['보라', '#9469C6'], ['자주', '#B262AE'], ['분홍', '#D88AB8'], ['갈색', '#9A7656'], ['회색', '#8C8C8C']];
const PAL = Object.fromEntries(PALETTE);
const CAM_COLOR = '#1A1A1A'; // 카메라는 검정 고정
const nk = w => String(w ?? '').replace(/\s+/g, '');
// 이 프로젝트의 기본 캐릭터 색 (다른 프로젝트는 이름에 따라 팔레트에서 자동 배정)
const DEF_CHAR = { 내레이션: PAL['회색'], N: PAL['회색'] };
const AUTO = PALETTE.filter(([n]) => n !== '회색').map(x => x[1]);
const hashIdx = w => { let h = 0; for (const ch of w) h = (h * 31 + ch.codePointAt(0)) >>> 0; return h % AUTO.length; };
function whoColor(w) {
  const n = nk(w); if (n === 'cam' || n === '카메라') return CAM_COLOR;
  const cc = (P && P.charColors) || {};
  return cc[n] || cc[n.replace(/\d+$/, '')] || DEF_CHAR[n] || DEF_CHAR[n.replace(/\d+$/, '')] || (n ? AUTO[hashIdx(n)] : PAL['회색']);
}
// 등장인물 목록: 시트에 ‘신하’로만 적힌 경우 의상 칸의 ‘신하 1’, ‘신하 2’로 나눠 보여 줌
const castOf = c => c.cast.flatMap(n => { if (n !== '신하') return [n]; const sub = [...new Set(((c.costume || '').match(/신하\s*\d+/g) || []).map(x => x.replace(/\s+/g, ' ')))]; return sub.length ? sub : [n]; });
/* <… 소개 폰트> = 편집용 자막 표시 — AI 생성에서는 무시 */
const SUBRX = /<([^<>]{1,40})>/g;
const subsOf = t => [...String(t || '').matchAll(SUBRX)].map(m => m[1].trim());
const stripSubs = t => String(t || '').replace(SUBRX, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
/* (괄호) 대사 = 속마음 */
const isInner = l => /^\s*\(.*\)\s*[.!?…]*\s*$/.test(l);
const innerText = l => String(l).trim().replace(/^\(/, '').replace(/\)\s*([.!?…]*)\s*$/, '$1');
const GROUPS = ['캐릭터', '배경', '소품'];
const STATUS = ['대기', '생성 중', '검토', '완료'];
const STC = { '대기': 'var(--st-wait)', '프롬프트 작성': 'var(--st-wait)', '생성 중': 'var(--st-gen)', '검토': 'var(--st-rev)', '완료': 'var(--st-done)' };
// 배치도 표시 목록: 카메라 + 프로젝트에 나오는 등장인물 (이름은 띄어쓰기를 뺀 것이 키)
let mksCache = null, mksSig = '';
function MKS() {
  const names = []; for (const c of (P && P.cuts) || []) for (const n of castOf(c)) { const t = String(n).trim(); if (t && t !== '-' && t !== '—' && !names.includes(t)) names.push(t); }
  const sig = names.join('|') + JSON.stringify((P && P.charColors) || {}); if (mksCache && sig === mksSig) return mksCache;
  mksSig = sig; return (mksCache = [['cam', '카메라', CAM_COLOR], ...names.map(n => [nk(n), n, whoColor(n)])]);
}

let INFO = null, P = null;
let cur = 0, selUnit = null, tab = 'list'; // 처음 열면 컷 목록
let et = 0, playing = false, lastNow = 0, loop = false, sync = true;
let ES = [], EDUR = 0, PEND = 0, pps = 14; // EDUR: 컷 길이 합 · PEND: 재생 끝(컷 뒤에 놓인 연출 레퍼런스 · 오디오까지)
let trim = null, thumbs = {}, detected = [];
const pv = $('pv'), gv = $('gv');

const ICON_PLAY = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="currentColor"><path d="M4 2.5v11l9-5.5z"/></svg>', ICON_PAUSE = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="currentColor"><rect x="3.5" y="2.5" width="3" height="11"/><rect x="9.5" y="2.5" width="3" height="11"/></svg>';
// 테마 (다크/라이트) — 이 PC에 기억
const SUN = '<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><circle cx="8" cy="8" r="3"/><path d="M8 1v1.6M8 13.4V15M1 8h1.6M13.4 8H15M3.05 3.05l1.13 1.13M11.82 11.82l1.13 1.13M3.05 12.95l1.13-1.13M11.82 4.18l1.13-1.13"/></svg>';
const MOON = '<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true" fill="currentColor"><path d="M13.5 10.2A6 6 0 0 1 5.8 2.5a6 6 0 1 0 7.7 7.7z"/></svg>';
const HALF = '<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><circle cx="8" cy="8" r="6.2" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M8 1.8a6.2 6.2 0 0 1 0 12.4z" fill="currentColor"/></svg>';
// 라이트 · 그레이 · 다크 — 위쪽 유리 알약에서 누르거나 끌어서 고름 (기본 그레이. 고른 색은 이 탭에서만 기억 — 새로 들어오면 늘 그레이)
const THEMES = ['light', 'gray', 'dark'], TNAME = { dark: '다크', gray: '그레이', light: '라이트' }, TICON = { dark: MOON, gray: HALF, light: SUN };
function applyTheme(t) {
  document.documentElement.dataset.theme = t;
  document.querySelectorAll('#themeSeg [data-theme-set]').forEach(b => { const k = b.dataset.themeSet, on = k === t; if (!b.innerHTML) b.innerHTML = TICON[k]; b.title = `${TNAME[k]} 모드`; b.setAttribute('aria-label', b.title); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
}
let theme = 'gray'; try { const v = sessionStorage.getItem('jb-theme3'); theme = THEMES.includes(v) ? v : 'gray'; } catch {}
applyTheme(theme);
document.querySelectorAll('#themeSeg [data-theme-set]').forEach(b => b.onclick = () => { const t = b.dataset.themeSet; if (t === theme) return; theme = t; applyTheme(theme); try { sessionStorage.setItem('jb-theme3', theme); } catch {} if (typeof mapRedraw === 'function' && mapRedraw) mapRedraw(); });
function fmt(t) { t = Math.max(0, t + 1e-6); const f = Math.floor((t % 1) * 24), s = Math.floor(t) % 60, m = Math.floor(t / 60); return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0') + ':' + String(f).padStart(2, '0'); }
const fs2 = t => (Math.round(t * 100) / 100).toFixed(2);
// PC 프로젝트 폴더 (크롬·엣지): 연결하면 내보낸 파일이 ZIP 대신 그 폴더의 맞는 자리에 바로 저장됨
async function renderOutRow() {
  const row = $('sOutRow'); if (!row || !api.outInfo) return;
  if (!api.outSupported()) { row.innerHTML = '<span class="note">PC 폴더에 바로 저장하기는 크롬·엣지에서만 됩니다. 지금은 내보낸 파일을 ZIP으로 받습니다.</span>'; return; }
  const o = await api.outInfo();
  row.innerHTML = o
    ? `<span class="note" style="white-space:nowrap">PC 프로젝트 폴더</span><b class="mono">${esc(o.name)}</b>${o.granted ? '' : '<span class="warn">— 다음에 저장할 때 허용을 한 번 묻습니다</span>'}<button class="btn sm" type="button" id="sOutPick">다른 폴더로</button><button class="btn sm" type="button" id="sOutOff">연결 끊기</button><span class="note" style="flex-basis:100%">생성 패키지 · 프리미어 XML · 공유 파일이 이 폴더의 생성단위 / 편집_프리미어 / 공유 폴더에 바로 저장됩니다.</span>`
    : `<span class="note" style="white-space:nowrap">PC 프로젝트 폴더</span><button class="btn sm primary" type="button" id="sOutPick">PC 폴더 연결</button><span class="note" style="flex-basis:100%">연결하면 내보낸 파일이 ZIP 대신 그 폴더 안 맞는 자리(생성단위 · 편집_프리미어 · 공유 …)에 바로 정리됩니다. 프로젝트용 폴더를 고르거나 새로 만들어 고르세요.</span>`;
  $('sOutPick').onclick = async () => { const r = await api.outConnect(); if (r) { toast(`PC 폴더 ‘${r.name}’에 프로젝트 폴더를 만들었습니다`, 4000); renderOutRow(); } };
  if ($('sOutOff')) $('sOutOff').onclick = async () => { await api.outForget(); toast('PC 폴더 연결을 끊었습니다 — 이제 ZIP으로 받습니다'); renderOutRow(); };
}
// 내보낸 뒤: PC 폴더가 연결되어 있으면 바로 저장하고, 아니면 ZIP 받기 버튼
async function afterExport(rel, statusEl, zipLabel, lead) {
  const bid = 'outAgain-' + statusEl.id; let r = null; try { r = api.outSave ? await api.outSave(rel, false) : null; } catch (e) { statusEl.innerHTML = `${lead} <span class="bad">${esc(e.message)}</span>`; return; }
  if (r && r.ok) { statusEl.innerHTML = `${lead} PC 폴더 <b class="mono">${esc(r.name)}/${esc(rel)}</b>에 저장했습니다. <button class="btn sm" type="button" id="${bid}">다시 저장</button>`; $(bid).onclick = () => api.open(rel); return; }
  if (r && r.denied) { statusEl.innerHTML = `${lead} <button class="btn sm primary" type="button" id="${bid}">PC 폴더 ‘${esc(r.name)}’에 저장</button> <span class="note">(저장할 때 허용을 한 번 묻습니다)</span>`; $(bid).onclick = async () => { await api.open(rel); afterExport(rel, statusEl, zipLabel, lead); }; return; }
  statusEl.innerHTML = `${lead} <button class="btn sm" type="button" id="${bid}">${zipLabel}</button>`; $(bid).onclick = () => api.open(rel);
}
// 오류 알림: 붉은 글씨로 화면 위쪽에 좀 더 오래 — 문구로 알아봄 (되돌리기 안내가 붙은 완료 알림은 제외), 직접 지정하려면 toast(msg, ms, 'err')
const TOAST_ERR = /못했|못합니다|못 했|할 수 없|수 없습니다|잠겨 있|잠긴 줄|만 놓을 수|만 지울 수|만 붙일 수|먼저 |찾을 수 없|넘습니다|모자라|뿐이라|건너뜀|오류|실패|없습니다$|없습니다[ .(—]/;
function toast(msg, ms = 2400, kind) { const el = $('toast'); msg = String(msg); const err = kind === 'err' || (kind !== 'ok' && TOAST_ERR.test(msg) && !/되돌리기\)\s*$/.test(msg)); el.textContent = msg; el.classList.toggle('err', err); el.setAttribute('role', err ? 'alert' : 'status'); if (err) ms = Math.max(ms, 4000); el.hidden = false; clearTimeout(toast._t); toast._t = setTimeout(() => el.hidden = true, ms); }
const urlOf = rel => new URL(rel.split('/').map(encodeURIComponent).join('/'), INFO.dirUrl).href + (/\.(png|jpe?g|webp|gif)$/i.test(rel) ? '?v=' + BOOTV : '');
async function copy(text) { try { await navigator.clipboard.writeText(text); toast('복사했습니다'); } catch { toast('복사하지 못했습니다'); } }

/* ---------- save ---------- */
let saveT = null;
/* ---------- undo / redo: 모든 편집 (재생·스크롤·화면 배치 제외) ----------
   프로젝트 전체 상태(화면 설정 제외)를 기록. 이름 붙은 편집(histBefore)은 그대로 한 단계,
   그 밖의 모든 변경(입력·체크·메뉴 등)은 touch() 뒤 잠깐 멈추면 한 단계로 자동 기록 */
let lenUndo = [], lenRedo = [];
const ukey = () => 'k' + Math.random().toString(36).slice(2, 10);
const HX = new Set(['gen', 'modelsV2', 'modelsV3', 'modelsV4', 'view','lw', 'tlh', 'bw', 'vuw', 'lastTool', 'reelV2', 'reelV3', 'placeV1', 'placeS01v2', 'placeS01v3']); // 기록하지 않는 화면 설정·이전 표시
function snapState() { const o = {}; for (const k of Object.keys(P)) if (!HX.has(k)) o[k] = P[k]; return JSON.stringify(o); }
const sameState = (a, b) => a === b;
let histBase = null, histResync = false, autoT = null, ptrDown = false;
document.addEventListener('pointerdown', () => { ptrDown = true; }, true);
for (const ev of ['pointerup', 'pointercancel']) document.addEventListener(ev, () => { ptrDown = false; }, true);
window.addEventListener('blur', () => { ptrDown = false; });
// 입력칸을 벗어나면 그 칸에서 고친 것을 한 단계로 끊음 (다른 칸 입력과 섞이지 않게)
document.addEventListener('focusout', e => { if (autoT && e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) setTimeout(() => { if (autoT && !ptrDown) autoCommit(); }, 0); }, true);
function histSync() { clearTimeout(autoT); autoT = null; histResync = false; histBase = snapState(); }
const HFN = { prompt: '프롬프트', notes: '메모', refs: '레퍼런스', marks: '배치도', plan: '평면도', status: '상태', len: '길이', fit: '맞춤', srcIn: '3D 프리비즈 구간', srcOut: '3D 프리비즈 구간', src: '3D 프리비즈 영상', still: '3D 프리비즈 이미지', fm: '화면 맞춤', goff: 'AI 생성 최종 영상 위치', tin: 'AI 생성 최종 영상 시작점', pick: '고른 테이크', label: '레이블 색', shot: '샷', loc: '장소', desc: '설명', cast: '등장', costume: '의상', snd: '소리', tool: '모델', extraRefs: '레퍼런스', excludeRefs: '레퍼런스', takes: 'AI 생성 최종 영상', pick: '고른 테이크', a: '구간', b: '구간', noAudio: '소리' };
const HTN = { refs: '레퍼런스 목록', tags: '태그', charColors: '인물 색', scenes: '씬 정보', presets: '생성형 AI 모델 설정', locks: '줄 잠금', lockScen: '시나리오 잠금', lockPrompt: '프롬프트 잠금', lockRefs: '레퍼런스 잠금', ar: '화면 비율', arSet: '화면 비율', arAsked: '화면 비율', arPick: '화면 비율', lockPlan: '배치도 잠금', title: '제목', audio: '오디오', amute: '오디오 음소거', dlg: '대사', previs: '3D 프리비즈', units: '생성 단위', cuts: '컷', nextUnit: '생성 단위' };
function histLabel(oldJ, newJ) {
  try {
    const o = JSON.parse(oldJ), n = JSON.parse(newJ), J = JSON.stringify;
    const diffObj = (x, y) => [...new Set([...Object.keys(x || {}), ...Object.keys(y || {})])].filter(f => J(x?.[f]) !== J(y?.[f]));
    if (J(o.cuts) !== J(n.cuts)) { const om = new Map((o.cuts || []).map(c => [c.id, c])); for (const c of n.cuts || []) { const f = diffObj(om.get(c.id), c); if (f.length) return `${c.id} ${HFN[f[0]] || f[0]}`; } return '컷 편집'; }
    if (J(o.units) !== J(n.units)) { const om = new Map((o.units || []).map(u => [u.key, u])); for (const u of n.units || []) { const f = diffObj(om.get(u.key), u); if (f.length) return `${u.id} ${HFN[f[0]] || f[0]}`; } return '생성 단위 편집'; }
    for (const k of Object.keys({ ...o, ...n })) if (J(o[k]) !== J(n[k])) return (HTN[k] || k) + ' 편집';
  } catch {}
  return '편집';
}
function autoCommit() {
  clearTimeout(autoT); autoT = null; if (!P) return;
  if (histBase == null || histResync) { histResync = false; histBase = snapState(); return; }
  if (ptrDown || (typeof tlMode !== 'undefined' && tlMode)) { autoT = setTimeout(autoCommit, 300); return; } // 끄는 중엔 끝날 때 한 번에
  const now = snapState(); if (now === histBase) return;
  lenUndo.push({ s: histBase, label: histLabel(histBase, now) }); if (lenUndo.length > 200) lenUndo.shift(); lenRedo = []; histBase = now; updHistBtns();
}
const autoSoon = () => { clearTimeout(autoT); autoT = setTimeout(autoCommit, 700); };
function histFlush() { if (histResync) { histSync(); return; } if (autoT || (histBase != null && snapState() !== histBase)) { const keep = ptrDown; ptrDown = false; autoCommit(); ptrDown = keep; } }
function histBefore(label, snap, fx) {
  const cur0 = snapState();
  if (!histResync && histBase != null && histBase !== (snap || cur0)) { lenUndo.push({ s: histBase, label: histLabel(histBase, snap || cur0) }); } // 앞서 기록 안 된 변경 먼저
  lenUndo.push({ s: snap || cur0, label, fx }); if (lenUndo.length > 200) lenUndo.shift(); lenRedo = []; updHistBtns();
  histBase = snap ? cur0 : null; histResync = true; clearTimeout(autoT); autoT = setTimeout(autoCommit, 300);
}
const lenBefore = () => histBefore('길이 변경');
function applyState(st) {
  const o = JSON.parse(st);
  const selKey = (P.units.find(x => x.id === selUnit) || {}).key;
  const byId = new Map(C().map(c => [c.id, c])); // 컷은 같은 객체를 고쳐 씀 (열려 있는 화면이 참조)
  const cuts = (o.cuts || []).map(nc => { const c = byId.get(nc.id); if (!c) return nc; for (const k of Object.keys(c)) if (!(k in nc)) delete c[k]; return Object.assign(c, nc); });
  for (const k of Object.keys(o)) if (k !== 'cuts') P[k] = o[k];
  for (const k of Object.keys(P)) if (!HX.has(k) && k !== 'cuts' && !(k in o)) delete P[k];
  P.cuts = cuts; mksCache = null;
  for (const c of C()) { c.refs = c.refs || []; c.marks = c.marks || {}; c.cast = c.cast || []; }
  P.units = P.units || []; if (Array.isArray(P.dlg)) dlgAbs(P.dlg);
  if (selDlg && !(P.dlg || []).some(d => d.key === selDlg)) selDlg = null;
  selUnit = (P.units.find(u => u.key === selKey) || {}).id || null;
  if (cur >= C().length) cur = C().length - 1;
  if (typeof mapSel !== 'undefined' && mapSel && !C().some(c => c.id === mapSel.cut)) mapSel = null;
  gvUnit = undefined; touch(); relayout(); renderPane(); applyVideo(true); markMS(); updHistBtns();
}
function updHistBtns() {
  const u = $('bUndo'), r = $('bRedo'); if (!u) return;
  u.disabled = !lenUndo.length; r.disabled = !lenRedo.length;
  u.title = lenUndo.length ? `되돌리기: ${lenUndo[lenUndo.length - 1].label} (Ctrl+Z)` : '되돌리기 (Ctrl+Z)';
  r.title = lenRedo.length ? `다시 실행: ${lenRedo[lenRedo.length - 1].label} (Ctrl+Shift+Z)` : '다시 실행 (Ctrl+Shift+Z)';
}
function undo() { histFlush(); if (!lenUndo.length) return toast('되돌릴 편집이 없습니다'); const h = lenUndo.pop(); lenRedo.push({ s: snapState(), label: h.label, fx: h.fx }); applyState(h.s); if (h.fx) { h.fx.undo(); refreshAfterFx(); } histSync(); toast(`되돌림: ${h.label}`); }
function redo() { histFlush(); if (!lenRedo.length) return toast('다시 실행할 편집이 없습니다'); const h = lenRedo.pop(); lenUndo.push({ s: snapState(), label: h.label, fx: h.fx }); applyState(h.s); if (h.fx) { h.fx.redo(); refreshAfterFx(); } histSync(); toast(`다시 실행: ${h.label}`); }
function refreshAfterFx() { gvUnit = undefined; touch(); const keep = $('tl').scrollLeft; renderTimeline(); $('tl').scrollLeft = keep; if (tab === 'unit') renderUnitPane(); applyVideo(true); }
function touch(now) {
  if (typeof renumberCuts === 'function' && renumberCuts()) renumRefresh();
  if (histBase !== null || histResync) autoSoon();
  $('savedMsg').textContent = '저장 대기…';
  clearTimeout(saveT);
  const run = () => api.save(P).then(() => { $('savedMsg').textContent = '저장됨 ' + new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }); markSaved(); }).catch(e => { $('savedMsg').textContent = '저장 실패'; toast('저장하지 못했습니다: ' + e.message, 5000); });
  if (now) run(); else saveT = setTimeout(run, 500);
}
// 마지막 저장 시간 (맨 위) · 5분마다 자동 저장(+백업) · 저장 버튼(Ctrl+S)
let lastSaveAt = null, lastSaveKind = '', lastBackupJson = '';
const hm = d => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
const projName = () => (P && P.title) || '제목 없음';
function markSaved(kind) { lastSaveAt = new Date(); if (kind) lastSaveKind = kind; const el = $('lastSave'); if (el) { el.textContent = `마지막 저장 ${lastSaveAt.getFullYear()}.${String(lastSaveAt.getMonth() + 1).padStart(2, '0')}.${String(lastSaveAt.getDate()).padStart(2, '0')} ${hm(lastSaveAt)}${kind === 'auto' ? ' · 자동' : kind === 'manual' ? ' · 직접' : ''}`; el.title = `${lastSaveAt.toLocaleString('ko-KR')} 저장${kind ? ' — .backup 폴더에도 사본이 남았습니다' : ''}\n고칠 때마다 바로 저장되고, 5분마다 자동 저장 사본을 남깁니다`; } }
async function saveNow(kind) {
  clearTimeout(saveT); saveT = null;
  try { await api.save(P); const j = JSON.stringify(P); if (kind === 'manual' || j !== lastBackupJson) { await api.backup(kind); lastBackupJson = j; } markSaved(kind); if (kind === 'manual') toast('저장했습니다 — 이 브라우저에 사본도 남았습니다', 2500); }
  catch (e) { toast('저장하지 못했습니다: ' + e.message, 5000); }
}
setInterval(() => { if (P) saveNow('auto'); }, 5 * 60 * 1000);
window.addEventListener('beforeunload', () => { if (saveT) { clearTimeout(saveT); api.save(P); } });

/* ---------- cut timing ---------- */
const C = () => P.cuts;
const hasSrc = i => C()[i].srcIn != null && C()[i].srcOut != null && C()[i].srcOut > C()[i].srcIn;
const srcLen = i => hasSrc(i) ? C()[i].srcOut - C()[i].srcIn : null;
// 컷마다 따로 넣은 프리비즈 영상(c.src)이 있으면 그것, 없으면 통째 프리비즈
const srcRel = i => C()[i].src || P.previs || null;
const srcUrl = i => C()[i].src ? urlOf(C()[i].src) : INFO.previsUrl || null;
const anyReel = () => !!INFO.previsUrl || C().some(c => c.src);
function len(i) { if (trim && trim.i === i) return trim.len; const v = +C()[i].len; if (v > 0) return v; return srcLen(i) ?? 2; }
const fit = i => C()[i].fit === 'hold' ? 'hold' : 'speed';
const rate = i => hasSrc(i) && fit(i) === 'speed' ? srcLen(i) / len(i) : 1;
function srcAt(i, u) { if (!hasSrc(i)) return null; const c = C()[i], sl = srcLen(i); return fit(i) === 'speed' ? c.srcIn + Math.min(u * sl / len(i), sl - FR * .5) : c.srcIn + Math.min(u, sl - FR * .5); }
const frozen = (i, u) => hasSrc(i) && fit(i) === 'hold' && u >= srcLen(i) - FR;
function layout() {
  ES = []; let a = 0; for (let i = 0; i < C().length; i++) { ES.push(a); a += len(i); } EDUR = a; if (typeof syncLinkedAudio === 'function') syncLinkedAudio(); PEND = Math.max(EDUR, ...(P.audio || []).map(x => +x.t1 || 0), ...(P.units || []).filter(u => u.pick).map(u => takeRange(u)[1] || 0));
  const base = C().reduce((s, c, i) => s + (srcLen(i) ?? len(i)), 0); // 프리비즈 영상이 없는 컷은 차이 없음으로
  $('mCuts').textContent = C().length;
  $('mLen').textContent = fmt(EDUR) + ' (' + fs2(EDUR) + '초)';
  const d = EDUR - base; $('mDiff').textContent = Math.abs(d) < FR / 2 ? '3D 프리비즈와 같음' : '3D 프리비즈보다 ' + (d > 0 ? '+' : '') + fs2(d) + '초';
  $('mUnits').textContent = P.units.length;
  const sceneStarts = new Set(P.scenes.map(s => C().findIndex(c => c.scene === s.id)));
  $('cutMarks').innerHTML = ES.slice(1).map((s, k) => `<span class="cutmark${sceneStarts.has(k + 1) ? ' scene' : ''}" style="left:${s / PEND * 100}%"></span>`).join('');
  $('unitMarks').innerHTML = P.units.map(u => { const r = unitRange(u); return `<span style="left:${r[0] / PEND * 100}%;width:${(r[1] - r[0]) / PEND * 100}%"></span>`; }).join('');
}
function cutAtE(t) { let lo = 0, hi = ES.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (ES[m] <= t + 1e-4) lo = m; else hi = m - 1; } return lo; }
const cutIdx = id => C().findIndex(c => c.id === id);

/* ---------- units (anchored to cuts so they follow length edits) ---------- */
// 컷 경계에서 반 프레임 안이면 경계에 딱 붙임 (자석으로 붙인 끝·시작이 0.0002초씩 어긋나 옆 컷이 단위에 끼어들던 문제)
function posToAnchor(t) {
  t = Math.max(0, Math.min(EDUR, t)); const n = C().length;
  if (t >= EDUR - FR / 2) return { cut: C()[n - 1].id, off: len(n - 1) };
  const i = cutAtE(t);
  for (const j of [i, i + 1]) if (j > 0 && j < n && Math.abs(ES[j] - t) < FR / 2) return { cut: C()[j].id, off: 0 };
  if (t < FR / 2) return { cut: C()[0].id, off: 0 };
  return { cut: C()[i].id, off: +(t - ES[i]).toFixed(4) };
}
// 예전에 저장된 단위 끝·시작 중 경계에 붙어야 할 것을 바로잡음 (불러올 때 한 번)
function normUnitAnchors() { let n = 0; for (const u of P.units || []) for (const k of ['a', 'b']) { if (!u[k] || cutIdx(u[k].cut) < 0) continue; const na = posToAnchor(anchorToPos(u[k])); if (na.cut !== u[k].cut || Math.abs(na.off - u[k].off) > 1e-6) if (na.off === 0 || na.off === len(cutIdx(na.cut))) { u[k] = na; n++; } } return n; }
function anchorToPos(a) { const i = cutIdx(a.cut); if (i < 0) return 0; return ES[i] + Math.min(a.off, len(i)); }
function unitRange(u) { return [anchorToPos(u.a), anchorToPos(u.b)]; }
// 단위에 반 프레임 넘게 걸친 컷만 그 단위의 컷으로 셈 (경계에 살짝 걸친 컷이 두 단위 프롬프트에 겹쳐 들어가지 않게)
function setUnitSt(u, st) { u.status = st; for (const i of unitCuts(u)) C()[i].status = st; }
function unitCuts(u) { const [A, B] = unitRange(u); const out = []; for (let i = 0; i < C().length; i++) { const s = ES[i], e = s + len(i); if (Math.min(e, B) - Math.max(s, A) > FR / 2) out.push(i); } return out; }

/* ---------- 대사 클립: 타임라인 ‘대사’ 줄에서 위치·길이 조절, 지우기 — 편집 타임라인의 절대 시간(t0~t1)으로 저장해서 컷 길이를 바꿔도 움직이지 않음 ---------- */
let selDlg = null, selReel = null, selTake = null;
/* 레이블 색 (프리미어식) — 기본: 프리비즈 파랑 · 생성 영상 청록 · 생성 단위 남보라 · 대사는 인물 색 */
const LDEF = { previs: '#808C97', gen: '#5E98A3', units: '#5A7896', a1: '#5E98A3', aud: '#86A8BF', vref: '#7E8E9C' }; // 타임라인 기본 색: 스틸 블루 계열 · 프리비즈 회색
const labelCut = c => c.label || LDEF.previs, labelUnit = u => u.label || LDEF.units, labelGen = u => u.glabel || LDEF.gen, labelDlg = d => d.label || whoColor(d.who), labelA1 = u => u.alabel || LDEF.a1, labelAud = a => a.label || (a.tr === 0 ? LDEF.vref : LDEF.aud);
/* 줄 잠금 (타임라인) */
const IMG_F = /\.(png|jpe?g|webp|gif|bmp)$/i, isImgF = f => IMG_F.test(f || '');
const TRNAME = { previs: '3D 프리비즈', gen: 'AI 생성 최종 영상', units: '생성 단위', dlg: '대사', a0: '연출 레퍼런스', a1: 'A1 오디오', a2: 'A2 오디오', a3: 'A3 오디오' };
const TRK_OF = { thumbs: 'previs', gen: 'gen', units: 'units', dlgs: 'dlg', vref: 'a0', aud1: 'a1', aud2: 'a2', aud3: 'a3' };
// 오디오 줄은 기본 A1~A3, 겹치게 놓으면 아래로 A8까지 자동으로 늘어남 (빈 줄은 다시 접힘)
const AMAX = 8; for (let k = 4; k <= AMAX; k++) { TRNAME['a' + k] = `A${k} 오디오`; TRK_OF['aud' + k] = 'a' + k; }
const audN = () => Math.min(AMAX, Math.max(3, ...((P && P.audio) || []).map(x => +x.tr || 0)));
const trOfEl = el => { const t = el && el.closest && el.closest('.trk.aud'); if (!t) return null; const m = [...t.classList].find(c => /^aud\d+$/.test(c)); return m ? +m.slice(3) : null; };
const isLocked = t => !!(P && P.locks && P.locks[t]);
// 생성 단위 하나만 묶음 잠금 (u.lock) — 줄 전체 잠금과 같은 동작을 그 단위에만: 끌면 아래 컷 묶음째 · 길이 · 삭제 · 자르기 막힘
const uLocked = u => !!u && (isLocked('units') || !!u.lock);
function uGuard(u) { if (!u || !u.lock || isLocked('units')) return isLocked('units') ? lockGuard('units') : false; toast(`${u.id}는 묶음 잠금 상태입니다 — 단위의 자물쇠를 눌러 풀면 길이 조절 · 삭제 · 자르기를 할 수 있습니다`, 3500); return true; }
function toggleULock(u) { histBefore(`${u.id} ${u.lock ? '잠금 풀기' : '묶음 잠그기'}`); if (u.lock) delete u.lock; else u.lock = true; touch(); const keep = tlEl.scrollLeft; renderTimeline(); tlEl.scrollLeft = keep; if (tab === 'unit') renderUnitPane(); toast(u.lock ? `${u.id} 묶음 잠금 — 이 단위를 끌면 아래 컷 묶음이 함께 움직이고, 길이 · 삭제 · 자르기는 막힙니다` : `${u.id} 잠금 풀림`, 3000, 'ok'); }
function lockGuard(t) { if (!isLocked(t)) return false; toast(t === 'units' ? '생성 단위가 묶음 잠금 상태입니다 — 단위를 끌면 아래 클립이 함께 움직이고, 단위 추가 · 길이 · 삭제는 막힙니다. ‘묶음’ 버튼을 눌러 풀 수 있습니다' : `${TRNAME[t]} 줄이 잠겨 있습니다 — 줄 이름을 우클릭하거나 자물쇠 아이콘을 눌러 풀 수 있습니다`, 3000, 'err'); return true; }
/* 줄 보이기/숨기기 (눈 표시) — 숨긴 줄은 흐리게, 프리비즈·생성 영상은 모니터 화면도 꺼짐 */
const LOCK_ON = '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M5 7.5V5a3 3 0 0 1 6 0v2.5" fill="none"/><rect x="2.8" y="7" width="10.4" height="7.4" rx="1.6" fill="currentColor"/></svg>'; // 잠김: 고리를 닫고 몸통을 채움
const LOCK_OFF = '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" stroke-linecap="round"><rect x="2.8" y="8.2" width="9" height="6.4" rx="1.5"/><path d="M9 8.2V4.2a2.7 2.7 0 0 1 5.4 0V6"/></svg>'; // 풀림: 빈 몸통 · 고리를 옆으로 활짝 연 모양
const EYE_ON = '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M1 8s2.6-4.5 7-4.5S15 8 15 8s-2.6 4.5-7 4.5S1 8 1 8z"/><circle cx="8" cy="8" r="2"/></svg>';
const EYE_OFF = '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M1 8s2.6-4.5 7-4.5S15 8 15 8s-2.6 4.5-7 4.5S1 8 1 8z"/><path d="M2 2l12 12"/></svg>';
const isHidden = t => !!(P && P.hide && P.hide[t]);
const eyeBtn = t => `<button type="button" class="eye${isHidden(t) ? ' on' : ''}" data-eye="${t}" title="${TRNAME[t]} 줄 ${isHidden(t) ? '보이기' : '숨기기'}" aria-pressed="${isHidden(t)}">${isHidden(t) ? EYE_OFF : EYE_ON}</button>`;
function applyHide() {
  for (const [id, t] of [['pvScreen', 'previs'], ['gvScreen', 'gen']]) { const el = $(id); if (!el) continue; el.classList.toggle('off', isHidden(t)); el.dataset.off = `${TRNAME[t]} 줄을 숨겼습니다 — 타임라인의 눈 표시를 누르면 다시 보입니다`; }
}
function toggleHide(t) { P.hide = { ...(P.hide || {}), [t]: !isHidden(t) }; touch(); const keep = tlEl.scrollLeft; renderTimeline(); tlEl.scrollLeft = keep; if (t === 'a0') applyVideo(true); toast(`${TRNAME[t]} 줄 ${isHidden(t) ? '숨김' : '보임'}`); }
function toggleLock(t) { P.locks = { ...(P.locks || {}), [t]: !isLocked(t) }; touch(); const keep = tlEl.scrollLeft; renderTimeline(); tlEl.scrollLeft = keep; toast(t === 'units' ? (isLocked(t) ? '생성 단위 묶음 잠금 — 이제 단위나 그 안의 클립을 끌면 프리비즈 · 연출 레퍼런스 · 생성 영상 · 대사 · 오디오가 함께 움직입니다' : '생성 단위 묶음 풀림 — 클립을 하나씩 자유롭게 옮길 수 있습니다') : `${TRNAME[t]} 줄 ${isLocked(t) ? '잠금' : '잠금 풀림'}`, t === 'units' ? 3500 : 2400, 'ok'); }
/* 여러 개 선택 (드래그 박스 · Ctrl/Shift+클릭) — 키: 컷 id · 단위 key · 대사 key */
const MS = { cuts: new Set(), units: new Set(), gens: new Set(), dlgs: new Set(), auds: new Set(), a1: new Set() };
const msSize = () => Object.values(MS).reduce((n, x) => n + x.size, 0);
function msClear() { for (const k in MS) MS[k].clear(); }
const msOf = { cut: 'cuts', unit: 'units', gen: 'gens', dlg: 'dlgs', aud: 'auds', a1: 'a1' };
function msPick(kind, key, e) { const set = MS[msOf[kind]]; if (e && (e.ctrlKey || e.metaKey || e.shiftKey)) { set.has(key) ? set.delete(key) : set.add(key); } else { msClear(); set.add(key); } markMS(); }
function markMS() {
  const db = $('tlDel'); if (db) db.classList.toggle('none', !msSize());
  const ukey = id => (P.units.find(u => u.id === id) || {}).key;
  document.querySelectorAll('#tlInner .trk.thumbs .blk[data-i]').forEach(b => b.classList.toggle('msel', MS.cuts.has((C()[+b.dataset.i] || {}).id)));
  document.querySelectorAll('#tlInner .trk.gen .blk[data-u]').forEach(b => b.classList.toggle('msel', MS.gens.has(ukey(b.dataset.u))));
  document.querySelectorAll('#tlInner .trk.units .blk[data-u]').forEach(b => b.classList.toggle('msel', MS.units.has(ukey(b.dataset.u))));
  document.querySelectorAll('#tlInner .blk.dl').forEach(b => b.classList.toggle('msel', MS.dlgs.has(b.dataset.dk)));
  document.querySelectorAll('#tlInner .blk.au[data-ak]').forEach(b => b.classList.toggle('msel', MS.auds.has(b.dataset.ak)));
  document.querySelectorAll('#tlInner .blk.a1[data-u]').forEach(b => b.classList.toggle('msel', MS.a1.has(ukey(b.dataset.u))));
}
// 선택한 것들이 차지하는 시간 범위
function msSpan() {
  let a = Infinity, b = -Infinity; const add = (x, y) => { a = Math.min(a, x); b = Math.max(b, y); };
  C().forEach((c, i) => { if (MS.cuts.has(c.id)) add(ES[i], ES[i] + len(i)); });
  for (const u of P.units) { if (MS.units.has(u.key)) add(...unitRange(u)); if (MS.gens.has(u.key)) add(...takeRange(u)); }
  for (const d of P.dlg || []) if (MS.dlgs.has(d.key)) add(...dlgRange(d));
  for (const x of P.audio || []) if (MS.auds.has(x.key)) add(x.t0, x.t1);
  for (const u of P.units) if (MS.a1.has(u.key)) add(...takeRange(u));
  return a < b ? [a, b] : null;
}
// 레이블 바꾸기 대상: 우클릭한 것이 선택 안에 있으면 선택 전체, 아니면 그것 하나
function labelTargets(kind, obj) {
  const key = kind === 'cut' ? obj.id : obj.key, inSel = MS[msOf[kind]].has(key) && msSize() > 1;
  if (!inSel) return [{ kind, obj }];
  const out = []; C().forEach(c => { if (MS.cuts.has(c.id)) out.push({ kind: 'cut', obj: c }); });
  for (const u of P.units) { if (MS.units.has(u.key)) out.push({ kind: 'unit', obj: u }); if (MS.gens.has(u.key)) out.push({ kind: 'gen', obj: u }); }
  for (const d of P.dlg || []) if (MS.dlgs.has(d.key)) out.push({ kind: 'dlg', obj: d });
  for (const x of P.audio || []) if (MS.auds.has(x.key)) out.push({ kind: 'aud', obj: x });
  for (const u of P.units) if (MS.a1.has(u.key)) out.push({ kind: 'a1', obj: u });
  return out;
}
function applyLabel(targets, hx) {
  histBefore(`레이블 ${targets.length}개`);
  for (const { kind, obj } of targets) { const f = kind === 'gen' ? 'glabel' : kind === 'a1' ? 'alabel' : 'label'; if (hx) obj[f] = hx; else delete obj[f]; }
  touch(); const keep = tlEl.scrollLeft; renderTimeline(); tlEl.scrollLeft = keep;
}
// 삭제 버튼은 고른 것이 있을 때만 또렷하게 (타임라인을 다시 그릴 때도 맞춤)
{ const rt0 = renderTimeline; renderTimeline = function (...a) { const r = rt0.apply(this, a); const db = $('tlDel'); if (db) db.classList.toggle('none', !msSize()); return r; }; }
function setAR(k, quiet) { if ((P.ar || '16:9') === k) return; const before = P.ar; const put = v => { if (v) P.ar = v; else delete P.ar; applyAR(); if (tab === 'set') renderSetPane(); applyVideo(true); };
  histBefore('화면 비율 바꾸기', null, { undo: () => put(before), redo: () => put(k) }); P.arSet = true; put(k); touch(true); if (!quiet) toast(`화면 비율을 ${k} (${arOf()[1]}×${arOf()[2]})로 바꿨습니다 (Ctrl+Z로 되돌리기)`, 3500); }
// 새 프로젝트를 처음 열 때: 화면 비율부터 고르기 (안내는 고른 뒤에 뜸)
function arPicker() {
  const wrap = document.createElement('div'); wrap.className = 'jb-dlg arpick';
  const shape = (w, h) => { const k = 46 / Math.max(w, h); return `<span class="arshape" style="width:${Math.round(w * k)}px;height:${Math.round(h * k)}px"></span>`; };
  wrap.innerHTML = `<div class="jb-dlg-card" role="dialog" aria-modal="true" aria-labelledby="arpT"><h3 id="arpT">화면 비율을 골라 주세요</h3><p>모니터 · 생성 패키지 프리비즈 영상 · 프리미어 시퀀스가 이 비율로 만들어집니다. 나중에 설정 탭에서 바꿀 수 있습니다.</p>
    <div class="argrid">${ARS.map((a, k) => `<button type="button" class="arbtn${k ? '' : ' on'}" data-ar="${a[0]}">${shape(a[1], a[2])}<b>${a[0]}</b><span>${a[3]}</span><span class="note">${a[1]}×${a[2]}</span></button>`).join('')}</div></div>`;
  const pick = k => { delete P.arPick; P.ar = k; P.arSet = true; applyAR(); touch(true); if (tab === 'set') renderSetPane(); applyVideo(true); wrap.classList.add('jb-out'); setTimeout(() => wrap.remove(), 170); document.removeEventListener('keydown', key, true); toast(`화면 비율 ${k} (${arOf()[1]}×${arOf()[2]})로 시작합니다 — 설정 탭에서 바꿀 수 있습니다`, 3000); };
  const key = e => { const bs = [...wrap.querySelectorAll('.arbtn')], i = bs.indexOf(document.activeElement);
    if (e.key === 'Escape' || (e.key === 'Enter' && i < 0)) { e.preventDefault(); e.stopPropagation(); pick('16:9'); }
    else if (/^Arrow/.test(e.key) && i >= 0) { e.preventDefault(); e.stopPropagation(); bs[(i + (e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1) + bs.length) % bs.length].focus(); }
    else if (!wrap.contains(e.target)) e.stopPropagation(); };
  wrap.addEventListener('click', e => { const b = e.target.closest('[data-ar]'); if (b) pick(b.dataset.ar); });
  document.addEventListener('keydown', key, true); document.body.appendChild(wrap); wrap.querySelector('.arbtn').focus();
}
// 프로젝트 비율을 아직 안 정했는데 처음 보는 영상 비율이 다르면 한 번 물어봄
const nearAR = (w, h) => ARS.reduce((b, a) => Math.abs(Math.log((a[1] / a[2]) / (w / h))) < Math.abs(Math.log((b[1] / b[2]) / (w / h))) ? a : b);
let arAsking = false;
async function arAsk(w, h) {
  if (!w || !h || P.arSet || P.arAsked || arAsking) return; const a = nearAR(w, h); if (a === arOf()) return;
  arAsking = true; const ok = await uiConfirm(`이 영상은 ${w}×${h} (${a[0]} 쪽)입니다. 지금 프로젝트는 ${arOf()[0]}입니다.\n\n프로젝트 화면 비율을 ${a[0]} (${a[1]}×${a[2]})로 맞출까요? 설정 탭에서 언제든 바꿀 수 있습니다.`, { title: '화면 비율을 맞출까요?', ok: a[0] + '로 맞추기', cancel: arOf()[0] + ' 그대로' });
  arAsking = false; P.arAsked = true; touch(); if (ok) setAR(a[0]); else P.arSet = true;
}
// 고른 클립 (3D 프리비즈 컷 · AI 생성 최종 영상 · 연출 레퍼런스) → 화면 맞춤 대상
let selVref = null;
function fitTargets() {
  const out = [], seen = new Set(), add = (o, label) => { if (o && !seen.has(o)) { seen.add(o); out.push({ o, label }); } };
  for (const c of C()) if (MS.cuts.has(c.id) && (hasSrc(C().indexOf(c)) && srcUrl(C().indexOf(c)) || c.still)) add(c, c.id);
  if (selReel != null && C()[selReel]) add(C()[selReel], C()[selReel].id);
  for (const u of P.units) if ((MS.gens.has(u.key) || u.id === selTake) && u.pick) add(u, u.id + ' 생성 영상');
  for (const x of P.audio || []) if (x.tr === 0 && (MS.auds.has(x.key) || x.key === selVref)) add(x, x.name);
  return out;
}
function fitSync() { const t = fitTargets(); for (const [id, m] of [['tlFill', 'fill'], ['tlCover', 'cover']]) { const b = $(id); if (!b) continue; b.classList.toggle('none', !t.length); b.classList.toggle('on', !!t.length && t.every(x => x.o.fm === m)); } }
function setFit(m) {
  const t = fitTargets(); if (!t.length) return toast('비율을 맞출 클립을 먼저 고르세요 — 3D 프리비즈 · AI 생성 최종 영상 · 연출 레퍼런스 클립을 누르거나 빈 곳에서 끌어 여러 개 고른 뒤', 4000);
  const off = t.every(x => x.o.fm === m); histBefore(off ? '화면 맞춤 되돌리기' : FM_NAME[m]);
  for (const x of t) { if (off) delete x.o.fm; else x.o.fm = m; }
  touch(); applyVideo(true); fitSync();
  toast(off ? `${t.length}개 클립을 원래대로(맞추기 · 남는 곳 검게) 돌렸습니다` : `${t.length}개 클립: ${FM_NAME[m]} — ${m === 'fill' ? '화면 비율에 맞게 가로·세로를 늘립니다 (모양이 바뀔 수 있음)' : '화면을 꽉 채우고 넘치는 쪽은 잘립니다'} (한 번 더 누르면 원래대로 · Ctrl+Z)`, 4000);
}
// 우클릭 메뉴의 화면 맞춤: 누른 클립이 고른 것 안에 있으면 고른 것 전부, 아니면 그 클립만
// 타임라인 클립 이름 바꾸기 — 비우면 기본 이름. 프리미어 내보내기에 이 이름이 들어감
async function renameClip(o, def, what) {
  let n = await uiPrompt(`${what} 이름 — 비우면 기본 이름(${def})으로 돌아갑니다`, o.cname || def, { ok: '바꾸기', title: '이름 바꾸기' }); if (n == null) return;
  n = n.replace(/[\r\n]+/g, ' ').trim(); if ((o.cname || '') === (n === def ? '' : n)) return;
  histBefore(`이름 바꾸기 → ${n || def}`); if (!n || n === def) delete o.cname; else o.cname = n.slice(0, 120);
  touch(); const keep = tlEl.scrollLeft; renderTimeline(); tlEl.scrollLeft = keep; if (tab === 'cut') renderCutPane(); toast(`이름: ${o.cname || def} (Ctrl+Z로 되돌리기)`, 2500);
}
const renIt = (o, def, what) => ({ label: '✏ 이름 바꾸기', fn: () => renameClip(o, def, what) });
function fitMenu(o, label) {
  let t = fitTargets(); if (!t.some(x => x.o === o)) t = [{ o, label }];
  const cur = t.every(x => x.o.fm === t[0].o.fm) ? (t[0].o.fm || '') : null, many = t.length > 1 ? ` (${t.length}개)` : '';
  const put = m => { histBefore(m ? `${FM_NAME[m]}${many}` : `화면 맞춤 원래대로${many}`); for (const x of t) { if (m) x.o.fm = m; else delete x.o.fm; } touch(); applyVideo(true); fitSync(); const keep = tlEl.scrollLeft; renderTimeline(); tlEl.scrollLeft = keep; toast(`${t.length > 1 ? t.length + '개 클립' : t[0].label}: ${m ? FM_NAME[m] : '맞추기 (남는 곳 검게)'} (Ctrl+Z로 되돌리기)`, 3000); };
  return [{ sec: '화면 비율 맞춤' + many }, { label: '맞추기 — 남는 곳은 검게 (기본)', on: cur === '', fn: () => put(null) }, { label: '늘려 채우기 — 비율 무시', on: cur === 'fill', fn: () => put('fill') }, { label: '잘라 채우기 — 넘치는 쪽 잘림', on: cur === 'cover', fn: () => put('cover') }];
}
$('tlFill').onclick = () => setFit('fill'); $('tlCover').onclick = () => setFit('cover');
{ const ms0 = markSel; markSel = function () { const r = ms0.apply(this, arguments); fitSync(); return r; }; }
{ const rt1 = renderTimeline; renderTimeline = function (...a) { const r = rt1.apply(this, a); fitSync(); return r; }; }
pv.addEventListener('loadedmetadata', () => arAsk(pv.videoWidth, pv.videoHeight));
$('tlDel').onclick = () => { if (msSize()) deleteSelection(); else toast('지울 것을 먼저 고르세요 — 클립을 누르거나, 빈 곳에서 끌어 여러 개 고른 뒤 Delete', 3000); };
// 선택한 것 지우기 (줄 잠금 존중) — 대사: 지우기 · 생성 단위: 지우기 · 생성 영상: 고른 테이크 빼기 · 프리비즈: ‘프리비즈 없음’
function deleteSelection() {
  const pre = snapState(), skipped = new Set(); let n = 0;
  const genB = {}, genA = {};
  if (MS.gens.size) { if (isLocked('gen')) skipped.add('gen'); else for (const u of P.units) if (MS.gens.has(u.key) && u.pick) { if (GP && GP.k === u.key && gapGenPiece(u, GP.i)) { n++; GP = null; continue; } genB[u.key] = { takes: clone(u.takes || []), pick: u.pick }; const rest = (u.takes || []).filter(t => t.file !== u.pick); u.takes = rest; u.pick = rest.length ? rest[rest.length - 1].file : null; genA[u.key] = { takes: clone(rest), pick: u.pick }; n++; } }
  if (MS.dlgs.size) { if (isLocked('dlg')) skipped.add('dlg'); else { const before = (P.dlg || []).length; P.dlg = (P.dlg || []).filter(d => !MS.dlgs.has(d.key)); n += before - P.dlg.length; } }

  if (MS.auds.size) { const before = (P.audio || []).length; P.audio = (P.audio || []).filter(x => { if (!MS.auds.has(x.key)) return true; if (isLocked('a' + x.tr)) { skipped.add('a' + x.tr); return true; } return false; }); n += before - P.audio.length; }
  if (MS.a1.size) { if (isLocked('a1')) skipped.add('a1'); else for (const u of P.units) if (MS.a1.has(u.key) && !u.noAudio) { u.noAudio = true; n++; } }
  if (MS.units.size) { if (isLocked('units')) skipped.add('units'); else { const before = P.units.length; const lockedSel = P.units.filter(u => MS.units.has(u.key) && u.lock); if (lockedSel.length) setTimeout(() => toast(`묶음 잠금된 생성 단위 ${lockedSel.map(u => u.id).join(', ')}는 지우지 않았습니다 — 자물쇠를 눌러 푼 뒤 지우세요`, 3500), 50); P.units = P.units.filter(u => !MS.units.has(u.key) || u.lock); n += before - P.units.length; selUnit = null; renumberUnits(); } }
  // 프리비즈 컷: 컷 삭제 (뒤가 당겨짐) — 3D 프리비즈만 빼려면 우클릭 › ‘3D 프리비즈 빼기’
  const cutsB = clone(C()); let cutN = 0;
  if (MS.cuts.size) { if (isLocked('previs')) skipped.add('previs'); else { for (let i = C().length - 1; i >= 0; i--) if (MS.cuts.has(C()[i].id) && C().length > 1) { cutRemoveCore(i); cutN++; n++; } if (!cutN && C().length === 1 && MS.cuts.has(C()[0].id) && !isShell()) { blankShell(C()[0]); cutN++; n++; layout(); toast('컷은 하나가 늘 남아 있어야 해서, 마지막 컷은 지우는 대신 빈칸으로 비웠습니다 (Ctrl+Z로 되돌리기)', 4500); } if (cutN) { renumberUnits(); if (cur >= C().length) cur = C().length - 1; selReel = null; } } }
  if (skipped.size) toast(`잠긴 줄은 건너뜀: ${[...skipped].map(t => TRNAME[t]).join(', ')}`, 3000);
  if (!n) return;
  const put = v => { for (const [k, x] of Object.entries(v)) { const u = P.units.find(y => y.key === k); if (u) { u.takes = clone(x.takes); u.pick = x.pick; } } };
  const cutsA = cutN ? clone(C()) : null, hasG = Object.keys(genB).length;
  histBefore(cutN ? `${cutN === 1 && n === 1 ? ((cutsB.find(c => !cutsA.some(x => x.id === c.id)) || { id: cutsB[0].id + ' 비우기 —' }).id + ' 컷 삭제').replace(' 비우기 — 컷 삭제', ' 컷 비우기') : `선택한 ${n}개 지우기`}` : `선택한 ${n}개 지우기`, pre, hasG ? { undo: () => put(genB), redo: () => put(genA) } : undefined);
  msClear(); selDlg = selReel = selTake = null; refreshAfterFx(); relayout(); if (tab === 'cut') renderCutPane();
  toast(`${n}개를 지웠습니다${cutN ? ` (프리비즈 컷 ${cutN}개 — 뒤가 당겨짐)` : ''} (생성 영상 파일은 폴더에 남음 · Ctrl+Z로 되돌리기)`, 3500);
}
// 생성 단위 줄 우클릭: 그 위치에 / 선택한 구간으로 생성 단위 추가
function addUnitAt(t) { if (lockGuard('units')) return; const { mn, mx } = limOf(curTool()); const L = Math.min(mx, Math.max(mn, 8));
  if (t >= EDUR - .2) { // 단위가 이미 끝까지 덮었으면: 끝에 빈 컷을 이어 붙이고 그 자리에 새 단위 (한 번에 되돌리기)
    if (lockGuard('previs')) return; const pre = snapState(), A = EDUR; if (isShell()) { C()[0].len = r4(L); C()[0].srcIn = C()[0].srcOut = null; layout(); } else appendCutCore(L); createUnit(isShell() ? 0 : A, EDUR, 'a', pre); return; }
  const A = Math.max(0, Math.min(EDUR - mn, snapEdge(t, false))); createUnit(A, Math.min(EDUR, A + L), 'a'); }
function addUnitFromSel() { if (lockGuard('units')) return; const sp = msSpan(); if (!sp) return toast('먼저 타임라인에서 끌어서 여러 개를 고르세요'); createUnit(sp[0], sp[1], 'a'); msClear(); markMS(); } // 타임라인에서 고른 3D 프리비즈 클립(컷 번호) · 생성 영상(단위 id)
const dnorm = s => String(s || '').replace(/[\s.…·,~!?]/g, '');
const dlgRange = d => d.t0 != null ? [d.t0, d.t1] : [anchorToPos(d.a), anchorToPos(d.b)];
// 예전(컷에 묶인) 대사를 지금 위치의 절대 시간으로 바꿈
function dlgAbs(list) { let ch = false; for (const d of list || []) if (d.t0 == null && d.a) { const [a, b] = dlgRange(d); d.t0 = r4(a); d.t1 = r4(b); delete d.a; delete d.b; ch = true; } return ch; }
const sceneAt = t => (C()[cutAtE(Math.max(0, t) + 1e-3)] || {}).scene;
const r4 = v => +(+v).toFixed(4);
// 프로젝트 화면 비율 (P.ar) — 모니터 · 생성 패키지 프리비즈 영상 · 프리미어 시퀀스에 씀
const ARS = [['16:9', 1920, 1080, '가로 (유튜브 · 영화)'], ['9:16', 1080, 1920, '세로 (쇼츠 · 릴스)'], ['1:1', 1080, 1080, '정사각'], ['4:5', 1080, 1350, '세로 피드'], ['4:3', 1440, 1080, '클래식 TV'], ['3:4', 1080, 1440, '세로 인물'], ['21:9', 2520, 1080, '울트라와이드'], ['2.39:1', 1920, 804, '시네마스코프']];
// 해상도 (P.res) — 짧은 쪽 1080 · 1440 · 2160. 프리미어 시퀀스 크기에만 씀 (모니터는 비율만, 생성 패키지 프리비즈는 생성 모델 입력이라 1080 기준)
const RES = [['hd', 'HD', 1080], ['2k', '2K', 1440], ['4k', '4K', 2160]];
const resOf = () => (P && RES.find(r => r[0] === P.res)) || RES[0];
const arPx = () => { const [, w, h] = arOf(), k = resOf()[2] / 1080, ev = v => Math.round(v * k / 2) * 2; return [ev(w), ev(h)]; };
const arOf = () => (P && ARS.find(a => a[0] === P.ar)) || ARS[0]; // 프로젝트를 열기 전(P 없음)에도 불림 — 플로팅 보기를 쓰던 브라우저
function applyAR() { const [, w, h] = arOf(); document.documentElement.style.setProperty('--arw', w); document.documentElement.style.setProperty('--arh', h); if (typeof placePip === 'function') try { placePip(); } catch {} }
// 클립 화면 맞춤 (fm): 없음=맞추기(남는 곳 검게) · 'fill'=늘려 채우기(비율 무시) · 'cover'=잘라 채우기(넘치는 쪽 잘림)
const FM_CSS = fm => fm === 'fill' ? 'fill' : fm === 'cover' ? 'cover' : 'contain';
const FM_NAME = { fill: '늘려 채우기', cover: '잘라 채우기' };
// 시트에서 온 컷별 대사로 처음 클립을 만듦: 한 컷에 여러 줄이면 컷을 나눠 갖고, 다음 컷에 같은 대사가 이어지면 한 클립으로 합침
function buildDlg() {
  const out = []; let open = [];
  C().forEach((c, i) => {
    const ls = c.dialog || [], n = ls.length, L = len(i), next = [];
    ls.forEach(([w, t], k) => {
      const hit = open.find(o => o.who === w && dnorm(o.text) === dnorm(t) && !next.includes(o));
      if (hit) { hit.t1 = r4(ES[i] + (k + 1) / n * L); next.push(hit); return; }
      const d = { key: `d_${c.id}_${k}`, who: w, text: t, t0: r4(ES[i] + k / n * L), t1: r4(ES[i] + (k + 1) / n * L) };
      out.push(d); next.push(d);
    });
    open = next;
  });
  return out;
}
// 대사 번역: 구글 시트(장면 구성표)의 영어 대사 + 영어를 다시 한국어로 옮긴 해석. 한글 원문(문장부호·띄어쓰기 무시)으로 찾음
const DLG_TR = new Map();
const dlgTr = t => DLG_TR.get(dnorm(t)) || null;
const dlgTrD = d => (d && (d.en != null || d.back != null)) ? { en: d.en || '', back: d.back || '' } : dlgTr(d ? d.text : '');
const scenLocked = () => !P || P.lockScen !== false, planLocked = () => !P || P.lockPlan !== false;
// 프롬프트 · 레퍼런스 잠금 (켜야 잠김 — 예전 프로젝트는 풀린 채로)
const promptLocked = () => !!P && P.lockPrompt === true, refsLocked = () => !!P && P.lockRefs === true;
const lockBtnHtml = (on, attr, what) => `<button class="btn sm lockbtn${on ? '' : ' on'}" type="button" ${attr} title="${on ? `${what}을(를) 고치려면 누르세요` : `지금은 풀려 있습니다 — 누르면 ${what}을(를) 잠급니다`}">${on ? LOCK_ON + ' 잠김 · 눌러서 고치기' : LOCK_OFF + ' 풀림 · 눌러서 잠그기'}</button>`;
function promptGuard() { if (!promptLocked()) return false; toast('프롬프트가 잠겨 있습니다 — 프롬프트 옆 ‘잠김 · 눌러서 고치기’를 누르세요', 3000); return true; }
function refsGuard() { if (!refsLocked()) return false; toast('레퍼런스가 잠겨 있습니다 — 레퍼런스 탭 위의 ‘잠김 · 눌러서 고치기’를 누르세요', 3000); return true; }
function toggleLockP(k, name) { const was = P[k] === true; if (was) delete P[k]; else P[k] = true; touch(true); renderPane(); toast(was ? `${name} 잠금을 풀었습니다` : `${name}을(를) 저장하고 잠갔습니다`); }
const dlgTrHtmlD = d => { const r = dlgTrD(d); return r && (r.en || r.back) ? `<div class="dl-tr"><div><span class="lg">EN</span>${esc(r.en)}</div><div><span class="lg">해석</span>${esc(r.back)}</div></div>` : ''; };
const dlgTrHtml = t => { const r = dlgTr(t); return r ? `<div class="dl-tr"><div><span class="lg">EN</span>${esc(r.en)}</div><div><span class="lg">해석</span>${esc(r.back)}</div></div>` : ''; };
const dlgSorted = () => [...(P.dlg || [])].sort((x, y) => dlgRange(x)[0] - dlgRange(y)[0] || dlgRange(x)[1] - dlgRange(y)[1]);
// 컷과 겹치는 대사 (컷 정보·내보내기에 씀)
function dlgOfCut(i) { const s = ES[i], e = s + len(i); return dlgSorted().filter(d => { const [a, b] = dlgRange(d); return Math.min(b, e) - Math.max(a, s) > .04; }).map(d => [d.who, d.text]); }
// 생성 단위 안에서 이 컷에 시작하는 대사 (첫 컷은 단위 앞에서 시작해 걸친 대사도)
function dlgStartIn(i, A, B, first) { const s0 = ES[i], e0 = s0 + len(i); return dlgSorted().filter(d => { const [a, b] = dlgRange(d); if (a >= B - 1e-3 || b <= A + 1e-3) return false; return (a >= s0 - 1e-4 && a < e0 - 1e-4) || (first && a < s0); }); }
const dlgLine = (d, A, B, inner) => { const [a, b] = dlgRange(d), r = dlgTrD(d), t = `[${fs2(Math.max(a, A) - A)}–${fs2(Math.min(b, B) - A)}초]`; return dlgLine0(d, t, inner) + (r && r.en ? ` / 영어: "${r.en}"` : ''); };
const dlgLine0 = (d, t, inner) => { return isInner(d.text) ? `${t} 속마음 ${d.who} (보이스오버, ${inner}): "${innerText(d.text)}"` : d.who === '내레이션' ? `${t} 내레이션 (화면 밖 목소리): "${d.text}"` : `${t} 대사 ${d.who}: "${d.text}"`; };
// 시트에는 있지만 타임라인에서 지운 대사
function dlgMissing(i) { const all = P.dlg || []; return (C()[i].dialog || []).filter(([w, t]) => !all.some(d => d.who === w && dnorm(d.text) === dnorm(t))); }
// 생성 영상 지우기: 단위에서 고른 테이크를 뺌 (파일은 생성영상 폴더에 그대로 남음)
function deleteTake(uid) {
  if (lockGuard('gen')) return;
  const u = P.units.find(x => x.id === uid); if (!u || !u.pick) { selTake = null; return; }
  const key = u.key, before = { takes: clone(u.takes || []), pick: u.pick }, gone = (u.takes || []).find(t => t.file === u.pick);
  const rest = (u.takes || []).filter(t => t.file !== u.pick), after = { takes: rest, pick: rest.length ? rest[rest.length - 1].file : null };
  const put = v => { const x = P.units.find(y => y.key === key); if (x) { x.takes = clone(v.takes); x.pick = v.pick; } };
  histBefore(`${uid} 생성 영상 빼기`, null, { undo: () => put(before), redo: () => put(after) });
  put(after); selTake = null; refreshAfterFx();
  toast(`${uid}에서 ‘${gone ? gone.name : '영상'}’을 뺐습니다${after.pick ? ' — 다른 테이크로 바뀜' : ''} (파일은 생성영상 폴더에 남아 있음 · Ctrl+Z로 되돌리기)`, 4500);
}
// 3D 프리비즈 지우기: 그 컷을 ‘프리비즈 없음’으로 (3D 프리비즈 파일은 그대로)
function deleteReel(i) {
  if (lockGuard('previs')) return;
  const c = C()[i]; selReel = null; if (!c || !hasSrc(i)) { relayout(); return toast(`${c ? c.id : ''}에는 3D 프리비즈 구간이 없습니다`); }
  histBefore(`${c.id} 3D 프리비즈 빼기`); if (!(+c.len > 0)) c.len = r4(len(i)); c.srcIn = null; c.srcOut = null; delete c.src; touch(); relayout(); if (tab === 'cut') renderCutPane(); applyVideo(true);
  toast(`${c.id}의 3D 프리비즈 구간을 뺐습니다 — 화면은 검은 화면 (Ctrl+Z로 되돌리기)`, 4000);
}
function deleteDlg(d) {
  if (lockGuard('dlg')) return;
  histBefore(`대사 지우기 (${d.who})`);
  P.dlg = P.dlg.filter(x => x !== d); selDlg = null; touch(); relayout(); if (tab === 'cut') renderCutPane();
  toast(`대사를 지웠습니다 — ${d.who}: ${d.text.slice(0, 24)}${d.text.length > 24 ? '…' : ''} (Ctrl+Z로 되돌리기)`, 3500);
}
function restoreDlg(i, w, t) {
  if (lockGuard('dlg')) return;
  histBefore(`대사 다시 넣기 (${w})`);
  const c = C()[i], d = { key: 'd' + ukey(), who: w, text: t, t0: r4(ES[i]), t1: r4(ES[i] + len(i)) };
  P.dlg.push(d); selDlg = d.key; touch(); relayout(); if (tab === 'cut') renderCutPane();
  toast(`${c.id}에 대사를 다시 넣었습니다 — 타임라인에서 길이를 맞추세요`, 3500);
}
const preset = u => P.presets[u.tool] || null;
// 많이 쓰는 생성형 AI 모델 (2026년 말 기준) — 제한 값은 설정 탭에서 고칠 수 있음
const MODEL_DEFAULTS = {"seedance25":{"kind":"video","name":"Seedance 2.5","minSec":4,"maxSec":30,"fixed":[],"maxImages":30,"maxVideos":10,"maxAudio":10,"note":"ByteDance. 4~30초, 최대 4K. 참조 이미지 30장 · 영상 10개 · 오디오 10개까지. 긴 구간·여러 샷을 한 번에."},"kling4":{"kind":"video","name":"Kling 4.0","minSec":3,"maxSec":30,"fixed":[],"maxImages":10,"maxVideos":5,"maxAudio":0,"note":"Kuaishou. 3~30초, 최대 4K. 참조 이미지 10장 · 영상 5개까지(입력 합계 15개)."},"veo31":{"kind":"video","name":"Veo 3.1","minSec":4,"maxSec":8,"fixed":[4,6,8],"maxImages":3,"maxVideos":0,"maxAudio":0,"note":"Google. 4·6·8초, 1080p, 소리 포함. 짧고 완성도 높은 컷에. 참조 이미지 3장까지."},"wan3":{"kind":"video","name":"Wan 3.0","minSec":2,"maxSec":30,"fixed":[],"maxImages":4,"maxVideos":0,"maxAudio":0,"note":"Alibaba. 2~30초, 1080p, 소리 포함. 참조 개수는 쓰는 서비스에서 확인하세요."},"minimax_h3":{"kind":"video","name":"MiniMax H3","minSec":5,"maxSec":15,"fixed":[],"maxImages":9,"maxVideos":3,"maxAudio":3,"note":"MiniMax. 5~15초, 최대 2K. 참조 이미지 9장 · 영상 3개 · 오디오 3개까지."}};
const SEED25 = MODEL_DEFAULTS.seedance25;
const isImg = pr => !!pr && pr.kind === 'image';
const kindOf = pr => (pr && pr.kind) || 'video';
const lenTxt = pr => !pr ? '' : isImg(pr) ? '참조 이미지 ' + pr.maxImages + '장까지' : (pr.fixed && pr.fixed.length ? pr.fixed.join('·') + '초' : pr.minSec + '~' + pr.maxSec + '초');
const curTool = () => (P.presets[P.lastTool] ? P.lastTool : (Object.keys(P.presets).find(k => !P.presets[k].off && kindOf(P.presets[k]) === 'video') || Object.keys(P.presets)[0]));
// 준비된 프롬프트의 모델 번호(2.0 / 2.5) → 지금 프로젝트의 모델 이름
const genML = m => (P.presets[m === '2.0' ? 'seedance2' : 'seedance25'] || {}).name || ('Seedance ' + m);
const genTxt = s => String(s || '').replace(/Seedance 2\.0|영상 모델 A/g, genML('2.0')).replace(/Seedance 2\.5|영상 모델 B/g, genML('2.5'));
// 모델 고르기 버튼 (켠 모델만, 지금 고른 모델은 꺼져 있어도 보임)
function modelChips(cur) {
  const grp = (kind, label) => { const ks = Object.keys(P.presets).filter(k => kindOf(P.presets[k]) === kind && (!P.presets[k].off || k === cur)); return ks.length ? `<div class="mrow"><span class="mlab">${label}</span>${ks.map(k => `<button type="button" class="mchip${k === cur ? ' on' : ''}" data-model="${k}" title="${esc(P.presets[k].note || '')}">${esc(P.presets[k].name)}<small>${esc(lenTxt(P.presets[k]))}</small></button>`).join('')}</div>` : ''; };
  return grp('video', '영상') + '<button type="button" class="mmore" data-gomodels>모델 켜고 끄기 · 이름 바꾸기 →</button>';
}
function limOf(tool) { const pr = P.presets[tool]; const mn = Math.max(.2, +(pr && pr.minSec) || .2), mx = Math.max(mn, +(pr && pr.maxSec) || Infinity); return { mn, mx, pr }; }
// 도구의 최소~최대 길이 안으로 구간을 맞춤. keep: 'a' = 시작 고정, 'b' = 끝 고정
function fitRange(a, b, tool, keep = 'a') {
  const { mn, mx } = limOf(tool);
  let L = Math.min(Math.max(b - a, mn), mx, EDUR);
  if (keep === 'b') a = b - L; else b = a + L;
  if (b > EDUR) { b = EDUR; a = Math.max(0, b - L); }
  if (a < 0) { a = 0; b = Math.min(EDUR, L); }
  a = snapF(a); b = snapF(b);
  if (b - a < mn - 1e-3 && b - a < EDUR - 1e-3) b = Math.min(EDUR, snapF(a + mn + FR / 2));
  if (b - a > mx + 1e-3) b = snapF(a + mx - FR / 2);
  return [a, b];
}
function fitUnit(u, keep = 'a') { const [A, B] = unitRange(u); const [a, b] = fitRange(A, B, u.tool, keep); const ch = Math.abs(a - A) > 1e-3 || Math.abs(b - B) > 1e-3; if (ch) { u.a = posToAnchor(a); u.b = posToAnchor(b); } return ch; }
function unitRefs(u) {
  const ids = []; for (const i of unitCuts(u)) for (const r of C()[i].refs || []) if (!ids.includes(r)) ids.push(r);
  for (const r of u.extraRefs || []) if (!ids.includes(r)) ids.push(r);
  const ex = new Set(u.excludeRefs || []);
  return GROUPS.flatMap(g => ids.filter(k => P.refs[k] && P.refs[k].group === g && !ex.has(k)));
}
function unitIssues(u) {
  const [A, B] = unitRange(u), L = B - A, pr = preset(u), out = [];
  if (L < 0.2) out.push(['bad', '구간이 너무 짧습니다.']);
  if (pr) {
    if (!isImg(pr) && L > pr.maxSec + 1e-3) out.push(['bad', `${pr.name} 최대 ${pr.maxSec}초를 ${fs2(L - pr.maxSec)}초 넘습니다.`]);
    if (!isImg(pr) && L < pr.minSec - 1e-3) out.push(['bad', `${pr.name} 최소 ${pr.minSec}초보다 ${fs2(pr.minSec - L)}초 짧습니다.`]);
    if (!isImg(pr) && pr.fixed && pr.fixed.length && !pr.fixed.some(f => Math.abs(f - L) < FR)) out.push(['warn', `${pr.name}는 ${pr.fixed.join('초 / ')}초로만 생성됩니다. ${pr.fixed.find(f => f >= L - FR) ? pr.fixed.find(f => f >= L - FR) + '초로 생성 후 잘라 쓰기' : '구간을 나누세요'}.`]);
    const n = unitRefs(u).length;
    if (pr.maxImages != null && n > pr.maxImages) out.push(['bad', `레퍼런스 이미지 ${n}장 — ${pr.name}는 ${pr.maxImages}장까지입니다. 빼거나 합치세요.`]);
  } else out.push(['warn', '생성형 AI 모델을 고르세요.']);
  for (const v of P.units) if (v !== u) { const [a, b] = unitRange(v); if (a < B - 1e-3 && b > A + 1e-3) { out.push(['warn', `${v.id}와 구간이 겹칩니다.`]); break; } }
  return out;
}
function unitFolder(u) { return u.id; }
function unitAt(t) { return P.units.find(u => { const [a, b] = unitRange(u); return t >= a - 1e-4 && t < b - 1e-4; }) || null; }
// 생성 영상(고른 테이크)의 자리 = 생성 단위 자리 + goff. 생성 단위를 옮기면 함께 움직이고, 생성 영상만 끌면 goff만 바뀜
function takeRange(u) { const [a, b] = unitRange(u), o = u.goff || 0; return [a + o, b + o]; }
function takeAt(t) { return P.units.find(u => { if (!u.pick || !(u.takes || []).some(x => x.file === u.pick)) return false; const [a, b] = takeRange(u); return t >= a - 1e-4 && t < b - 1e-4 && !gGone(u, t); }) || null; }
/* 생성 영상만 자르기·조각 지우기 — 생성 단위는 그대로. 고른 테이크에 원본 영상 초로 기록 (tk.sp: 자른 곳, tk.gaps: 지운 조각) */
const tkOf = u => u && u.pick ? (u.takes || []).find(t => t.file === u.pick) || null : null;
const gSrcAt = (u, t) => t - takeRange(u)[0] + (u.tin || 0);
function gGone(u, t) { const tk = tkOf(u); if (!tk || !tk.gaps || !tk.gaps.length) return false; const s = gSrcAt(u, t); return tk.gaps.some(([x, y]) => s >= x - 1e-4 && s < y - 1e-4); }
function gPieces(u) { const tk = tkOf(u), [a, b] = takeRange(u); if (!tk || (!tk.sp && !tk.gaps)) return [{ a, b, i: 0, gone: false }]; const o = a - (u.tin || 0);
  const cuts = [...new Set([...(tk.sp || []), ...(tk.gaps || []).flat()])].map(s => s + o).filter(t => t > a + 1e-3 && t < b - 1e-3).sort((p, q) => p - q), ed = [a, ...cuts, b], out = [];
  for (let k = 0; k + 1 < ed.length; k++) { if (ed[k + 1] - ed[k] < 1e-3) continue; out.push({ a: ed[k], b: ed[k + 1], i: out.length, gone: gGone(u, (ed[k] + ed[k + 1]) / 2) }); } return out; }
const gVis = u => gPieces(u).filter(p => !p.gone);
function splitGenAt(u, t) { const tk = tkOf(u); if (!tk) return false; const [a, b] = takeRange(u); if (t <= a + FR || t >= b - FR || gGone(u, t)) return false; const s = r4(gSrcAt(u, t)); if ((tk.sp || []).some(x => Math.abs(x - s) < FR)) return false; tk.sp = [...(tk.sp || []), s].sort((p, q) => p - q); return true; }
function gapGenPiece(u, i) { const tk = tkOf(u), p = gPieces(u)[i]; if (!tk || !p || p.gone) return false; const o = takeRange(u)[0] - (u.tin || 0); tk.gaps = [...(tk.gaps || []), [r4(p.a - o), r4(p.b - o)]]; return true; }
let GP = null; // 고른 생성 영상 조각 { k: 단위 key, i }

/* ---------- playback engine ---------- */
function setCut(i, opts = {}) { saveView();
  i = Math.max(0, Math.min(C().length - 1, i));
  const changed = i !== cur; cur = i;
  if (opts.seek) seekE(ES[i], true);
  if (changed || opts.force) { if (tab === 'cut') renderCutPane(); markScenes(); }
  markTimeline(); markList();
  if (opts.scroll !== false) scrollTimeline();
}
let gvUnit = null;
// 모니터 빈 화면: 내용이 바뀔 때만 다시 씀 (재생 중 매 프레임 불려도 버튼이 살아 있게)
let slateKey = ''; const setSlate = (k, html) => { if (slateKey !== k) { slateKey = k; $('pvSlate').innerHTML = html; } };
// 새 빈 프로젝트: 샘플 먼저 보기 + 시작 3단계
const START_CARD = `<button class="sc-x" type="button" data-st="x" title="닫기" aria-label="닫기">×</button><h4>처음이라면 샘플부터 둘러보세요</h4>
  <p>컷 · 생성 단위 · 프롬프트가 다 채워진 예시 프로젝트입니다. 새 탭에서 열려서 여기 작업은 그대로 남아요.</p>
  <div class="sc-act"><a class="btn sm primary" href="/app/?sample" target="_blank" rel="noopener">샘플 둘러보기</a><button class="btn sm" type="button" data-st="tour">화면 안내 보기</button></div>
  <div class="sc-h">내 프로젝트는 이렇게 시작해요</div>
  <ol><li><b>컷 나누기 (글콘티)</b><span>컷 정보 탭에서 장면 설명 · 대사를 직접 적거나 붙여 넣습니다</span></li>
  <li><b>생성 단위로 묶기</b><span>AI로 한 번에 만들 컷들을 타임라인 ‘생성 단위’ 줄에서 끌어 묶어요</span></li></ol>
  <p class="sc-note">레퍼런스 이미지 · AI 생성 최종 영상은 순서와 상관없이 아무 때나 타임라인에 끌어다 놓으면 들어갑니다.</p>`;
// 빈 프로젝트(프리비즈 없음 · 컷 1개 · 단위 없음)일 때만 모니터 자리에 띄움 — 닫으면 이 프로젝트에선 다시 안 뜸
let startOn = null; const startKey = () => 'jb-start-x-' + localStorage.getItem('jb-web-pid');
function startSync(noReel) {
  const on = false && !!(noReel && C().length <= 1 && !P.units.length && !/^샘플( — |$)/.test(P.title || '') && !localStorage.getItem(startKey()));
  if (on === startOn) return; startOn = on;
  let el = $('startCard');
  if (on && !el) { el = document.createElement('div'); el.id = 'startCard'; el.className = 'startc'; el.setAttribute('role', 'region'); el.setAttribute('aria-label', '처음 시작하기'); el.innerHTML = START_CARD; $('leftMon').appendChild(el); el.addEventListener('click', startClick); }
  if (el) el.hidden = !on;
}
async function startClick(e) {
  const b = e.target.closest('[data-st]'); if (!b) return;
  if (b.dataset.st === 'x') { try { localStorage.setItem(startKey(), '1'); } catch {} startSync(!anyReel()); return; }
  if (b.dataset.st === 'tour') { if (window.__tour) window.__tour.start(0); return; }
  if (b.dataset.st === 'reel') { toast('복사하는 중…', 10000); const r = await api.choosePrevis(); if (!r) { $('toast').hidden = true; return; } setPrevisUndoable(r); toast('프리비즈 영상을 넣었습니다. 다음은 설정 탭에서 컷 나누기 (Ctrl+Z로 되돌리기)', 5000); setTab('set'); }
}
function applyVideo(force) {
  const i = cutAtE(et), u = et - ES[i], past = et >= EDUR - 1e-4; let tgt = past ? null : srcAt(i, u);
  const noReel = !anyReel() && !C().some(c => c.still), still = past ? null : C()[i].still || null; // still: 3D 프리비즈 줄에 넣은 이미지 (그 컷 동안 정지 화면)
  pv.style.objectFit = $('pvImg').style.objectFit = past ? '' : FM_CSS(C()[i].fm);
  pvImgShow(still);
  // 레이어처럼: 프리비즈가 있으면 프리비즈, 없는 구간(프리비즈 없음 · 프리비즈에 이 컷 구간 없음)은 그 시간의 연출 레퍼런스
  const rx = (noReel || tgt == null) && !still && !isHidden('a0') ? (P.audio || []).filter(x => x.tr === 0 && et >= x.t0 && et < x.t1).pop() : null;
  rvShow(rx);
  $('pvSlate').hidden = !(noReel || tgt == null) || !!rx || !!still;
  startSync(noReel);
  if (noReel) setSlate('noreel', `<strong>3D 프리비즈가 아직 없습니다</strong><span class="note">컷 정보부터 적어도 됩니다. 프리비즈를 만들면 타임라인 ‘3D 프리비즈’ 줄에 끌어다 놓거나 설정 탭에서 고르세요.</span>`);
  else if (past) setSlate('past', `<strong>컷이 끝난 뒤</strong><span class="note">컷 뒤에 놓인 연출 레퍼런스 · 오디오만 재생됩니다. 컷을 늘리려면 컷 목록에서 ‘＋ 컷 추가’</span>`);
  else if (tgt == null) setSlate('gap' + i, `<strong>${esc(C()[i].id)}</strong><span class="note">3D 프리비즈에 이 컷의 구간이 없습니다 (검은 화면)</span>`);
  const want = !noReel && tgt != null ? srcUrl(i) : null;
  if (want && pv.dataset.url !== want) { pvLoad(want); tgt = null; } // 다른 영상 컷으로 넘어감 → 불러온 뒤(loadedmetadata) 다시 맞춤
  if (!noReel && tgt != null && want) {
    if (playing && !frozen(i, u)) {
      const r = Math.min(16, Math.max(.0625, rate(i)));
      if (Math.abs(pv.playbackRate - r) > .001) pv.playbackRate = r;
      if (force || Math.abs(pv.currentTime - tgt) > .18) pv.currentTime = tgt;
      if (pv.paused) pv.play().catch(() => {});
    } else {
      if (!pv.paused) pv.pause();
      if (force || Math.abs(pv.currentTime - tgt) > FR * .6) pv.currentTime = tgt;
    }
  } else if (!pv.paused) pv.pause();
  // generated take of the unit under the playhead
  const tu = takeAt(et), un = tu || unitAt(et);
  const take = tu && tu.pick && (tu.takes || []).find(t => t.file === tu.pick);
  const tImg = !!take && isImgF(take.file), gi = $('gvImg');
  if (un !== gvUnit || (take && (tImg ? gi.dataset.file : gv.dataset.file) !== take.file) || (!take && (gv.dataset.file || gi.dataset.file))) {
    gvUnit = un;
    if (take && !tImg) { gv.src = urlOf(take.file); gv.dataset.file = take.file; } else if (gv.dataset.file || gv.getAttribute('src')) { gv.removeAttribute('src'); delete gv.dataset.file; gv.load(); }
    if (tImg) { gi.src = urlOf(take.file); gi.dataset.file = take.file; } else { gi.removeAttribute('src'); delete gi.dataset.file; }
    gv.hidden = !take || tImg; gi.hidden = !tImg; gv.style.objectFit = gi.style.objectFit = FM_CSS(tu && tu.fm); $('gvEmpty').hidden = !!take;
    $('gvNote').textContent = un ? `${un.id}${take ? ' · ' + take.name : ''}` : '';
    force = true;
  }
  gv.style.objectFit = gi.style.objectFit = FM_CSS(tu && tu.fm);
  if (sync && take && !tImg && gv.readyState > 0) {
    const gu = et - takeRange(un)[0] + (un.tin || 0), gd = gv.duration || 0, gt = Math.min(gu, Math.max(0, gd - .04));
    if (playing && gu < gd - .04) { if (force || Math.abs(gv.currentTime - gt) > .25) gv.currentTime = gt; if (gv.paused) gv.play().catch(() => {}); }
    else { if (!gv.paused) gv.pause(); if (force || Math.abs(gv.currentTime - gt) > .05) gv.currentTime = gt; }
  }
  audioTick(force);
}
gv.addEventListener('loadedmetadata', () => applyVideo(true));
const rv = $('rv');
function pvLoad(url) { pv.dataset.url = url || ''; if (url) pv.src = url; else { pv.removeAttribute('src'); pv.load(); } }
function pvImgShow(f) { const el = $('pvImg'); if (!f || isHidden('previs')) { el.hidden = true; return; } if (el.dataset.file !== f) { el.src = urlOf(f); el.dataset.file = f; } el.hidden = false; }
function rvShow(x) {
  const im = !!x && isImgF(x.file), ri = $('rvImg'); ri.hidden = !im; rv.style.objectFit = ri.style.objectFit = FM_CSS(x && x.fm);
  if (im) { rv.hidden = true; $('pvSrc').textContent = '연출 레퍼런스'; $('pvScreen').classList.add('ref'); if (ri.dataset.file !== x.file) { ri.src = urlOf(x.file); ri.dataset.file = x.file; } $('rvTag').textContent = '연출 레퍼런스 · ' + x.name; if (!rv.paused) rv.pause(); return; }
  rv.hidden = !x; $('pvSrc').textContent = x ? '연출 레퍼런스' : '3D 프리비즈'; $('pvScreen').classList.toggle('ref', !!x);
  if (!x) { if (!rv.paused) rv.pause(); return; }
  let f = false; if (rv.dataset.file !== x.file) { rv.src = urlOf(x.file); rv.dataset.file = x.file; f = true; }
  $('rvTag').textContent = '연출 레퍼런스 · ' + x.name;
  if (rv.readyState < 1) return;
  const t = Math.min((x.in || 0) + (et - x.t0), Math.max(0, (rv.duration || 0) - .04));
  if (playing) { if (f || Math.abs(rv.currentTime - t) > .25) rv.currentTime = t; if (rv.paused) rv.play().catch(() => {}); }
  else { if (!rv.paused) rv.pause(); if (f || Math.abs(rv.currentTime - t) > FR * .6) rv.currentTime = t; }
}
rv.addEventListener('loadedmetadata', () => applyVideo(true));
// 재생 중엔 매 프레임 불림 → 글자·위치가 바뀐 때만 화면에 씀 (안 바뀐 걸 다시 쓰면 브라우저가 매번 다시 계산함)
const _w = {};
function setTxt(id, v, html) { if (_w[id] === v) return; const el = $(id); if (!el) return; _w[id] = v; if (html) el.innerHTML = v; else el.textContent = v; }
function setSty(id, k, v) { const key = id + '.' + k; if (_w[key] === v) return; const el = $(id); if (!el) return; _w[key] = v; el.style[k] = v; }
function paint() {
  const i = cur, u = et - ES[i], r = rate(i), fz = frozen(i, u);
  setTxt('pvIdx', `${i + 1}/${C().length}`);
  setTxt('pvName', C()[i].id + ' · ' + (C()[i].shot || '').split(' · ')[0]);
  setTxt('pvTc', fmt(u) + ' / ' + fmt(len(i)) + (Math.abs(r - 1) > .005 ? '  ×' + r.toFixed(2) : '') + (fz ? '  정지' : ''));
  const s = et >= EDUR - 1e-4 ? null : srcAt(i, u);
  setTxt('pvGlobal', `<b>${fmt(et)}</b> / ${fmt(PEND)}<span class="sub">${C()[cutAtE(et)] && C()[cutAtE(et)].still && et < EDUR ? '이미지' : s != null && srcUrl(cutAtE(et)) ? '프리비즈 ' + fmt(s) : '프리비즈 없음'}</span>`, true); setTxt('tlTc', fmt(et));
  const pc = (et / PEND * 100).toFixed(2) + '%'; setSty('pvProg', 'width', pc); setSty('knob', 'left', pc);
  const ph = $('ph'); if (ph) { const x = phX().toFixed(1) + 'px'; if (ph.style.left !== x) ph.style.left = x; }
  mapTick();
}
// ↑↓: 프리미어처럼 편집점(컷 시작 · 컷 끝 · 맨 뒤 클립 끝)으로 이동 — 마지막 컷에서 ↓는 타임라인 끝, 컷 중간에서 ↑는 그 컷 시작
function jumpEdit(d) {
  const pts = [...new Set([...ES, EDUR, PEND].map(r4))].sort((a, b) => a - b), eps = FR * .6;
  const t = d > 0 ? pts.find(p => p > et + eps) : [...pts].reverse().find(p => p < et - eps);
  if (t == null) return;
  const i = Math.min(C().length - 1, cutAtE(Math.min(t, EDUR - 1e-4)));
  if (t >= EDUR - 1e-4) { seekE(t); if (cur !== i) setCut(i, { scroll: false }); scrollTo(t); }
  else setCut(i, { seek: true });
}
function seekE(t, quiet) {
  et = Math.max(0, Math.min(PEND - FR * .5, t));
  const i = cutAtE(et); if (i !== cur) { if (quiet) { cur = i; if (tab === 'cut') renderCutPane(); markTimeline(); markScenes(); } else setCut(i, { scroll: false }); }
  applyVideo(true); paint();
}
function loopRange() {
  const m = $('loopMode').value;
  if (m === 'unit') { const u = selUnit && P.units.find(x => x.id === selUnit) || unitAt(et); if (u) return unitRange(u); }
  if (m === 'scene') { const sc = C()[cur].scene; const idx = C().map((c, k) => c.scene === sc ? k : -1).filter(k => k >= 0); return [ES[idx[0]], ES[idx[idx.length - 1]] + len(idx[idx.length - 1])]; }
  return [ES[cur], ES[cur] + len(cur)];
}
function frame(now) {
  if (!playing) return;
  const dt = Math.min(.1, (now - lastNow) / 1000); lastNow = now;
  const lr = loop ? loopRange() : null;
  et += dt;
  if (lr && et >= lr[1]) et = lr[0];
  if (et >= PEND) { et = PEND - FR * .5; setPlaying(false); paint(); return; }
  const i = cutAtE(et), changed = i !== cur;
  if (changed) setCut(i, { scroll: true });
  applyVideo(changed); paint();
  requestAnimationFrame(frame);
}
function setPlaying(p) {
  playing = p; for (const id of ['bPlay', 'tlPlay']) { const b = $(id); if (!b) continue; b.innerHTML = p ? ICON_PAUSE : ICON_PLAY; b.classList.toggle('on', p); }
  if (p) { if (loop) { const lr = loopRange(); if (et < lr[0] || et >= lr[1]) et = lr[0]; } if (et >= PEND - FR) et = 0; lastNow = performance.now(); applyVideo(true); requestAnimationFrame(frame); }
  else { pv.pause(); gv.pause(); applyVideo(true); }
}
pv.addEventListener('loadedmetadata', () => { applyVideo(true); paint(); });
$('bPlay').onclick = () => setPlaying(!playing);
$('tlPlay').onclick = () => setPlaying(!playing);
$('tlPrev').onclick = () => $('bPrev').click();
$('tlNext').onclick = () => $('bNext').click();
$('bPrev').onclick = () => setCut((et - ES[cur] > .5) ? cur : cur - 1, { seek: true });
$('bNext').onclick = () => setCut(cur + 1, { seek: true });
$('bStepB').onclick = () => { if (playing) setPlaying(false); seekE(et - FR); };
$('bStepF').onclick = () => { if (playing) setPlaying(false); seekE(et + FR); };
$('bLoop').onclick = e => { loop = !loop; e.currentTarget.classList.toggle('on', loop); e.currentTarget.setAttribute('aria-pressed', loop); const lm = $('loopMode'); lm.disabled = !loop; lm.classList.toggle('dim', !loop); lm.title = loop ? '반복 재생 범위' : '반복 재생 범위 — 왼쪽 반복 버튼을 켜면 고를 수 있습니다'; };
$('bSync').onclick = e => { sync = !sync; e.currentTarget.classList.toggle('on', sync); if (!sync) gv.pause(); else applyVideo(true); };
let lastArea = 'tl'; document.addEventListener('pointerdown', e => { if (e.target.closest('#tl')) lastArea = 'tl'; else if (e.target.closest('#mapBox,.kb')) lastArea = 'map'; else if (e.target.closest('#mb')) lastArea = 'mb'; else if (e.target.closest('#pane-lib')) lastArea = 'lib'; }, true);
function msOnly(kind, key) { msClear(); MS[msOf[kind]].add(key); markMS(); }
document.addEventListener('keydown', e => {
  const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
  if (mod && k === 's') { e.preventDefault(); saveNow('manual'); return; }
  const ae = document.activeElement, inField = ae && (ae.tagName === 'TEXTAREA' || (ae.tagName === 'INPUT' && ['text', 'search', ''].includes(ae.type)));
  if (mod && !inField && $('lb').hidden && k === 'z') {
    e.preventDefault();
    if (e.shiftKey) redo(); else undo();
    return;
  }
  if (!$('lb').hidden) { if (e.key === 'Escape') closeLb(); return; }
  if (!$('exportModal').hidden) { if (e.key === 'Escape') $('exCancel').click(); return; }
  if (!$('premModal').hidden) { if (e.key === 'Escape') $('premModal').hidden = true; return; }
  if (!$('shareOutModal').hidden) { if (e.key === 'Escape') $('shOutCancel').click(); return; }
  if (!$('shareInModal').hidden) { if (e.key === 'Escape') $('shareInModal').hidden = true; return; }
  { const inF2 = /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName), del = e.key === 'Delete' || e.key === 'Backspace';
    if (mod && !e.altKey && !e.shiftKey && (e.code === 'KeyC' || e.code === 'KeyV') && lastArea === 'tl' && !inF2 && !String(getSelection ? getSelection() : '').length) { e.preventDefault(); if (e.code === 'KeyC') tlCopy(); else tlPaste(); return; }
    if (del && !inF2 && lastArea === 'mb') { e.preventDefault(); if (!MB.sel.size) return; if (MBS.tab !== 'project') return toast('프로젝트 폴더의 파일만 지울 수 있습니다', 2000); mbRemove(mbSelPaths(), false, true); return; }
    if (del && !inF2 && lastArea === 'lib') { e.preventDefault(); if (libSel && P.refs[libSel]) delRef(libSel); return; } }
  if (!/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) && !mod && !e.altKey && ['w', 'e', 's', 'delete', 'backspace', 'escape'].includes(k) && !(lastArea === 'tl' && ['delete', 'backspace', 'escape'].includes(k)) && !((selDlg || msSize()) && ['delete', 'backspace', 'escape'].includes(k)) && mapKey(k)) { e.preventDefault(); return; }
  if ((e.key === 'Delete' || e.key === 'Backspace') && msSize() && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) { e.preventDefault(); deleteSelection(); return; }
  if ((e.key === 'Delete' || e.key === 'Backspace') && selDlg && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) {
    const d = (P.dlg || []).find(x => x.key === selDlg); if (d) { e.preventDefault(); deleteDlg(d); return; }
  }
  if (e.key === 'Escape' && msSize() && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) { msClear(); markMS(); }
  if ((e.key === 'Delete' || e.key === 'Backspace') && (selTake || selReel != null) && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) {
    e.preventDefault(); if (selTake) deleteTake(selTake); else removeCut(selReel); return;
  }
  if (e.key === 'Escape' && selDlg && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) { selDlg = null; const keep = $('tl').scrollLeft; renderTimeline(); $('tl').scrollLeft = keep; return; }
  if ((e.key === 'Delete' || e.key === 'Backspace') && selUnit && lastArea === 'tl' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) {
    const u = P.units.find(x => x.id === selUnit); if (u) { e.preventDefault(); deleteUnit(u); return; }
  }
  if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
  if (!e.ctrlKey && !e.metaKey && !e.altKey && (e.key === 'c' || e.key === 'C' || e.key === 'v' || e.key === 'V')) { setTool(e.key.toLowerCase()); return; }
  if (e.key === ' ') { e.preventDefault(); setPlaying(!playing); }
  else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); jumpEdit(e.key === 'ArrowDown' ? 1 : -1); }
  else if (e.key === 'ArrowRight' && document.activeElement.id !== 'scrub') { e.preventDefault(); seekE(et + FR * (e.shiftKey ? 5 : 1)); }
  else if (e.key === 'ArrowLeft' && document.activeElement.id !== 'scrub') { e.preventDefault(); seekE(et - FR * (e.shiftKey ? 5 : 1)); }
  else if (e.key === '.') seekE(et + FR);
  else if (e.key === ',') seekE(et - FR);
});

/* ---------- header: scenes ---------- */
function renderScenes() {
  $('sceneChips').innerHTML = P.scenes.map(s => `<button class="scene-chip" type="button" data-sc="${s.id}" title="${esc(s.title)} (두 번 누르면 타임라인을 이 씬에 맞춤)">${s.id}</button>`).join('');
}
function markScenes() { const sc = C()[cur].scene; document.querySelectorAll('.scene-chip').forEach(b => b.classList.toggle('cur', b.dataset.sc === sc)); }
$('sceneChips').addEventListener('click', e => { const b = e.target.closest('[data-sc]'); if (!b) return; const i = C().findIndex(c => c.scene === b.dataset.sc); setCut(i, { seek: true }); });
$('sceneChips').addEventListener('dblclick', e => { const b = e.target.closest('[data-sc]'); if (!b) return; const idx = C().map((c, k) => c.scene === b.dataset.sc ? k : -1).filter(k => k >= 0); const a = ES[idx[0]], z = ES[idx[idx.length - 1]] + len(idx[idx.length - 1]); pps = Math.max(4, Math.min(240, ($('tl').clientWidth - 110) / (z - a))); renderTimeline(); $('tl').scrollLeft = a * pps; });

/* ---------- tabs ---------- */
document.querySelectorAll('.tab').forEach(t => t.onclick = () => setTab(t.dataset.tab));
const tabBtnOf = t => t;
function setTab(t) { tab = t; saveView(); document.querySelectorAll('.tab').forEach(b => b.classList.toggle('on', b.dataset.tab === tabBtnOf(t))); for (const k of TABS) $('pane-' + k).hidden = k !== t; renderPane(); }
const TABS = ['list', 'cut', 'lib', 'unit', 'set'];
/* 오른쪽 탭 세로 스크롤 유지 — 컷·단위를 바꾸거나 재생 중 넘어가도 보던 위치 그대로 (탭마다 따로 기억) */
const paneWant = {}; let paneHold = 0;
function paneKeep(k, fn) {
  const p = $('pane-' + k); if (!p) return fn();
  if (paneWant[k] == null) paneWant[k] = p.scrollTop;
  paneHold++; try { return fn(); } finally { p.scrollTop = paneWant[k]; requestAnimationFrame(() => requestAnimationFrame(() => { paneHold--; if (Math.abs(p.scrollTop - paneWant[k]) > 1 && p.scrollHeight - p.clientHeight >= paneWant[k]) p.scrollTop = paneWant[k]; })); }
}
for (const k of ['list', 'cut', 'unit']) {
  const p = $('pane-' + k);
  p.addEventListener('scroll', () => { if (!paneHold) paneWant[k] = p.scrollTop; }, { passive: true });
  // 그림이 늦게 불러와져 높이가 늘면 원래 보던 위치로 다시 맞춤
  p.addEventListener('load', () => { if (paneWant[k] != null && Math.abs(p.scrollTop - paneWant[k]) > 1 && p.scrollHeight - p.clientHeight >= paneWant[k]) { paneHold++; p.scrollTop = paneWant[k]; requestAnimationFrame(() => requestAnimationFrame(() => { paneHold--; })); } }, true);
}
function renderPane() { if (tab === 'list') renderListPane(); else if (tab === 'cut') renderCutPane(); else if (tab === 'unit') renderUnitPane(); else if (tab === 'lib') renderLibPane(); else renderSetPane(); }

/* ---------- 컷 목록: 시나리오의 모든 컷을 처음부터 끝까지 (생성 단위가 없어도 보임) ---------- */
// 컷 목록: 생성 단위별로 컷을 접고 폄 (프로젝트마다 이 브라우저에 기억)
const foldKey = () => 'jb-fold:' + (P.title || '') + ':' + C().length;
let listFold = new Set(), listFoldFor = '';
function loadFold() { const k = foldKey(); if (k === listFoldFor) return; listFoldFor = k; try { listFold = new Set(JSON.parse(localStorage.getItem(k) || '[]')); } catch { listFold = new Set(); } }
function saveFold() { try { localStorage.setItem(listFoldFor, JSON.stringify([...listFold])); } catch {} }
const foldIds = () => { const s = new Set(P.units.map(u => u.id)); if (C().some((c, i) => !P.units.some(u => unitCuts(u).includes(i)))) s.add('_none'); return [...s]; };
const listAllFolded = () => { const ids = foldIds(); return ids.length > 0 && ids.every(x => listFold.has(x)); };
function renderListPane() { loadFold(); return paneKeep('list', renderListPane0); }
function renderListPane0() {
  const pane = $('pane-list'), N = C().length, uOf = {}; for (const u of P.units) for (const i of unitCuts(u)) (uOf[i] = uOf[i] || []).push(u);
  for (const k in uOf) uOf[k].sort((x, y) => unitRange(x)[0] - unitRange(y)[0]);
  const covered = C().filter((c, i) => uOf[i]).length; let sc = null, gu, rows = '';
  const uHead = u => { const [a0, b0] = unitRange(u), pr = preset(u), st = u.status || '대기', n = unitCuts(u).length, bad = unitIssues(u).some(x => x[0] === 'bad');
    return `<div class="cl-ug${u.id === selUnit ? ' sel' : ''}" data-gounit="${u.id}" style="--lc:${labelUnit(u)}" title="${u.id} 자세히 — 모델 · 레퍼런스 · 프롬프트 · 생성 영상"><button class="cl-fold" type="button" data-fold="${u.id}" aria-expanded="${!listFold.has(u.id)}" title="${u.id} 컷 접기·펴기"><svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 6l4 4 4-4"/></svg></button><b>${u.id}</b><span class="cl-um">${esc(pr ? pr.name : '모델 없음')}</span><span class="cl-un${bad ? ' bad' : ''}">${n}컷${bad ? ' · 모델 길이 제한 확인' : ''}</span><span class="cl-go">자세히 ›</span></div>`; };
  C().forEach((c, i) => {
    if (c.scene !== sc) { sc = c.scene; gu = undefined; const s = P.scenes.find(x => x.id === sc) || {}, n = C().filter(x => x.scene === sc).length; rows += `<div class="cl-sc" data-scn="${esc(sc || '')}" title="끌어서 씬 순서 바꾸기"><span class="grip" aria-hidden="true">⋮⋮</span><b>${esc(sc || '씬 없음')}</b> ${esc(s.title || '')} <span class="note">${n}컷</span></div>`; }
    const us = uOf[i] || [], g = us[0] || null;
    if (g !== gu) { gu = g; rows += g ? uHead(g) : !P.units.length ? '' : `<div class="cl-ug none"><button class="cl-fold" type="button" data-fold="_none" aria-expanded="${!listFold.has('_none')}" title="접기·펴기"><svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 6l4 4 4-4"/></svg></button>생성 단위에 안 묶인 컷</div>`; }
    const meta = [c.shot, c.loc, (c.cast || []).length ? castOf(c).join(', ') : ''].filter(Boolean).map(esc).join(' · ');
    rows += `<div data-ci="${i}" class="cl-r${g ? ' inu' : ''}${i === cur ? ' sel' : ''}"${P.units.length && listFold.has(g ? g.id : '_none') ? ' hidden' : ''} style="--lc:${labelCut(c)}" title="누르면 이 컷으로 이동 · 두 번 누르면 컷 정보 · 위아래로 끌어 순서 바꾸기"><div class="cl-top"><span class="grip" aria-hidden="true">⋮⋮</span><b class="mono">${esc(c.id.replace(/^S\d+_/, ''))}</b><span class="cl-m">${meta}</span><span class="mono cl-l">${fs2(len(i))}s</span>${us.slice(1).map(u => `<span class="chip" data-gounit="${u.id}" title="이 컷은 ${u.id}에도 걸쳐 있습니다">+${u.id}</span>`).join('')}</div><div class="cl-x">${esc(c.desc || '—')}</div></div>`;
  });
  pane.innerHTML = `<section class="panel clist"><h3>전체 컷 ${N}개 <span class="cnt">· 생성 단위 ${P.units.length}개</span><span class="spacer"></span><button class="btn sm" type="button" data-addcut title="씬 · 컷 번호를 적어 빈 컷을 넣습니다 (기본: 지금 컷 바로 뒤 · 없는 씬 번호면 새 씬)">＋ 컷 추가</button>${P.units.length ? `<button class="btn sm" type="button" data-foldall title="생성 단위 안의 컷을 한 번에 접거나 폅니다">${listAllFolded() ? '모두 펴기' : '모두 접기'}</button>` : ''}</h3>
    ${psub(P.units.length ? `씬과 컷 순서대로 봅니다 (생성 단위에 묶인 컷 ${covered}/${N} · 편집 길이 ${fmt(EDUR)}). 컷이나 씬 줄을 위아래로 끌어 순서를 바꾸고, 컷을 두 번 누르면 컷 정보, 단위 줄을 누르면 생성 단위로 갑니다.` : `씬과 컷 순서대로 봅니다 (편집 길이 ${fmt(EDUR)}). ‘＋ 컷 추가’에서 씬 · 컷 번호를 적어 늘리고, 컷이나 씬 줄을 위아래로 끌어 순서를 바꿉니다${numOn() ? ' — 번호는 자동으로 다시 매겨집니다' : ''}. 컷을 두 번 누르면 장면 설명 · 대사를 적습니다.`)}${rows}</section>`;
}
function markList() { if (tab !== 'list') return; document.querySelectorAll('#pane-list .cl-ug[data-gounit]').forEach(r => r.classList.toggle('sel', r.dataset.gounit === selUnit)); document.querySelectorAll('#pane-list .cl-r[data-ci]').forEach(r => r.classList.toggle('sel', +r.dataset.ci === cur)); const r = document.querySelector('#pane-list .cl-r.sel'); if (r && playing) r.scrollIntoView({ block: 'nearest' }); }
$('pane-list').addEventListener('click', e => { const fb = e.target.closest('[data-fold]'); if (fb) { e.stopPropagation(); const id = fb.dataset.fold; listFold.has(id) ? listFold.delete(id) : listFold.add(id); saveFold(); renderListPane(); return; } { const ab = e.target.closest('[data-addcut]'); if (ab) { addCutAsk(ab); return; } } if (LDX) { LDX = false; return; } if (e.target.closest('[data-foldall]')) { const all = listAllFolded(); listFold = all ? new Set() : new Set(foldIds()); saveFold(); renderListPane(); return; } const nb = e.target.closest('[data-lnew]'); if (nb) { setTab('unit'); const b = $(nb.dataset.lnew); if (b) b.click(); return; } const g = e.target.closest('[data-gounit]'); if (g) { selUnit = g.dataset.gounit; const u = P.units.find(x => x.id === selUnit); setTab('unit'); renderTimeline(); if (u) seekE(unitRange(u)[0]); return; } const r = e.target.closest('.cl-r[data-ci]'); if (r) setCut(+r.dataset.ci, { seek: true }); });
$('pane-list').addEventListener('dblclick', e => { const r = e.target.closest('.cl-r[data-ci]'); if (r) { setCut(+r.dataset.ci, { seek: true }); setTab('cut'); } });
// 컷 목록 끌어서 순서 바꾸기 — 컷 줄: 놓은 자리의 씬으로 들어감 · 씬 줄: 씬 통째로 · 끌면서 휠·가장자리로 스크롤
let LD = null, LDX = false;
function ldScroller() { let el = $('pane-list'); while (el && el !== document.body) { const st = getComputedStyle(el); if (/(auto|scroll)/.test(st.overflowY) && el.scrollHeight > el.clientHeight + 2) return el; el = el.parentElement; } return $('pane-list'); }
function ldTarget(y) {
  const pane = $('pane-list'), rows = [...pane.querySelectorAll('.cl-r[data-ci]')].filter(r => !r.hidden && r.offsetParent);
  if (LD.sc != null) { // 씬: 씬 경계에만
    const heads = [...pane.querySelectorAll('.cl-sc[data-scn]')];
    for (const h of heads) { const ix = sceneIdx(h.dataset.scn || undefined), rs = rows.filter(r => ix.includes(+r.dataset.ci)); if (!ix.length) continue;
      const top = h.getBoundingClientRect().top, bot = (rs[rs.length - 1] || h).getBoundingClientRect().bottom; if (y < (top + bot) / 2) return { k: ix[0], y: top - 2 }; }
    const lr = rows[rows.length - 1]; return { k: C().length, y: lr ? lr.getBoundingClientRect().bottom + 1 : 0 };
  }
  const hd = [...pane.querySelectorAll('.cl-sc[data-scn]')].find(h => { const b = h.getBoundingClientRect(); return y >= b.top && y < b.bottom; });
  if (hd) { const hs = hd.dataset.scn || undefined, ix = sceneIdx(hs); if (ix.length) { const r0 = rows.find(r => +r.dataset.ci === ix[0]); return { k: ix[0], scene: hs, y: (r0 || hd).getBoundingClientRect().top - 2 }; } }
  let best = null, bd = Infinity;
  for (const r of rows) { const b = r.getBoundingClientRect(), ci = +r.dataset.ci;
    if (y >= b.top && y < b.bottom) { const up = y < (b.top + b.bottom) / 2; return { k: up ? ci : ci + 1, scene: C()[ci].scene, y: up ? b.top - 2 : b.bottom + 1 }; }
    const d = Math.min(Math.abs(y - b.top), Math.abs(y - b.bottom)); if (d < bd) { bd = d; const up = y < b.top; best = { k: up ? ci : ci + 1, scene: C()[ci].scene, y: up ? b.top - 2 : b.bottom + 1 }; } }
  return best;
}
function ldShow() {
  if (!LD || !LD.on) return; const t = ldTarget(LD.ly); LD.t = t; let ln = $('clIns'); if (!ln) { document.body.insertAdjacentHTML('beforeend', '<div id="clIns"></div>'); ln = $('clIns'); }
  const pr = $('pane-list').getBoundingClientRect(); if (!t) { ln.style.display = 'none'; return; }
  const same = LD.sc != null ? false : (t.k === LD.i || t.k === LD.i + 1) && t.scene === C()[LD.i].scene;
  Object.assign(ln.style, { display: same ? 'none' : '', top: t.y + 'px', left: pr.left + 14 + 'px', width: pr.width - 28 + 'px' });
  ln.dataset.t = LD.sc != null ? '' : t.scene && t.scene !== C()[LD.i].scene ? `${t.scene}로` : '';
}
function ldEnd(apply) {
  const d = LD; LD = null; cancelAnimationFrame(d && d.raf || 0); const ln = $('clIns'); if (ln) ln.remove(); document.body.classList.remove('cl-dragging');
  $('pane-list').querySelectorAll('.cl-drag').forEach(x => x.classList.remove('cl-drag'));
  if (!d || !d.on || !apply || !d.t) return; LDX = true; setTimeout(() => { LDX = false; }, 0);
  if (d.sc != null) listMoveScene(d.sc || undefined, d.t.k); else listMoveCut(d.i, d.t.k, d.t.scene);
}
$('pane-list').addEventListener('pointerdown', e => {
  if (e.button !== 0) return; const row = e.target.closest('.cl-r[data-ci], .cl-sc[data-scn]'); if (!row || e.target.closest('button,[data-gounit],input,textarea')) return;
  LD = { row, x: e.clientX, y: e.clientY, ly: e.clientY, on: false, sc: row.matches('.cl-sc') ? row.dataset.scn : null, i: row.dataset.ci != null ? +row.dataset.ci : null };
});
window.addEventListener('pointermove', e => {
  if (!LD) return; LD.ly = e.clientY;
  if (!LD.on) { if (Math.hypot(e.clientX - LD.x, e.clientY - LD.y) < 6) return; if (isLocked('previs')) { LD = null; lockGuard('previs'); return; }
    LD.on = true; document.body.classList.add('cl-dragging'); if (LD.sc != null) $('pane-list').querySelectorAll('.cl-sc[data-scn], .cl-r[data-ci]').forEach(r => { if (r === LD.row || (r.dataset.ci != null && C()[+r.dataset.ci].scene === (LD.sc || undefined))) r.classList.add('cl-drag'); }); else LD.row.classList.add('cl-drag');
    const sc = ldScroller(); const tick = () => { if (!LD) return; const b = sc.getBoundingClientRect(), y = LD.ly; let v = 0; if (y < b.top + 48) v = -Math.ceil((b.top + 48 - y) / 4); else if (y > b.bottom - 48) v = Math.ceil((y - b.bottom + 48) / 4); if (v) { sc.scrollTop += v; ldShow(); } LD.raf = requestAnimationFrame(tick); }; LD.raf = requestAnimationFrame(tick); }
  e.preventDefault(); ldShow();
});
window.addEventListener('pointerup', () => { if (LD) ldEnd(true); });
window.addEventListener('pointercancel', () => { if (LD) ldEnd(false); });
window.addEventListener('keydown', e => { if (e.key === 'Escape' && LD && LD.on) { ldEnd(false); e.stopPropagation(); } }, true);
$('pane-list').addEventListener('scroll', () => ldShow(), true);
let listRT = null; const listLater = () => { if (tab !== 'list') return; clearTimeout(listRT); listRT = setTimeout(() => { if (tab === 'list') renderListPane(); }, 150); };

/* 패널 공통: 제목 아래 한 줄 설명(sub) · 긴 설명은 접어 둠(hint) */
const psub = t => `<p class="psub">${t}</p>`;
const phint = (t, lab = '자세히') => `<details class="hint"><summary>${lab}</summary><div>${t}</div></details>`;

/* ---------- cut pane ---------- */
function refTile(k, extra = '') { const r = P.refs[k]; if (!r) return ''; return `<button class="ref" type="button" data-ref="${k}">${extra}<img src="${urlOf(r.file)}" alt="" loading="lazy"><span>${esc(r.name)}</span></button>`; }
function refGroups(list, numbered) { let n = 0; return GROUPS.map(g => { const ks = list.filter(k => P.refs[k] && P.refs[k].group === g); return ks.length ? `<div class="refgroup"><h4>${g} ${ks.length}</h4><div class="refs">${ks.map(k => refTile(k, numbered ? `<i class="num">${esc(refTag('img', list.indexOf(k) + 1))}</i>` : '')).join('')}</div></div>` : ''; }).join(''); }
function renderCutPane() { return paneKeep('cut', renderCutPane0); }
function renderCutPane0() {
  const i = cur, c = C()[i], sc = P.scenes.find(s => s.id === c.scene) || {};
  const L = len(i), S = srcLen(i);
  const durTxt = C()[i].still ? `이미지 · 편집 ${fs2(L)}초` : S == null || !srcUrl(i) ? `프리비즈 없음 → 편집 ${fs2(L)}초` : Math.abs(L - S) < FR / 2 ? `프리비즈 ${fs2(S)}초` : `프리비즈 ${fs2(S)}초 → 편집 ${fs2(L)}초` + (fit(i) === 'speed' ? ` (×${(S / L).toFixed(2)})` : L > S ? ' (끝 정지)' : ' (뒤 자름)');
  const units = P.units.filter(u => unitCuts(u).includes(i));
  const plans = Object.entries(P.refs).filter(([k, r]) => r.group === '배경');
  const pane = $('pane-cut');
  pane.innerHTML = `
${scenLocked() ? `  <section class="panel">
    <div class="insp-head"><span class="id">${esc(c.id)}</span><span class="chip">${esc(sc.id)} ${esc(sc.title || '')}</span><span class="chip">${esc(c.shot || '—')}</span><span class="chip">${esc(c.loc || '—')}</span><span class="chip mono">${durTxt}</span><span class="spacer"></span><button class="btn sm lockbtn" type="button" id="cScenLock" title="장면 설명·대사·등장·의상을 고치려면 누르세요">${LOCK_ON} 잠김 · 눌러서 고치기</button></div>
    <p class="desc">${esc(c.desc)}</p>
    ${(() => { const ds = dlgSorted().filter(d => { const a = dlgRange(d)[0]; return a >= ES[i] - 1e-3 && (a < ES[i] + L - 1e-3 || (i === C().length - 1 && a <= ES[i] + L)); }) /* 대사는 시작하는 컷에만 보임 (여러 컷에 걸쳐도 한 번만) */, miss = dlgMissing(i);
      const one = d => { const [a, b] = dlgRange(d); return `<div class="dl-row${d.key === selDlg ? ' sel' : ''}"><span class="who" data-who="${esc(d.who)}" style="color:${whoColor(d.who)}">${esc(d.who)}</span>${isInner(d.text) ? `<span class="tagi">속마음</span><span class="inner">${esc(innerText(d.text))}</span>` : esc(d.text)}<span class="dl-t mono" title="편집 타임라인 기준 대사 위치">${fs2(a)}–${fs2(b)}초 · ${fs2(b - a)}초</span><button class="btn sm ghostbtn" type="button" data-dsel="${d.key}" title="타임라인에서 이 대사 고르기">고르기</button><button class="btn sm danger ghostbtn" type="button" data-ddel="${d.key}" title="이 대사 지우기 (Ctrl+Z로 되돌리기)">지우기</button>${dlgTrHtmlD(d)}</div>`; };
      return (ds.length ? `<div class="dlg">${ds.map(one).join('')}</div>` : '')
        + (miss.length ? `<div class="dlg miss"><div class="note">타임라인에서 지운 대사 (시트 원문)</div>${miss.map(([w, t], k) => `<div class="dl-row"><span class="who" data-who="${esc(w)}" style="color:${whoColor(w)}">${esc(w)}</span><span class="inner">${esc(t)}</span><button class="btn sm ghostbtn" type="button" data-dres="${k}">다시 넣기</button>${dlgTrHtml(t)}</div>`).join('')}</div>` : ''); })()}
    <dl class="kv">
      <dt>등장</dt><dd>${c.cast.length ? castOf(c).map(n => `<span class="chip" data-who="${esc(n)}" title="우클릭: ${esc(n)} 색 바꾸기" style="color:${whoColor(n)};border-color:${whoColor(n)}"><i class="dot" style="background:${whoColor(n)}"></i>${esc(n)}</span>`).join(' ') : '—'}</dd>
      ${subsOf(c.desc).length ? `<dt>편집 자막</dt><dd>${subsOf(c.desc).map(t => `<span class="chip sub" title="영상 편집 때 넣을 이름 자막 — AI 생성에서는 무시">${esc(t)}</span>`).join(' ')}</dd>` : ''}
      ${c.costume ? `<dt>의상 (시트)</dt><dd>${c.costume.split('\n').map(l => { const n = charNames0().find(x => l.includes(x)); return `<span class="chip"${n ? ` data-who="${esc(n)}"` : ''} style="color:${whoColor(n)};border-color:${whoColor(n)}">${esc(l)}</span>`; }).join(' ')}</dd>` : sc.costume ? `<dt>씬 의상 메모</dt><dd style="white-space:pre-line">${esc(sc.costume)}</dd>` : ''}
      ${c.snd ? `<dt>노래·효과음</dt><dd>${esc(c.snd)}</dd>` : ''}
      <dt>생성 단위</dt><dd>${units.length ? units.map(u => `<button class="btn sm" type="button" data-gounit="${u.id}">${u.id}</button>`).join(' ') : '<span class="note">아직 없음 — ‘생성 단위’ 탭에서 만들 수 있습니다</span>'}</dd>
    </dl>
  </section>
` : `  <section class="panel scen-edit">
    <div class="insp-head"><span class="id">${esc(c.id)}</span><span class="chip">${esc(sc.id)} ${esc(sc.title || '')}</span><span class="chip mono">${durTxt}</span><span class="spacer"></span><button class="btn sm" type="button" id="cAddCut" title="씬 · 컷 번호를 적어 빈 컷을 넣습니다 (기본: 이 컷 바로 뒤 · 없는 씬 번호면 새 씬)">＋ 컷 추가</button><button class="btn sm primary" type="button" data-csave title="지금 내용을 저장합니다 (Ctrl+S) — 고친 내용은 바로바로 저장도 됩니다">저장</button><button class="btn sm lockbtn on" type="button" id="cScenLock" title="지금은 풀려 있습니다 — 누르면 저장하고 잠급니다">${LOCK_OFF} 풀림 · 눌러서 잠그기</button></div>
    <div class="form">
      <label class="f half">씬<select class="sel" id="cScene">${[...new Set([...(P.scenes || []).map(x => x.id), ...C().map(x => x.scene)])].filter(x => sceneIdx(x).length).map(x => `<option value="${esc(x)}"${x === c.scene ? ' selected' : ''}>${esc(x)}${(P.scenes || []).find(y => y.id === x)?.title ? ' — ' + esc(P.scenes.find(y => y.id === x).title) : ''}</option>`).join('')}<option value="__new">＋ 새 씬으로 (지금 씬 바로 뒤)</option></select></label>
      <label class="f half">씬 제목<input id="cSceneTitle" value="${esc(sc.title || '')}" placeholder="예: 교실, 오후"></label>
      <label class="f half">카메라 (샷)<input data-cf="shot" value="${esc(c.shot || '')}"></label>
      <div class="f half"><span>장소 <span class="note">— ▾ 목록에서 고르기 · 직접 적기</span></span><div class="locrow"><input data-cf="loc" list="locList" value="${esc(c.loc || '')}" aria-label="장소"><button type="button" class="btn sm" id="cLocPick" title="저장해 둔 장소 · 다른 컷에 쓴 장소에서 고르기">▾</button></div><datalist id="locList">${locCat().map(v => `<option value="${esc(v)}">`).join('')}</datalist></div>
      <label class="f full">장면 설명 <span class="note">— &lt;꺾쇠&gt; 안 글은 편집 자막으로 따로 빠짐</span><textarea data-cf="desc">${esc(c.desc || '')}</textarea></label>
      <div class="f half"><span>등장 <span class="note">— ＋ 고르기 · 우클릭 빼기</span></span>${tagEditor(c, 'cast')}</div>
      <label class="f half">노래·효과음<input data-cf="snd" value="${esc(c.snd || '')}"></label>
      <div class="f full"><span>의상 <span class="note">— ＋ 고르기 · 우클릭 빼기 (목록은 레퍼런스 탭)</span></span>${tagEditor(c, 'costume')}</div>
    </div>
    <h3 style="margin-top:10px">대사 <span class="note">(이 컷에서 시작하는 대사)</span><span class="spacer"></span><button class="btn sm" type="button" id="cDlgAdd"${isLocked('dlg') ? ' disabled title="대사 줄이 잠겨 있습니다"' : ''}>＋ 대사 추가</button></h3>
    <div class="dedit">${dlgSorted().filter(d => { const a = dlgRange(d)[0]; return a >= ES[i] - 1e-3 && (a < ES[i] + L - 1e-3 || (i === C().length - 1 && a <= ES[i] + L)); }).map(d => `<div class="drow" data-dek="${d.key}">
      <div class="whorow"><input class="dwho" data-df="who" list="whoList" value="${esc(d.who)}" placeholder="누가" style="color:${whoColor(d.who)}"><button type="button" class="btn sm" data-dwho="${d.key}" title="등장인물에서 고르기">▾</button></div>
      <textarea class="dtext" data-df="text" rows="${Math.max(1, String(d.text || '').split('\n').length)}" placeholder="대사 — Shift+Enter · Ctrl+Enter로 줄바꿈 (다른 언어나 번역도 아랫줄에 자유롭게)">${esc(d.text)}</textarea>
      <button class="btn sm danger ghostbtn" type="button" data-ddel="${d.key}" title="이 대사 지우기">지우기</button></div>`).join('') || '<p class="note">이 컷에서 시작하는 대사가 없습니다.</p>'}</div><datalist id="whoList">${charNames().map(n => `<option value="${esc(n)}">`).join('')}</datalist>
  </section>
`}  <section class="panel">
    <h3>배치도 <span class="spacer"></span>${planLocked() ? '' : '<button class="btn sm primary" type="button" data-csave title="지금 내용을 저장합니다 (Ctrl+S)">저장</button>'}<button class="btn sm lockbtn${planLocked() ? '' : ' on'}" type="button" id="cPlanLock" title="${planLocked() ? '인물·카메라 위치를 고치려면 누르세요' : '저장하고 잠가서 실수로 고치지 않게 합니다'}">${planLocked() ? LOCK_ON + ' 잠김 · 눌러서 고치기' : LOCK_OFF + ' 풀림 · 눌러서 잠그기'}</button><select class="sel" id="cPlan"${planLocked() ? ' disabled' : ''}><option value="">배치도 없음</option>${plans.map(([k, r]) => `<option value="${k}"${c.plan === k ? ' selected' : ''}>${esc(r.name)}</option>`).join('')}</select></h3>
    ${psub('평면도 위에 인물과 카메라의 위치·방향을 표시합니다. 시간마다 저장하면 움직임이 됩니다.')}<div id="mapBox"></div>
  </section>
  ${units.length ? units.map(u => `<section class="panel genbox"><div data-gu="${u.id}">${genBox('u', u)}</div>${notesBox('u', u)}</section>`).join('') : `<section class="panel genbox"><div id="cGen">${genBox('c', c)}</div>${notesBox('c', c)}</section>`}
  <section class="panel">
    <h3>레퍼런스 <span class="spacer"></span><button class="btn sm" type="button" id="cCopyRefs" title="이 컷 레퍼런스 이름 목록을 복사">목록 복사</button><button class="btn sm" type="button" id="cPickRefs">레퍼런스 고르기</button></h3>
    ${psub('이 컷에 쓰는 인물·배경·소품 이미지입니다.')}${(c.refs || []).length ? refGroups(c.refs.filter(k => P.refs[k])) : '<div class="pempty">아직 없습니다 — ‘레퍼런스 고르기’로 이 컷에 쓸 이미지를 고르세요</div>'}
  </section>`;
  // events
  $('cScenLock').onclick = () => { const was = scenLocked(); P.lockScen = !was; mksCache = null; touch(true); renderCutPane(); const keep = $('tl').scrollLeft; renderTimeline(); $('tl').scrollLeft = keep; if (!was) saveNow(); toast(was ? '잠금을 풀었습니다 — 고친 다음 ‘저장’ · ‘잠그기’를 누르세요 (적는 대로 바로 저장도 됩니다)' : '저장하고 잠갔습니다'); };
  if ($('cAddCut')) $('cAddCut').onclick = e => addCutAsk(e.currentTarget);
  pane.querySelectorAll('[data-csave]').forEach(b => b.onclick = () => { document.activeElement && document.activeElement.blur && document.activeElement.blur(); saveNow('manual'); });
  if ($('cScene')) $('cScene').onchange = e => setCutScene(cur, e.target.value);
  if ($('cSceneTitle')) $('cSceneTitle').oninput = e => { let s0 = (P.scenes = P.scenes || []).find(x => x.id === c.scene); if (!s0) P.scenes.push(s0 = { id: c.scene, title: '', costume: '' }); hOnce0(); s0.title = e.target.value; touch(); renderScenes(); };
  if ($('cSceneTitle')) $('cSceneTitle').onchange = () => { const keep = $('tl').scrollLeft; renderTimeline(); $('tl').scrollLeft = keep; };
  $('cPlanLock').onclick = () => { const was = planLocked(); P.lockPlan = !was; if (!was) { mapPend = null; } touch(true); renderCutPane(); toast(was ? '배치도 편집 잠금을 풀었습니다' : '저장하고 잠갔습니다'); };
  let editH = false, hOnce0 = () => {};
  pane.querySelectorAll('[data-tgadd]').forEach(b => b.onclick = () => tagMenu(c, b.dataset.tgadd, b));
  pane.querySelectorAll('.tagedit .tchip').forEach(ch => ch.addEventListener('contextmenu', e => { e.preventDefault(); e.stopPropagation(); const k = ch.dataset.tgk, v = ch.dataset.tgv; openMenu(e.clientX, e.clientY, v, [{ label: `이 컷에서 빼기`, fn: () => tagToggle(c, k, v, false) }, ...(k === 'cast' || costumeWho(v) ? [{ label: '색 바꾸기…', fn: () => charColorMenu(e.clientX, e.clientY, k === 'cast' ? v : costumeWho(v)) }] : [])]); }));
  const hOnce = () => { if (!editH) { histBefore('시나리오 고치기'); editH = true; } }; hOnce0 = hOnce;
  pane.querySelectorAll('.drow [data-df]').forEach(el => { if (isLocked('dlg')) { el.readOnly = true; el.title = '대사 줄이 잠겨 있습니다'; } });
  if ($('cLocPick')) $('cLocPick').onclick = e => locMenu(c, e.currentTarget);
  pane.querySelectorAll('[data-cf]').forEach(el => el.oninput = () => { hOnce(); const f = el.dataset.cf; if (f === 'cast') c.cast = el.value.split(/[,，]/).map(x => x.trim()).filter(Boolean); else c[f] = el.value; mksCache = null; touch(); });
  pane.querySelectorAll('.drow [data-df]').forEach(el => el.oninput = () => {
    const d = (P.dlg || []).find(x => x.key === el.closest('.drow').dataset.dek); if (!d) return; const f = el.dataset.df; hOnce();
    if (f === 'text') { d.en = ''; d.back = ''; el.rows = Math.max(1, el.value.split('\n').length); } // 대사는 한 칸 — 따로 둔 번역은 비움 (필요하면 아랫줄에 직접)
    d[f] = el.value; if (f === 'who') el.style.color = whoColor(d.who); touch();
  });
  pane.querySelectorAll('.drow textarea[data-df]').forEach(el => el.addEventListener('keydown', e => { if (e.key !== 'Enter' || e.isComposing) return; e.preventDefault(); if (e.shiftKey || e.ctrlKey || e.metaKey) { const s = el.selectionStart, t = el.selectionEnd; el.setRangeText('\n', s, t, 'end'); el.dispatchEvent(new Event('input', { bubbles: true })); } else el.blur(); }));
  pane.querySelectorAll('[data-dwho]').forEach(b => b.onclick = () => { const d = (P.dlg || []).find(x => x.key === b.dataset.dwho); if (!d) return; const r = b.getBoundingClientRect(), names = charNames();
    const set = v => { if (lockGuard('dlg')) return; histBefore(`대사 누가: ${v || '비움'}`); d.who = v; touch(); renderCutPane(); const keep = $('tl').scrollLeft; renderTimeline(); $('tl').scrollLeft = keep; };
    openMenu(r.left, r.bottom + 4, '누가 — 등장인물', [...(names.length ? names.map(n => ({ label: (n === d.who ? '✓ ' : '') + n, fn: () => set(n) })) : [{ label: '아직 등장인물이 없습니다 — 칸에 직접 적으세요', dis: 1 }]), ...(d.who ? [{ sep: 1 }, { label: '비우기', fn: () => set('') }] : [])]); });
  pane.querySelectorAll('.drow [data-df]').forEach(el => el.onchange = () => { const keep = $('tl').scrollLeft; renderTimeline(); $('tl').scrollLeft = keep; });
  if ($('cDlgAdd')) $('cDlgAdd').onclick = () => { if (lockGuard('dlg')) return; histBefore('대사 추가'); const d = { key: 'd' + ukey(), who: '', text: '', en: '', back: '', t0: +ES[i].toFixed(4), t1: +Math.min(EDUR, ES[i] + 2).toFixed(4) }; (P.dlg = P.dlg || []).push(d); touch(); renderCutPane(); const keep = $('tl').scrollLeft; renderTimeline(); $('tl').scrollLeft = keep; const el = pane.querySelector(`.drow[data-dek="${d.key}"] [data-df="who"]`); if (el) el.focus(); };
  pane.querySelectorAll('[data-gounit]').forEach(b => b.onclick = () => { selUnit = b.dataset.gounit; setTab('unit'); renderTimeline(); });
  pane.querySelectorAll('[data-dsel]').forEach(b => b.onclick = () => { selDlg = b.dataset.dsel; selUnit = null; mapSel = null; syncToolSel(); const d = P.dlg.find(x => x.key === selDlg); if (d) { const [a0] = dlgRange(d); seekE(a0, true); scrollTo(a0); } const keep = $('tl').scrollLeft; renderTimeline(); $('tl').scrollLeft = keep; renderCutPane(); });
  pane.querySelectorAll('[data-ddel]').forEach(b => b.onclick = () => { const d = P.dlg.find(x => x.key === b.dataset.ddel); if (d) deleteDlg(d); });
  pane.querySelectorAll('[data-dres]').forEach(b => b.onclick = () => { const m = dlgMissing(i)[+b.dataset.dres]; if (m) restoreDlg(i, m[0], m[1]); });
  pane.querySelectorAll('[data-ref]').forEach(b => b.onclick = () => openImg(b.dataset.ref));
  $('cCopyRefs').onclick = () => copy(c.id + ' 레퍼런스\n' + (c.refs || []).filter(k => P.refs[k]).map(k => '- ' + P.refs[k].name + ' (' + P.refs[k].file + ')').join('\n'));
  $('cPickRefs').onclick = () => refsGuard() || openPicker(c.refs || [], list => { c.refs = list; touch(); renderCutPane(); renderTimeline(); });
  $('cPlan').onchange = e => { histBefore(`${c.id} 배치도 바꾸기`); c.plan = e.target.value; touch(); renderMap(); };
  { const rr = () => { const box = $('cGen'); if (!box) return; box.innerHTML = genBox('c', c); bindGenBox(box, 'c', c, rr); }; bindGenBox($('cGen'), 'c', c, rr); }
  pane.querySelectorAll('textarea[data-notes]').forEach(ta => { const o = ta.dataset.notes === 'c' ? c : P.units.find(x => x.id === ta.dataset.nk); if (o) ta.oninput = () => { o.notes = ta.value; touch(); }; });
  pane.querySelectorAll('[data-gu]').forEach(box => { const u = P.units.find(x => x.id === box.dataset.gu); if (!u) return; const rr = () => { box.innerHTML = genBox('u', u); bindGenBox(box, 'u', u, rr); }; bindGenBox(box, 'u', u, rr); });
  renderMap();
}
// 화면 상태 기억 (확대·스크롤·컷·시간·탭) — 앱을 껐다 켜도 그대로
let viewT = null;
function saveView() { if (!P || !C) return; clearTimeout(viewT); viewT = setTimeout(() => { const tl = $('tl'); const v = { pps: +pps.toFixed(3), sl: Math.round(tl.scrollLeft), st: Math.round(tl.scrollTop), cur, et: +et.toFixed(3), tab }; if (JSON.stringify(v) === JSON.stringify(P.view)) return; P.view = v; touch(); }, 800); }
function relayout() { const keep = $('tl').scrollLeft; renderTimeline(); $('tl').scrollLeft = keep; seekE(Math.min(et, EDUR), true); }

/* map */
/* ---------- 배치도: 위치·정면 방향·동선·키프레임 (재생 시간에 맞춰 움직임) ---------- */
// 표시 하나 = { x, y, a, path?, ea?, keys? }
//  x,y: 평면도 위 위치(0~1) · a: 정면 방향(도, 0=오른쪽, 90=아래)
//  path/ea: 동선(경유점들, 도착 방향) — 컷 길이에 걸쳐 일정한 속도로 이동
//  keys: [{ t, x, y, a }] 마야식 키프레임 — t는 컷 안의 위치(0~1). 키가 있으면 동선 대신 키 사이를 보간
//        (x, y, a는 첫 키와 같게 맞춰 둠: 키를 모르는 이전 버전 앱에서도 첫 자세로 보임)
let mdrag = null, mapSel = null, mapRedraw = null;
const mkAllowed = (k, c) => k === 'cam' || castOf(c).some(n => nk(n) === k);
const cssCol = v => { const m = /var\((--[\w-]+)\)/.exec(v); return m ? (getComputedStyle(document.documentElement).getPropertyValue(m[1]).trim() || '#999') : v; };
const lerpA = (a, b, u) => a + ((((b - a) % 360) + 540) % 360 - 180) * u;
const normA = a => ((a % 360) + 540) % 360 - 180;
const hasKeys = p => !!(p && p.keys && p.keys.length);
// 컷 길이를 바꿀 때 배치도 키 다시 맞추기
//  planFit 'extend'(기본): 움직이는 속도를 유지 — 늘리면 마지막 이동 방향으로 계속 움직이고, 줄이면 그 시점에서 끊김
//  planFit 'scale': 동선은 그대로 두고 시간만 길이에 비례 (키 t가 컷 안의 비율이라 아무것도 안 함)
function planRetime(c, L0, L1) {
  if (!(L0 > 0) || !(L1 > 0) || Math.abs(L0 - L1) < 1e-4 || (c.planFit || 'extend') !== 'extend') return;
  const r = L0 / L1, cl = v => Math.max(0, Math.min(1, v));
  for (const k of Object.keys(c.marks || {})) {
    const p = c.marks[k]; if (!p) continue;
    if (!hasKeys(p) && p.path) pathToKeys(c.marks, k, .6);
    if (!hasKeys(p)) continue;
    const ks = p.keys.map(q => ({ ...q })), z = ks[ks.length - 1];
    if (L1 > L0) { // 늘림: 기존 키는 같은 초에 두고, 끝까지 움직이던 표시는 같은 속도·방향으로 이어감
      const moving = ks.length > 1 && z.t > 1 - 1e-3, y = moving ? ks[ks.length - 2] : null;
      const out = ks.map(q => ({ ...q, t: +(q.t * r).toFixed(4) }));
      if (moving && z.t > y.t) {
        const dt = (z.t - y.t) * L0, ext = L1 - L0, vx = (z.x - y.x) / dt, vy = (z.y - y.y) / dt;
        if (Math.hypot(z.x - y.x, z.y - y.y) > 1e-4) out.push({ t: 1, x: +cl(z.x + vx * ext).toFixed(4), y: +cl(z.y + vy * ext).toFixed(4), a: z.a });
      }
      p.keys = out;
    } else { // 줄임: 같은 초에 있던 자세를 그대로 두고, 새 끝 이후의 키는 그 시점 자세로 끊음
      const end = poseAt({ [k]: { ...p, keys: ks } }, k, Math.min(1, L1 / L0), .6);
      const out = ks.filter(q => q.t * L0 <= L1 + 1e-4).map(q => ({ ...q, t: +Math.min(1, q.t * r).toFixed(4) }));
      if (!out.length || out[out.length - 1].t < 1 - 1e-3) out.push({ t: 1, x: +end.x.toFixed(4), y: +end.y.toFixed(4), a: +normA(end.a).toFixed(1) });
      p.keys = out;
    }
    syncBase(p);
  }
}
function setLen(i, nv) { const c = C()[i], L0 = len(i); c.len = nv; planRetime(c, L0, len(i)); }
function defaultFacing(m, k) { const p = m[k], cam = m.cam; if (k !== 'cam' && cam && p) return Math.atan2(cam.y - p.y, cam.x - p.x) * 180 / Math.PI; return -90; }
function facingOf(m, k) { const p = m[k]; return p.a != null ? p.a : defaultFacing(m, k); }
function pathPts(p) { return [[p.x, p.y], ...(p.path || [])]; }
function poseAt(m, k, u, asp) {
  const p = m[k]; u = Math.max(0, Math.min(1, u));
  if (hasKeys(p)) {
    const ks = p.keys; if (u <= ks[0].t) return { x: ks[0].x, y: ks[0].y, a: ks[0].a };
    const z = ks[ks.length - 1]; if (u >= z.t) return { x: z.x, y: z.y, a: z.a };
    let i = 0; while (i < ks.length - 2 && u > ks[i + 1].t) i++;
    const A = ks[i], B = ks[i + 1], f = B.t > A.t ? (u - A.t) / (B.t - A.t) : 1;
    return { x: A.x + (B.x - A.x) * f, y: A.y + (B.y - A.y) * f, a: lerpA(A.a, B.a, f) };
  }
  const pts = pathPts(p); let x = p.x, y = p.y;
  if (pts.length > 1) {
    const seg = []; let L = 0;
    for (let i = 1; i < pts.length; i++) { const d = Math.hypot(pts[i][0] - pts[i - 1][0], (pts[i][1] - pts[i - 1][1]) * asp); seg.push(d); L += d; }
    let s = u * L, i = 0;
    while (i < seg.length - 1 && s > seg[i]) { s -= seg[i]; i++; }
    const f = seg[i] ? Math.min(1, s / seg[i]) : 1;
    x = pts[i][0] + (pts[i + 1][0] - pts[i][0]) * f; y = pts[i][1] + (pts[i + 1][1] - pts[i][1]) * f;
  }
  const a0 = facingOf(m, k);
  return { x, y, a: p.ea != null ? lerpA(a0, p.ea, u) : a0 };
}
// 동선을 키프레임으로 바꿈 (지점마다 키, 이동 거리에 비례한 시간)
function pathToKeys(m, k, asp) {
  const p = m[k], pts = pathPts(p), a0 = facingOf(m, k), cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], (pts[i][1] - pts[i - 1][1]) * asp));
  const L = cum[cum.length - 1] || 1;
  if (pts.length === 1) { p.keys = [{ t: 0, x: p.x, y: p.y, a: +normA(a0).toFixed(1) }]; if (p.ea != null) p.keys.push({ t: 1, x: p.x, y: p.y, a: +normA(p.ea).toFixed(1) }); delete p.path; delete p.ea; return; }
  p.keys = pts.map((q, i) => ({ t: +(cum[i] / L).toFixed(4), x: q[0], y: q[1], a: +normA(lerpA(a0, p.ea != null ? p.ea : a0, cum[i] / L)).toFixed(1) }));
  delete p.path; delete p.ea;
}
const keyTol = () => { const L = len(cur); return L > 0 ? (FR * .5) / L : .01; };
function keyAt(p, u) { if (!hasKeys(p)) return -1; const tol = keyTol(); return p.keys.findIndex(q => Math.abs(q.t - u) <= tol); }
function syncBase(p) { if (hasKeys(p)) { delete p.path; delete p.ea; p.keys.sort((a, b) => a.t - b.t); const f = p.keys[0]; p.x = f.x; p.y = f.y; p.a = f.a; } }
// 지금 시간(u)에 키를 넣거나 고침 (patch: 바꿀 값만)
function setKey(m, k, u, patch, asp) {
  const p = m[k];
  if (!hasKeys(p) && p.path) pathToKeys(m, k, asp);
  const pose = poseAt(m, k, u, asp);
  if (!p.keys) p.keys = [];
  let i = keyAt(p, u);
  if (i < 0) { p.keys.push({ t: +u.toFixed(4), x: +pose.x.toFixed(4), y: +pose.y.toFixed(4), a: +normA(pose.a).toFixed(1) }); p.keys.sort((a, b) => a.t - b.t); i = keyAt(p, u); }
  Object.assign(p.keys[i], patch); syncBase(p);
  return p.keys[i];
}
// 표시 하나 그리기
function figSvg(k, label, col, pose, W, H, o = {}) {
  const R = Math.max(W, H) / 58, F = Math.max(W, H) / 46, x = pose.x * W, y = pose.y * H, a = pose.a * Math.PI / 180;
  const op = o.op ?? 1, attrs = o.attrs || '', ff = o.font ? `font-family:${o.font};` : '';
  let s = `<g ${attrs} opacity="${op}">`;
  if (k === 'cam') { // 위에서 본 카메라: 몸체 + 렌즈 + 화각
    const L = Math.max(W, H) / 10, sp = .42, deg = pose.a, cc = CAM_COLOR;
    s += `<path d="M${x},${y} L${x + Math.cos(a - sp) * L},${y + Math.sin(a - sp) * L} L${x + Math.cos(a + sp) * L},${y + Math.sin(a + sp) * L} Z" style="fill:${cc};fill-opacity:.14;stroke:${cc};stroke-width:${R / 7};stroke-opacity:.75"/>`;
    s += `<g transform="translate(${x} ${y}) rotate(${deg})"><rect x="${-R * 1.25}" y="${-R * .85}" width="${R * 1.9}" height="${R * 1.7}" rx="${R * .25}" style="fill:${cc}" stroke="#F2F2F2" stroke-width="${R / 7}"/>`
      + `<path d="M${R * .62},${-R * .45} L${R * 1.35},${-R * .75} L${R * 1.35},${R * .75} L${R * .62},${R * .45} Z" style="fill:${cc}" stroke="#F2F2F2" stroke-width="${R / 7}"/>`
      + `<rect x="${-R * 1.0}" y="${-R * 1.25}" width="${R * .75}" height="${R * .42}" rx="${R * .1}" style="fill:${cc}" stroke="#F2F2F2" stroke-width="${R / 9}"/></g>`;
  } else {
    const t1 = [x + Math.cos(a) * R * 2.1, y + Math.sin(a) * R * 2.1], t2 = [x + Math.cos(a + 2.5) * R * .95, y + Math.sin(a + 2.5) * R * .95], t3 = [x + Math.cos(a - 2.5) * R * .95, y + Math.sin(a - 2.5) * R * .95];
    s += `<path d="M${t1} L${t2} L${t3} Z" style="fill:${col}" stroke="#0b0f12" stroke-width="${R / 6}"/>`;
    s += `<circle cx="${x}" cy="${y}" r="${R}" style="fill:${col}" stroke="#0b0f12" stroke-width="${R / 4}"/>`;
  }
  if (o.unsaved) s += `<circle cx="${x}" cy="${y}" r="${R * 1.45}" style="fill:none;stroke:#ff5a4f;stroke-width:${R / 5};stroke-dasharray:${R * .45} ${R * .3}"/>`;
  if (label) s += `<text x="${x}" y="${y - R * (k === 'cam' ? 1.9 : 1.6)}" text-anchor="middle" style="${ff}fill:${k === 'cam' ? '#F2F2F2' : col};font-size:${F}px;font-weight:700;paint-order:stroke;stroke:#0b0f12;stroke-width:${R / 4}px">${esc(label)}</text>`;
  return s + '</g>';
}
// 키를 넣기 전에 W/E로 바꾼 자세 (시간을 옮기면 버려짐 — 마야와 같음)
let mapPend = null, mapTool = 'w';
const pendFor = (c, k) => mapPend && mapPend.cut === c.id && mapPend.k === k && Math.abs(mapPend.u - cutU()) <= keyTol() ? mapPend : null;
function livePose(c, m, k, u, asp) { const pd = pendFor(c, k); return pd ? { x: pd.x, y: pd.y, a: pd.a } : poseAt(m, k, u, asp); }
// 평면도 위 SVG 전체 (u: 컷 안에서의 진행 0~1)
function mapSvg(m, W, H, u, o = {}) {
  const R = Math.max(W, H) / 58, asp = H / W, ed = !o.export, c = o.cut;
  let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${o.w || W}" height="${o.h || H}" preserveAspectRatio="none">`;
  for (const [k, label, colv] of MKS()) {
    const p = m[k]; if (!p) continue; const col = o.export ? cssCol(colv) : colv, nm = k === 'cam' ? 'CAM' : label;
    // 이동 경로 (키 또는 예전 동선)
    const trail = hasKeys(p) ? p.keys.map(q => [q.x, q.y]) : pathPts(p);
    if (trail.length > 1) s += `<polyline points="${trail.map(q => q[0] * W + ',' + q[1] * H).join(' ')}" style="fill:none;stroke:${col};stroke-width:${R / 4};stroke-dasharray:${R * .9} ${R * .6};opacity:${ed ? .8 : .5}"/>`;
    if (hasKeys(p) && ed) p.keys.forEach((q, i) => {
      const on = mapSel && mapSel.k === k && mapSel.ki === i;
      s += `<g class="kd" data-k="${k}" data-ki="${i}"><rect x="${q.x * W - R * .5}" y="${q.y * H - R * .5}" width="${R}" height="${R}" transform="rotate(45 ${q.x * W} ${q.y * H})" style="fill:${on ? '#fff' : col}" stroke="#0b0f12" stroke-width="${R / 6}" opacity=".85"/></g>`;
    });
    const pose = ed && c ? livePose(c, m, k, u, asp) : poseAt(m, k, u, asp);
    s += figSvg(k, nm, col, pose, W, H, { attrs: ed ? `class="mk" data-k="${k}"` : '', font: o.font, unsaved: ed && c && !!pendFor(c, k) });
  }
  if (ed && mapSel && m[mapSel.k]) {
    const q = livePose(c, m, mapSel.k, u, asp), x = q.x * W, y = q.y * H;
    s += `<circle cx="${x}" cy="${y}" r="${R * 1.9}" style="fill:none;stroke:#fff;stroke-width:${R / 7};stroke-dasharray:${R * .5} ${R * .35};pointer-events:none"/>`;
    if (mapTool === 'e') {
      const ang = q.a * Math.PI / 180, G = R * 4.2;
      s += `<circle cx="${x}" cy="${y}" r="${G}" style="fill:rgba(255,255,255,.05);stroke:#fff;stroke-width:${R / 6};opacity:.8;pointer-events:none"/>`;
      s += `<line x1="${x}" y1="${y}" x2="${x + Math.cos(ang) * G}" y2="${y + Math.sin(ang) * G}" style="stroke:#fff;stroke-width:${R / 6};pointer-events:none"/>`;
      s += `<circle class="gz" cx="${x + Math.cos(ang) * G}" cy="${y + Math.sin(ang) * G}" r="${R * .8}" style="fill:#fff;cursor:grab" stroke="#0b0f12" stroke-width="${R / 6}"/>`;
    }
  }
  return s + '</svg>';
}
const cutU = () => { const L = len(cur); return L > 0 ? Math.max(0, Math.min(1, (et - ES[cur]) / L)) : 0; };
let keyBarTick = null;
function mapTick() { if (mapRedraw && tab === 'cut' && !mdrag && $('map')) { mapRedraw(); if (keyBarTick) keyBarTick(); } }
const mkName = k => (MKS().find(x => x[0] === k) || [])[1] || k;
const mkCol = k => k === 'cam' ? CAM_COLOR : whoColor(mkName(k));
function mapHelp(c, m) {
  if (planLocked()) return '';
  if (!mapSel || !m[mapSel.k]) return `<b>①</b> 인물이나 카메라를 누르고 → <b>②</b> 끌어서 옮기거나 돌리고 → <b>③</b> <b>S</b>로 지금 시간에 저장`;
  const nm = mkName(mapSel.k), p = m[mapSel.k], pd = pendFor(c, mapSel.k);
  return `<b>${esc(nm)}</b> 고름 · 저장된 자세 ${hasKeys(p) ? p.keys.length + '개' : '없음'}`
    + (pd ? ' · <span class="bad">바뀐 자세를 아직 저장 안 함 — S를 누르세요</span>' : ' — 끌어서 고친 뒤 <b>S</b>로 저장');
}
function renderMap() {
  const box = $('mapBox'); if (!box) { mapRedraw = keyBarTick = null; return; } const c = C()[cur];
  if (mapSel && mapSel.cut !== c.id) mapSel = null;
  if (mapPend && mapPend.cut !== c.id) mapPend = null;
  if (!c.plan || !P.refs[c.plan]) { mapRedraw = keyBarTick = null; box.innerHTML = '<div class="pempty">위 오른쪽에서 이 컷의 평면도를 고르세요 — 목록은 레퍼런스 탭 ‘배경’에 넣은 이미지입니다</div>'; return; }
  const m = c.marks || (c.marks = {});
  const lanes = MKS().filter(([k]) => m[k]);
  box.innerHTML = `<div class="map" id="map" tabindex="0"><img id="mapImg" src="${urlOf(P.refs[c.plan].file)}" alt=""></div>
   <div class="keybar" id="keyBar" title="끌어서 시간 이동 · 깃발(저장한 자세)을 누르면 그 시간으로 · Shift+깃발 끌기: 저장 시간 옮기기">
     <div class="kb-ruler" id="kbRuler"></div>
     ${lanes.map(([k, l, col]) => `<div class="kb-lane${mapSel && mapSel.k === k ? ' sel' : ''}" data-lane="${k}"><span class="kb-name" data-who="${esc(k === 'cam' ? 'cam' : l)}" style="color:${k === 'cam' ? 'var(--fg)' : col}">${esc(k === 'cam' ? '카메라' : l)}</span><div class="kb-track" data-k="${k}"></div></div>`).join('')}
     <i class="kb-ph" id="kbPh"></i>
   </div>
   <div class="row keybtns">
     ${planLocked() ? '<span class="note">' + LOCK_ON + ' 보기만 됩니다 — 고치려면 위 ‘잠김 · 눌러서 고치기’</span>' : ''}
     <button class="btn sm${mapTool === 'w' ? ' on' : ''}" type="button" id="tW" title="끌어서 옮기기 (W)"${planLocked() ? ' hidden' : ''}>이동 W</button>
     <button class="btn sm${mapTool === 'e' ? ' on' : ''}" type="button" id="tE" title="끌어서 방향 돌리기 (E)"${planLocked() ? ' hidden' : ''}>회전 E</button>
     <button class="btn sm primary" type="button" id="kSet" title="지금 시간에 이 위치·방향을 저장 (S)"${mapSel && !planLocked() ? '' : ' disabled'}${planLocked() ? ' hidden' : ''}>◆ 지금 자세 저장 S</button>
     <button class="btn sm" type="button" id="kPrev" title="앞에 저장한 자세로"${mapSel ? '' : ' disabled'}>◀ 이전</button><button class="btn sm" type="button" id="kNext" title="다음에 저장한 자세로"${mapSel ? '' : ' disabled'}>다음 ▶</button>
     <button class="btn sm" type="button" id="kDel"${mapSel && mapSel.ki != null && !planLocked() ? '' : ' disabled'}${planLocked() ? ' hidden' : ''} title="고른 깃발(저장한 자세) 지우기 (Delete)">이 자세 지우기</button>
     <span class="spacer"></span><span class="mono ks-t" id="ksT"></span>
   </div>
   <p class="note maphelp" id="mapHelp">${mapHelp(c, m)}</p>${planLocked() ? '' : phint('<ul><li><b>W</b> 옮기기 · <b>E</b> 돌리기 · <b>S</b> 지금 시간에 저장 · <b>Delete</b> 고른 자세 지우기 · <b>Esc</b> 고르기 풀기</li><li>아래 막대의 깃발이 저장한 자세입니다. 누르면 그 시간으로 가고, Shift+끌기로 시간을 옮깁니다.</li><li>저장한 자세 사이는 자연스럽게 이어져 움직임이 됩니다. 시간을 옮기면 저장 안 한 변경은 사라집니다.</li></ul>', '단축키 · 깃발')}
   <div class="legend">${MKS().filter(([k]) => m[k] || mkAllowed(k, c)).map(([k, l, col]) => `<span data-who="${esc(k === 'cam' ? 'cam' : l)}" title="${k === 'cam' ? '카메라 (검정 고정)' : '우클릭: 색 바꾸기'}"><i class="dot" style="background:${col}${k === 'cam' ? ';box-shadow:0 0 0 1px var(--fg)' : ''}"></i> ${l}</span>`).join(' ')}<span class="spacer"></span>
   ${mapSel && hasKeys(m[mapSel.k]) && !planLocked() ? '<button class="btn sm" type="button" id="kClear">이 표시의 저장 모두 지우기</button>' : ''}
   ${planLocked() ? '' : MKS().filter(([k]) => !m[k] && mkAllowed(k, c)).map(([k, l]) => `<button class="btn sm" type="button" data-add="${k}">＋ ${l}</button>`).join('')}
   ${Object.keys(m).length && !planLocked() ? `<select class="sel" id="mkDel"><option value="">표시 빼기…</option>${MKS().filter(([k]) => m[k]).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select>` : ''}</div>`;
  const img = $('mapImg'), map = $('map');
  const WH = () => [img.naturalWidth || 1600, img.naturalHeight || 1000];
  const asp = () => { const [W, H] = WH(); return H / W; };
  const draw = () => {
    if (!map.isConnected) return; const [W, H] = WH();
    // 예전 동선(P)은 키로 바꿔 둠 (지점마다 키)
    let conv = false; for (const k of Object.keys(m)) if (!hasKeys(m[k]) && (m[k].path || m[k].ea != null)) { pathToKeys(m, k, H / W); conv = true; }
    if (conv) { touch(); drawBar(); }
    if (mapPend && !pendFor(c, mapPend.k)) { mapPend = null; reHelp(); }
    const old = map.querySelector('svg'); if (old) old.remove(); map.insertAdjacentHTML('beforeend', mapSvg(m, W, H, cutU(), { cut: c }));
  };
  mapRedraw = draw;
  // 키 막대: 눈금 + 표시마다 한 줄, 키는 표시 색 깃발
  const bar = $('keyBar'), Lc = len(cur);
  function drawBar() {
    if (!bar.isConnected) return;
    const step = [.25, .5, 1, 2, 5].find(s => Lc / s <= 14) || 5; let r = '';
    for (let t = 0; t <= Lc + 1e-6; t += step) r += `<i class="kb-tick" style="left:${t / Lc * 100}%"><b>${t >= 10 ? t.toFixed(0) : t.toFixed(step < 1 ? 2 : 0).replace(/\.?0+$/, '') || '0'}s</b></i>`;
    $('kbRuler').innerHTML = r;
    bar.querySelectorAll('.kb-track').forEach(tr => {
      const k = tr.dataset.k, p = m[k]; tr.innerHTML = '';
      if (hasKeys(p)) p.keys.forEach((q, i) => tr.insertAdjacentHTML('beforeend', `<i class="kb-flag${mapSel && mapSel.k === k && mapSel.ki === i ? ' on' : ''}" data-k="${k}" data-ki="${i}" style="left:${q.t * 100}%;--fc:${mkCol(k)}" title="${esc(mkName(k))} 키 · ${fs2(q.t * Lc)}초"></i>`));
    });
    keyBarTick();
  }
  keyBarTick = () => { const u = cutU(), ph = $('kbPh'), tr = bar.querySelector('.kb-track'); if (ph && tr) { const bb = bar.getBoundingClientRect(), tb = tr.getBoundingClientRect(); ph.style.left = (tb.left - bb.left + u * tb.width) + 'px'; } const t = $('ksT'); if (t) t.textContent = `${fs2(u * Lc)} / ${fs2(Lc)}s`; };
  img.complete ? (draw(), drawBar()) : img.addEventListener('load', () => { draw(); drawBar(); }, { once: true });
  requestAnimationFrame(() => { if (keyBarTick) keyBarTick(); });
  const seekU = u => { if (playing) setPlaying(false); seekE(ES[cur] + Math.min(Math.max(u, 0), 1 - 1e-4) * Lc, true); };
  const tAt = e => { const tr = bar.querySelector('.kb-track') || bar, b = tr.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - b.left) / b.width)); };
  let bd = null;
  bar.onpointerdown = e => {
    if (e.button > 0) return; e.preventDefault(); bar.setPointerCapture(e.pointerId);
    const f = e.target.closest('.kb-flag');
    if (f) {
      const k = f.dataset.k, ki = +f.dataset.ki, key = m[k].keys[ki];
      mapSel = { cut: c.id, k, ki }; mapPend = null;
      bd = e.shiftKey && !planLocked() ? { mode: 'retime', k, key, pre: snapState() } : { mode: 'scrub', sel: true };
      seekU(key.t); softRefresh(); return;
    }
    const ln = e.target.closest('.kb-lane'); if (ln && m[ln.dataset.lane] && (!mapSel || mapSel.k !== ln.dataset.lane)) { mapSel = { cut: c.id, k: ln.dataset.lane, ki: null }; }
    else if (mapSel) mapSel.ki = null;
    bd = { mode: 'scrub', sel: true }; seekU(tAt(e)); softRefresh();
  };
  bar.onpointermove = e => {
    if (!bd) return;
    if (bd.mode === 'scrub') { seekU(tAt(e)); return; }
    const p = m[bd.k], fr = FR / Math.max(FR, Lc);
    bd.key.t = +(Math.round(tAt(e) / fr) * fr).toFixed(4); p.keys.sort((a, b) => a.t - b.t); mapSel.ki = p.keys.indexOf(bd.key); syncBase(p); seekU(bd.key.t); drawBar(); draw();
  };
  bar.onpointerup = bar.onpointercancel = () => {
    if (!bd) return; const d = bd; bd = null; if (d.mode !== 'retime') { if (d.sel) renderMapTools(); return; }
    const p = m[d.k], dup = p.keys.findIndex(q => q !== d.key && Math.abs(q.t - d.key.t) < 1e-4);
    if (dup >= 0) { p.keys.splice(dup, 1); mapSel.ki = p.keys.indexOf(d.key); syncBase(p); }
    if (!sameState(d.pre, snapState())) { histBefore(`${c.id} ${mkName(d.k)} 키 시간 옮기기`, d.pre); touch(); }
    renderMapTools();
  };
  // 드래그 중에는 화면을 다시 만들지 않고 표시만 갱신 (다시 만들면 끌기가 끊김)
  function softRefresh() {
    bar.querySelectorAll('.kb-lane').forEach(l => l.classList.toggle('sel', !!mapSel && mapSel.k === l.dataset.lane));
    drawBar(); draw(); reHelp();
    const kd = $('kDel'); if (kd) kd.disabled = !(mapSel && mapSel.ki != null);
    for (const id of ['kSet', 'kPrev', 'kNext']) { const b = $(id); if (b) b.disabled = !mapSel; }
  }
  function reHelp() { const h = $('mapHelp'); if (h) h.innerHTML = mapHelp(c, m); }
  const pt = e => { const b = map.getBoundingClientRect(); return [+Math.min(1, Math.max(0, (e.clientX - b.left) / b.width)).toFixed(4), +Math.min(1, Math.max(0, (e.clientY - b.top) / b.height)).toFixed(4)]; };
  // 고치기: 키가 있으면 ‘아직 저장 안 된 자세’로, 키가 없으면 바로 기본 자세를 고침
  const edit = (k, patch) => {
    const p = m[k];
    if (hasKeys(p)) { const base = pendFor(c, k) || { cut: c.id, k, u: cutU(), ...poseAt(m, k, cutU(), asp()) }; mapPend = { ...base, ...patch }; }
    else Object.assign(p, patch);
  };
  const angTo = (e, shift) => { const [W, H] = WH(), [px, py] = pt(e), q = livePose(c, m, mapSel.k, cutU(), asp()); let a = Math.atan2((py - q.y) * H, (px - q.x) * W) * 180 / Math.PI; if (shift) a = Math.round(a / 15) * 15; return +normA(a).toFixed(1); };
  map.onpointerdown = e => {
    if (e.button > 0) return; map.focus({ preventScroll: true }); if (playing) setPlaying(false); if (msSize()) { msClear(); markMS(); }
    const pre = snapState();
    const g = e.target.closest('.mk'), kdot = e.target.closest('.kd');
    if (planLocked()) { if (g) { const k = g.dataset.k; mapSel = { cut: c.id, k, ki: null }; draw(); drawBar(); reHelp(); } else if (kdot) { const k = kdot.dataset.k, ki = +kdot.dataset.ki; mapSel = { cut: c.id, k, ki }; seekU(m[k].keys[ki].t); renderMapTools(true); } else if (mapSel) { mapSel = null; renderMapTools(true); } e.preventDefault(); return; }
    if (e.target.closest('.gz') || (mapTool === 'e' && mapSel && !g && !kdot)) { mdrag = { mode: 'rot', k: mapSel.k, pre }; edit(mapSel.k, { a: angTo(e, e.shiftKey) }); draw(); map.setPointerCapture(e.pointerId); e.preventDefault(); return; }
    if (kdot) { const k = kdot.dataset.k, ki = +kdot.dataset.ki; mapSel = { cut: c.id, k, ki }; mapPend = null; seekU(m[k].keys[ki].t); renderMapTools(true); e.preventDefault(); return; }
    if (g) {
      const k = g.dataset.k; if (!mapSel || mapSel.k !== k) { mapSel = { cut: c.id, k, ki: null }; if (mapPend && mapPend.k !== k) mapPend = null; }
      mapSel.ki = hasKeys(m[k]) ? (keyAt(m[k], cutU()) >= 0 ? keyAt(m[k], cutU()) : null) : null;
      if (mapTool === 'w') { const q = livePose(c, m, k, cutU(), asp()), [px, py] = pt(e); mdrag = { mode: 'move', k, pre, dx: q.x - px, dy: q.y - py }; map.setPointerCapture(e.pointerId); }
      draw(); drawBar(); reHelp(); e.preventDefault(); return;
    }
    if (mapSel) { mapSel = null; renderMapTools(true); }
  };
  map.onpointermove = e => {
    if (!mdrag) return;
    if (mdrag.mode === 'rot') { edit(mdrag.k, { a: angTo(e, e.shiftKey) }); mapRedraw(); return; }
    const [x, y] = pt(e); edit(mdrag.k, { x: +Math.min(1, Math.max(0, x + mdrag.dx)).toFixed(4), y: +Math.min(1, Math.max(0, y + mdrag.dy)).toFixed(4) }); mapRedraw();
  };
  map.onpointerup = map.onpointercancel = () => { if (!mdrag) return; const { pre, mode, k } = mdrag; mdrag = null; if (!sameState(pre, snapState())) { histBefore(`${c.id} ${mkName(k)} ${mode === 'rot' ? '방향' : '옮기기'}`, pre); touch(); } renderMapTools(true); };
  function renderMapTools(keepScroll) { const pc = $('pane-cut'), keep = pc.scrollTop; renderMap(); if (keepScroll !== false) pc.scrollTop = keep; }
  $('tW').onclick = () => mapKey('w'); $('tE').onclick = () => mapKey('e');
  $('kSet').onclick = () => mapKey('s'); $('kPrev').onclick = () => mapKey('[prev]'); $('kNext').onclick = () => mapKey('[next]'); $('kDel').onclick = () => mapKey('delete');
  if ($('kClear')) $('kClear').onclick = () => { const p = m[mapSel.k]; histBefore(`${c.id} ${mkName(mapSel.k)} 키 모두 지우기`); const q = livePose(c, m, mapSel.k, cutU(), asp()); delete p.keys; p.x = +q.x.toFixed(4); p.y = +q.y.toFixed(4); p.a = +normA(q.a).toFixed(1); mapSel.ki = null; mapPend = null; touch(); renderMapTools(); };
  box.querySelectorAll('[data-add]').forEach(b => b.onclick = () => { const k = b.dataset.add; histBefore(`${c.id} 배치도 표시 추가`); m[k] = k === 'cam' ? { x: .5, y: .7, a: -90 } : { x: .5, y: .5 }; if (k !== 'cam') m[k].a = +defaultFacing(m, k).toFixed(1); mapSel = { cut: c.id, k, ki: null }; touch(); renderMapTools(); });
  if ($('mkDel')) $('mkDel').onchange = e => { if (e.target.value) { histBefore(`${c.id} 배치도 표시 빼기`); delete m[e.target.value]; if (mapSel && mapSel.k === e.target.value) mapSel = null; touch(); renderMapTools(); } };
}
// 배치도 단축키 (컷 탭): W 이동 · E 회전 · S 키 · Delete 고른 키 지우기 · Esc 선택 풀기
function mapKey(key) {
  if (tab !== 'cut' || !$('map')) return false;
  const c = C()[cur], m = c.marks || {};
  const re = () => { const pc = $('pane-cut'), keep = pc.scrollTop; renderMap(); pc.scrollTop = keep; };
  if (planLocked() && ['w', 'e', 's', 'delete', 'backspace'].includes(key)) { if (key === 's' || ((key === 'delete' || key === 'backspace') && mapSel)) { toast('배치도가 잠겨 있습니다 — ‘배치도 잠김’을 눌러 풀 수 있습니다', 2500); return true; } return false; }
  if (key === 'w' || key === 'e') { mapTool = key; re(); return true; }
  if (!mapSel || !m[mapSel.k]) return false;
  const p = m[mapSel.k], img = $('mapImg'), asp = img && img.naturalWidth ? img.naturalHeight / img.naturalWidth : .6, u = cutU();
  if (key === 's') { // 지금 시간에 위치·방향을 키로 (W/E로 바꾼 자세가 있으면 그 자세)
    const pd = pendFor(c, mapSel.k), q = pd ? { x: pd.x, y: pd.y, a: pd.a } : poseAt(m, mapSel.k, u, asp);
    histBefore(`${c.id} ${mkName(mapSel.k)} 키 (${fs2(u * len(cur))}초)`);
    setKey(m, mapSel.k, u, { x: +q.x.toFixed(4), y: +q.y.toFixed(4), a: +normA(q.a).toFixed(1) }, asp);
    mapSel.ki = keyAt(p, u); mapPend = null; touch(); re(); return true;
  }
  if (key === '[prev]' || key === '[next]') {
    if (!hasKeys(p)) return true; const tol = keyTol();
    const q = key === '[prev]' ? [...p.keys].reverse().find(k => k.t < u - tol) : p.keys.find(k => k.t > u + tol);
    if (q) { if (playing) setPlaying(false); mapPend = null; seekE(ES[cur] + Math.min(q.t, 1 - 1e-4) * len(cur), true); mapSel.ki = p.keys.indexOf(q); re(); }
    return true;
  }
  if (key === 'escape') { if (mapPend) mapPend = null; else mapSel = null; re(); return true; }
  if (key === 'delete' || key === 'backspace') {
    if (!hasKeys(p)) { toast('저장한 자세가 없습니다. 표시를 빼려면 ‘표시 빼기…’를 쓰세요', 3000); return true; }
    if (mapSel.ki == null) { const i = keyAt(p, u); if (i < 0) { toast('지울 키를 키 막대에서 고르세요', 3000); return true; } mapSel.ki = i; }
    histBefore(`${c.id} ${mkName(mapSel.k)} 키 지우기`); const q = p.keys[mapSel.ki]; p.keys.splice(mapSel.ki, 1);
    if (!p.keys.length) { delete p.keys; p.x = q.x; p.y = q.y; p.a = q.a; } else syncBase(p);
    mapSel.ki = null; mapPend = null; touch(); re(); return true;
  }
  return false;
}

/* ---------- unit pane ---------- */
// 생성 단위 이름을 타임라인 순서대로 U01, U02 … 로 다시 붙임
// 컷 · 씬 번호 자동 매기기: 씬은 나오는 순서대로 S01, S02… · 컷은 씬마다 C0010, C0020… (지우기 · 옮기기 · 추가 · 자르기 뒤 자동)
// 샘플(실무 작품 번호)과 설정에서 끈 프로젝트는 그대로
const numOn = () => !!P && P.autoNum !== false && P.sampleRev == null;
// 추가 컷인지: 번호 끝자리가 0이 아니거나(C0031) 글자가 붙음(C0039a)
const isAddCut = id => { const m = /_C(\d+)([a-z]*)/i.exec(id || ''); return !!m && (+m[1] % 10 !== 0 || !!m[2]); };
function renumberCuts(force) {
  if ((!numOn() && !force) || !C().length) return false;
  const sOrder = []; for (const c of C()) if (!sOrder.includes(c.scene)) sOrder.push(c.scene);
  const sMap = new Map(sOrder.map((sc, k) => [sc, 'S' + String(k + 1).padStart(2, '0')]));
  const cnt = {}, cMap = {}; let ch = false;
  const sub = {}; for (const c of C()) { const ns = sMap.get(c.scene); const add = isAddCut(c.id) && cnt[ns] && (sub[ns] || 0) < 9; if (add) sub[ns] = (sub[ns] || 0) + 1; else { cnt[ns] = (cnt[ns] || 0) + 1; sub[ns] = 0; }
    const nid = ns + '_C' + String(cnt[ns] * 10 + (add ? sub[ns] : 0)).padStart(4, '0'); if (nid !== c.id || ns !== c.scene) ch = true; cMap[c.id] = nid; }
  if (!ch) return false;
  const old = P.scenes || [];
  P.scenes = sOrder.map(sc => ({ title: '', costume: '', ...(old.find(x => x.id === sc) || {}), id: sMap.get(sc) }));
  for (const c of C()) { c.id = cMap[c.id]; c.scene = sMap.get(c.scene); }
  const fx = a => { if (a && a.cut && cMap[a.cut]) a.cut = cMap[a.cut]; };
  for (const u of P.units || []) { fx(u.a); fx(u.b); }
  for (const d of P.dlg || []) { fx(d.a); fx(d.b); }
  for (const x of P.audio || []) if (x.link && x.link.c && cMap[x.link.c]) x.link.c = cMap[x.link.c];
  MS.cuts = new Set([...MS.cuts].map(id => cMap[id] || id));
  if (typeof mapSel !== 'undefined' && mapSel) mapSel.cut = cMap[mapSel.cut] || mapSel.cut;
  if (typeof mapPend !== 'undefined' && mapPend) mapPend.cut = cMap[mapPend.cut] || mapPend.cut;
  mksCache = null; return true;
}
let renumT = null;
function renumRefresh() { clearTimeout(renumT); renumT = setTimeout(() => { const keep = $('tl').scrollLeft; renderScenes(); renderTimeline(); $('tl').scrollLeft = keep; if (tab !== 'set') renderPane(); if (typeof markScenes === 'function') markScenes(); }, 0); }
function renumberUnits() {
  P.units.sort((x, y) => unitRange(x)[0] - unitRange(y)[0] || unitRange(x)[1] - unitRange(y)[1]);
  const map = {}; P.units.forEach((u, k) => { if (!u.key) u.key = ukey(); const nid = 'U' + String(k + 1).padStart(2, '0'); map[u.id] = nid; u.id = nid; });
  if (selUnit) selUnit = map[selUnit] || null;
  P.nextUnit = P.units.length + 1; gvUnit = undefined;
  return map;
}
function deleteUnit(u) {
  if (lockGuard('units') || uGuard(u)) return;
  histBefore(`${u.id} 지우기`);
  const old = u.id; P.units = P.units.filter(x => x !== u); selUnit = null;
  const map = renumberUnits(); const moved = Object.entries(map).filter(([a, b]) => a !== b).length;
  touch(); layout(); renderTimeline(); renderUnitPane(); applyVideo(true);
  toast(`${old}를 지웠습니다` + (moved ? ` — 나머지 단위 이름을 U01~U${String(P.units.length).padStart(2, '0')} 순서로 다시 붙였습니다` : ''), 3500);
}
function newUnitId() { const n = P.nextUnit || (P.units.length + 1); P.nextUnit = n + 1; return 'U' + String(n).padStart(2, '0'); }
function createUnit(A, B, keep = 'a', pre) {
  if (lockGuard('units')) return;
  if (B - A < .2) return;
  const tool = curTool(), { mn, mx, pr } = limOf(tool), raw = B - A;
  [A, B] = fitRange(A, B, tool, keep);
  if (raw > mx + 1e-3) setTimeout(() => toast(`${pr.name} 최대 ${mx}초에 맞춰 앞부분 ${fs2(B - A)}초만 단위로 만들었습니다. 긴 구간은 ‘현재 씬 자동 나누기’를 쓰세요.`, 4500), 50);
  else if (raw < mn - 1e-3) setTimeout(() => toast(B - A >= mn - 1e-3 ? `${pr.name} 최소 ${mn}초에 맞춰 ${fs2(B - A)}초로 늘렸습니다.` : `컷 길이가 ${fs2(B - A)}초뿐이라 그만큼만 만들었습니다 (${pr.name} 최소 ${mn}초 — 컷을 늘리거나 추가하세요)`, 3500), 50);
  histBefore('생성 단위 만들기', pre);
  const u = { id: newUnitId(), a: posToAnchor(A), b: posToAnchor(B), tool, prompt: '', notes: '', extraRefs: [], excludeRefs: [], takes: [], pick: null, status: '대기' };
  P.units.push(u); selUnit = u.id; renumberUnits(); touch(); layout(); renderTimeline(); setTab('unit');
  toast(`${P.units.find(x => x.id === selUnit).id} 생성 단위를 만들었습니다 (${fs2(B - A)}초)`);
}
/* 프롬프트 속 참조 표기 — 특정 사이트·도구 규칙을 따르지 않게 프로젝트마다 고름 ({n} = 번호)
   저장된 프롬프트의 @image1 · @Video1 같은 표기는 보여 줄 때·내보낼 때 이 표기로 바뀜 */
const REF_FMT0 = { img: 'image {n}', vid: 'video {n}' };
const refFmt = () => ({ ...REF_FMT0, ...((P && P.refFmt) || {}) });
const refTag = (kind, n) => (refFmt()[kind] || REF_FMT0[kind]).split('{n}').join(String(n));
const refTxt = t => String(t ?? '').replace(/@image(\d+)/gi, (_, n) => refTag('img', n)).replace(/@video(\d+)/gi, (_, n) => refTag('vid', n));
const refFile = (n, name) => `${String(n).padStart(2, '0')}_${String(name).replace(/\s*·\s*/g, '_').replace(/\s+/g, '')}`;
const isDlgLine = l => { const m = l.match(/^\s*([^:\s][^:]{0,11}):/); if (!m) return false; const w = m[1].trim(); return /^(N|내레이션|NA)$/i.test(w) || charNames0().some(n => w.startsWith(n)); };
function draftPrompt(u) {
  const refs = unitRefs(u), [A] = unitRange(u), cs = unitCuts(u), pr = preset(u);
  const tagOf = name => { const k = refs.findIndex(r => P.refs[r].name.startsWith(name)); return k >= 0 ? refTag('img', k + 1) : ''; };
  const lines = [];
  const scenes = [...new Set(cs.map(i => C()[i].scene))].map(s => P.scenes.find(x => x.id === s)).filter(Boolean);
  lines.push(`${scenes.map(s => s.title).join(' / ')} — ${cs.length}개 샷을 ${isImg(pr) ? '대표 장면 이미지 한 장으로' : '한 영상으로 이어서'} 생성.${isImg(pr) ? '' : ` 총 ${fs2(unitRange(u)[1] - A)}초.`}`);
  const bg = refs.filter(r => P.refs[r].group === '배경').map(r => `${refTag('img', refs.indexOf(r) + 1)}(${P.refs[r].name})`);
  if (bg.length) lines.push(`배경: ${bg.join(', ')}`);
  const chars = [...new Set(cs.flatMap(i => C()[i].cast))].filter(n => tagOf(n)).map(n => `${n} ${tagOf(n)}`);
  if (chars.length) lines.push(`인물: ${chars.join(', ')}`);
  lines.push('');
  for (const i of cs) {
    const c = C()[i], s = Math.max(ES[i], A) - A, e = Math.min(ES[i] + len(i), unitRange(u)[1]) - A;
    const body = stripSubs(c.prompt || stripSubs(c.desc).split('\n').filter(l => l.trim() && !isDlgLine(l)).join(' ')).replace(/\s+/g, ' ').trim();
    const who = c.cast.filter(n => tagOf(n)).map(n => `${n}(${tagOf(n)})`).join(', ');
    lines.push(`[${fs2(s)}–${fs2(e)}초] ${c.shot ? c.shot + '. ' : ''}${body}${who ? ' 등장: ' + who + '.' : ''}`);
    for (const d of dlgStartIn(i, A, unitRange(u)[1], i === cs[0])) lines.push('   ' + dlgLine(d, A, unitRange(u)[1], '입은 움직이지 않음'));
  }
  if (pr && !isImg(pr) && pr.maxImages === 1 && !pr.maxVideos) lines.push(`\n(${pr.name}는 참조 이미지 대신 첫프레임.png를 시작 이미지로 쓰세요.)`);
  return lines.join('\n');
}
function renderUnitPane() { return paneKeep('unit', renderUnitPane0); }
function renderUnitPane0() {
  const pane = $('pane-unit');
  const rows = P.units.map(u => { const [a, b] = unitRange(u), iss = unitIssues(u), bad = iss.some(x => x[0] === 'bad'); const pr = preset(u); return `<tr data-u="${u.id}" class="${u.id === selUnit ? 'sel' : ''}"><td class="mono">${u.id}</td><td>${esc(pr ? pr.name : '—')}</td><td>${unitCuts(u).length}컷</td><td>${bad ? '<span class="bad">확인 필요</span>' : iss.length ? '<span class="warn">주의</span>' : '<span style="color:var(--ok)">OK</span>'}</td></tr>`; }).join('');
  const u = P.units.find(x => x.id === selUnit);
  let det = '';
  if (u) {
    const [a, b] = unitRange(u), cs = unitCuts(u), refs = unitRefs(u), all = []; for (const i of cs) for (const r of C()[i].refs || []) if (!all.includes(r)) all.push(r); for (const r of u.extraRefs || []) if (!all.includes(r)) all.push(r);
    const iss = unitIssues(u), pr = preset(u);
    det = `<section class="panel">
      <h3><span class="mono" style="color:var(--accent);font-size:16px">${u.id}</span><span class="spacer"></span>
        <button class="btn sm" type="button" id="uExport" title="이 생성 단위의 생성 패키지(폴더)만 만들기">이 단위 패키지 만들기</button><button class="btn sm" type="button" id="uOpen">PC 폴더 · ZIP으로 받기</button><button class="btn sm danger" type="button" id="uDel">삭제</button></h3>
      <div class="form">
        <div class="f full mpick"><span>생성형 AI 모델</span><div class="mchips">${modelChips(u.tool)}</div></div>
      </div>
      <div class="msgs">${iss.map(([k, m]) => `<div class="m-${k}">${k === 'bad' ? '✕' : '!'} ${esc(m)}</div>`).join('') || '<div class="m-ok">✓ 모델 제한 안에 있습니다.</div>'}${pr && !isImg(pr) && ((b - a) < pr.minSec - 1e-3 || (b - a) > pr.maxSec + 1e-3) ? '<div class="row" style="margin-top:6px"><button class="btn sm" type="button" id="uFit">제한에 맞추기 (시작 고정)</button><span class="note">컷 길이를 바꾸면 단위 길이도 같이 바뀌어 제한을 벗어날 수 있습니다.</span></div>' : ''}${pr && pr.note ? `<div class="note">${esc(pr.note)}</div>` : ''}</div>
      <p class="note" style="margin:8px 0 0">폴더 이름: <span class="mono">생성단위\\${esc(unitFolder(u))}</span></p>
      <p class="note" style="margin:4px 0 0">포함 컷: ${cs.map(i => `<button class="btn sm" type="button" data-gocut="${i}">${C()[i].id.slice(4)}</button>`).join(' ')}</p>
    </section>
    <section class="panel">
      <h3>레퍼런스 ${refs.length}장 ${pr && pr.maxImages != null ? `<span class="note">/ 최대 ${pr.maxImages}</span>` : ''}${(!isImg(pr) && genOf('u', u)) ? '<span class="note">— 직접 쓰는 프롬프트용 번호입니다. 생성 단위 프롬프트는 위 ‘올릴 사진’ 순서를 따르세요</span>' : ''}<span class="spacer"></span><span class="note">누르면 빼기·넣기</span><button class="btn sm" type="button" id="uAddRef">추가</button></h3>
      <div class="refs">${GROUPS.flatMap(g => all.filter(k => P.refs[k] && P.refs[k].group === g)).map(k => { const on = refs.includes(k); return `<button class="ref${on ? '' : ' off'}" type="button" data-toggle="${k}">${on ? `<i class="num">${esc(refTag('img', refs.indexOf(k) + 1))}</i>` : ''}<img src="${urlOf(P.refs[k].file)}" alt="" loading="lazy"><span>${esc(P.refs[k].name)}</span></button>`; }).join('') || '<p class="note">포함된 컷에 레퍼런스가 없습니다.</p>'}</div>
    </section>
    ${isImg(pr) || !genOf('u', u) ? '' : `<section class="panel genbox" id="uGen">${genBox('u', u)}</section>`}
    <section class="panel">
      ${(!isImg(pr) && genOf('u', u)) ? '' : pKind('u', u)}<h3${(!isImg(pr) && genOf('u', u)) ? ' hidden' : ''}>프롬프트<span class="spacer"></span><button class="btn sm" type="button" id="uDraft" title="컷 설명·대사로 참고용 초안을 씁니다 (형식은 모델에 맞게 고쳐 쓰세요)">컷 정보로 참고 초안</button><button class="btn sm" type="button" id="uLoad" title="텍스트 파일(.txt · .md)에서 프롬프트 불러오기">파일에서 불러오기</button><button class="btn sm" type="button" id="uCopy">복사</button>${lockBtnHtml(promptLocked(), 'data-plock', '프롬프트')}</h3>
      ${(!isImg(pr) && genOf('u', u)) ? '' : psub('쓰는 모델에 맞게 붙여 넣거나 고치세요. 생성 패키지의 설정값_프롬프트.txt 아래쪽에 들어갑니다.')}
      <label class="f full"${(!isImg(pr) && genOf('u', u)) ? ' hidden' : ''}><textarea id="uPrompt" style="min-height:220px"${promptLocked() ? ' readonly title="프롬프트가 잠겨 있습니다"' : ''}>${esc(u.prompt)}</textarea></label>
      <label class="f full" style="margin-top:6px">메모 (시드, 설정값, 수정할 점) <span class="note">— 컷 정보 탭의 메모와 같은 칸</span><textarea id="uNotes" class="short">${esc(u.notes)}</textarea></label>
    </section>
    <section class="panel">
      ${isImg(pr) ? `<h3>만든 이미지 <span class="spacer"></span><button class="btn sm" type="button" id="uImgRef">＋ 이미지 가져오기 (레퍼런스로)</button></h3>
      <p class="note">이미지 모델로 만든 그림을 가져오면 이 단위 컷들의 레퍼런스로 들어가, 다음 영상 생성 단위에서 참조 이미지로 씁니다.</p>` : `<h3>생성 영상 <span class="spacer"></span><button class="btn sm" type="button" id="uImport">＋ 영상 가져오기</button></h3>`}
      <div class="takes"${isImg(pr) ? ' hidden' : ''}>${(u.takes || []).map(t => `<span class="take${t.file === u.pick ? ' sel' : ''}"><button type="button" data-pick="${esc(t.file)}">${t.file === u.pick ? '● ' : ''}${esc(t.name)}</button><button class="x" type="button" data-unpick="${esc(t.file)}" title="목록에서 빼기 (파일은 남음)">✕</button></span>`).join('') || '<p class="note">생성형 AI 모델로 만든 영상을 가져오면 생성영상\\' + u.id + ' 폴더로 복사되고, 프리비즈와 함께 재생됩니다.</p>'}</div>
    </section>`;
  }
  pane.innerHTML = `<section class="panel"><h3>생성 단위 ${P.units.length}개<span class="spacer"></span><button class="btn sm" type="button" id="uNewCut">현재 컷으로 만들기</button><button class="btn sm" type="button" id="uNewScene">현재 씬 전체로 만들기</button><button class="btn sm" type="button" id="uAutoSplit" title="현재 씬을 컷 경계에서 끊어, 고른 모델의 최대 길이 안으로 자동으로 나눕니다">현재 씬 자동 나누기</button></h3>
    ${psub('AI로 한 번에 만들 구간입니다. 시나리오와 3D 프리비즈가 정리된 뒤, 영상 만들기 직전에 나누세요. 줄을 누르면 아래에서 자세히 봅니다.')}
    ${P.units.length ? `<div style="overflow:auto"><table class="ul"><thead><tr><th>단위</th><th>모델</th><th>컷</th><th>점검</th></tr></thead><tbody>${rows}</tbody></table></div>` : '<p class="note">아래 타임라인의 ‘생성 단위’ 줄에서 원하는 구간을 끌면 만들어집니다. 예: 0초부터 15초까지 끌면 생성형 AI 모델에 한 번에 넣을 묶음이 됩니다.</p>'}</section>${det}`;
  pane.querySelectorAll('tr[data-u]').forEach(tr => tr.onclick = () => { selUnit = tr.dataset.u; renderUnitPane(); renderTimeline(); const [a] = unitRange(P.units.find(x => x.id === selUnit)); seekE(a); scrollTo(a); });
  $('uNewCut').onclick = () => createUnit(ES[cur], ES[cur] + len(cur));
  $('uNewScene').onclick = () => { const sc = C()[cur].scene, idx = C().map((c, k) => c.scene === sc ? k : -1).filter(k => k >= 0); createUnit(ES[idx[0]], ES[idx[idx.length - 1]] + len(idx[idx.length - 1])); };
  $('uAutoSplit').onclick = () => {
    const tool = curTool(), { mn, mx: max, pr } = limOf(tool);
    const sc = C()[cur].scene, idx = C().map((c, k) => c.scene === sc ? k : -1).filter(k => k >= 0);
    const [S0, S1] = [ES[idx[0]], ES[idx[idx.length - 1]] + len(idx[idx.length - 1])];
    if (P.units.some(v => { const [a, b] = unitRange(v); return a < S1 - 1e-3 && b > S0 + 1e-3; })) { const b = $('uAutoSplit'); if (!b.dataset.c) { b.dataset.c = 1; b.textContent = '이 씬에 단위가 있습니다. 그래도 추가'; return; } }
    let a = ES[idx[0]], made = 0; const segs = [];
    for (let k = 0; k < idx.length; k++) { const i = idx[k], e = ES[i] + len(i); const next = k + 1 < idx.length ? ES[idx[k + 1]] + len(idx[k + 1]) : null; if (next == null || next - a > max + 1e-3) { segs.push([a, e]); a = e; } }
    // 한 컷이 최대보다 길면 최대 길이로 쪼갬, 최소보다 짧은 조각은 앞 조각과 합치거나 늘림
    const out = [];
    for (let [s0, e0] of segs) { while (e0 - s0 > max + 1e-3) { out.push([s0, snapF(s0 + max - FR / 2)]); s0 = out[out.length - 1][1]; } out.push([s0, e0]); }
    for (let k = 0; k < out.length; k++) { const [s0, e0] = out[k]; if (e0 - s0 < mn - 1e-3) { const pv = out[k - 1]; if (pv && e0 - pv[0] <= max + 1e-3) { pv[1] = e0; out.splice(k, 1); k--; continue; } out[k] = fitRange(s0, e0, tool, k === out.length - 1 && k > 0 ? 'b' : 'a'); } }
    histBefore('씬 자동 나누기');
    for (const [s0, e0] of out) { const u = { id: newUnitId(), a: posToAnchor(s0), b: posToAnchor(e0), tool, prompt: '', notes: '', extraRefs: [], excludeRefs: [], takes: [], pick: null, status: '대기' }; P.units.push(u); made++; }
    renumberUnits(); touch(); layout(); renderTimeline(); renderUnitPane();
    toast(isImg(pr) ? `${sc}를 ${pr.name} 단위 ${made}개로 만들었습니다` : `${sc}를 ${pr ? pr.name : ''} ${mn}~${max}초 기준으로 ${made}개 단위로 나눴습니다`, 3500);
  };
  if (!u) return;
  const upd = () => { touch(); layout(); renderUnitPane(); renderTimeline(); };
  pane.querySelectorAll('[data-model]').forEach(bt => bt.onclick = () => { if (bt.dataset.model === u.tool) return; histBefore(`${u.id} 모델 바꾸기`); u.tool = bt.dataset.model; P.lastTool = u.tool; syncToolSel(); const ch = fitUnit(u, 'a'); upd(); if (ch) { const { mn, mx, pr } = limOf(u.tool); toast(`${pr.name} 제한(${mn}~${mx}초)에 맞춰 길이를 ${fs2(unitRange(u)[1] - unitRange(u)[0])}초로 바꿨습니다`, 3500); } });
  pane.querySelectorAll('[data-gomodels]').forEach(bt => bt.onclick = () => { setTab('set'); setTimeout(() => { const s = $('sModels'); if (s) s.scrollIntoView({ block: 'start' }); }, 30); });
  if ($('uImgRef')) $('uImgRef').onclick = () => $('uAddRef').click();
  if ($('uFit')) $('uFit').onclick = () => { histBefore(`${u.id} 제한에 맞추기`); fitUnit(u, 'a'); upd(); };
  if ($('uStatus')) $('uStatus').onchange = e => { histBefore(`${u.id} 상태 → ${e.target.value}`); setUnitSt(u, e.target.value); touch(); renderTimeline(); };
  if ($('uA')) $('uA').onchange = e => { if (uGuard(u)) { renderUnitPane(); return; } histBefore(`${u.id} 구간 바꾸기`); const { mn, mx } = limOf(u.tool), b = unitRange(u)[1]; const v = snapF(Math.max(0, Math.min(b - mn, Math.max(b - mx, +e.target.value)))); u.a = posToAnchor(v); fitUnit(u, 'b'); upd(); };
  if ($('uB')) $('uB').onchange = e => { if (uGuard(u)) { renderUnitPane(); return; } histBefore(`${u.id} 구간 바꾸기`); const { mn, mx } = limOf(u.tool), a = unitRange(u)[0]; const v = snapF(Math.min(EDUR, Math.max(a + mn, Math.min(a + mx, +e.target.value)))); u.b = posToAnchor(v); fitUnit(u, 'a'); upd(); };
  $('uPrompt').oninput = e => { if (promptLocked()) { e.target.value = u.prompt || ''; return; } u.prompt = e.target.value; touch(); };
  pane.querySelectorAll('[data-plock]').forEach(b => { if (!b.closest('#uGen')) b.onclick = () => toggleLockP('lockPrompt', '프롬프트'); });
  if (promptLocked()) ['uDraft', 'uLoad'].forEach(id => { if ($(id)) { $(id).disabled = true; $(id).title = '프롬프트가 잠겨 있습니다'; } });
  { const rr = () => { const box = $('uGen'); if (!box) return; box.innerHTML = genBox('u', u); bindGenBox(box, 'u', u, rr); }; bindGenBox($('uGen'), 'u', u, rr); }
  $('uNotes').oninput = e => { u.notes = e.target.value; touch(); };
  $('uDraft').onclick = () => { if (u.prompt && u.prompt.trim() && !$('uDraft').dataset.c) { $('uDraft').dataset.c = 1; $('uDraft').textContent = '덮어쓰기 확인'; setTimeout(() => { const b = $('uDraft'); if (b) { delete b.dataset.c; b.textContent = '컷 정보로 초안 만들기'; } }, 3000); return; } u.prompt = draftPrompt(u); touch(); renderUnitPane(); };
  $('uCopy').onclick = () => copy(u.prompt || '');
  $('uLoad').onclick = () => { const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.txt,.md,text/plain';
    inp.onchange = async () => { const f = inp.files && inp.files[0]; if (!f) return; if (f.size > 1024 * 1024) return toast('1MB보다 큰 텍스트 파일은 불러올 수 없습니다', 4000);
      const t = (await f.text()).replace(/\r\n/g, '\n').trim(); histBefore(`${u.id} 프롬프트 불러오기`); u.prompt = t; $('uPrompt').value = t; touch(); toast(`${f.name}에서 불러왔습니다`); };
    inp.click(); };
  if ($('uPlay')) $('uPlay').onclick = () => { $('loopMode').value = 'unit'; if (!loop) $('bLoop').click(); seekE(unitRange(u)[0]); setPlaying(true); };
  $('uExport').onclick = () => openExport([u.id]);
  $('uOpen').onclick = () => api.open('생성단위/' + unitFolder(u));
  $('uDel').onclick = e => { const b = e.currentTarget; if (!b.dataset.c) { b.dataset.c = 1; b.textContent = '정말 삭제'; setTimeout(() => { if (b.isConnected) { delete b.dataset.c; b.textContent = '삭제'; } }, 3000); return; } deleteUnit(u); };
  pane.querySelectorAll('[data-gocut]').forEach(b => b.onclick = () => { setCut(+b.dataset.gocut, { seek: true }); });
  pane.querySelectorAll('[data-toggle]').forEach(b => b.onclick = () => { if (refsGuard()) return; const k = b.dataset.toggle; u.excludeRefs = u.excludeRefs || []; if (u.excludeRefs.includes(k)) u.excludeRefs = u.excludeRefs.filter(x => x !== k); else u.excludeRefs.push(k); upd(); });
  $('uAddRef').onclick = () => refsGuard() || openPicker(u.extraRefs || [], list => { u.extraRefs = list; u.excludeRefs = (u.excludeRefs || []).filter(k => !list.includes(k)); upd(); });
  if ($('uImport')) $('uImport').onclick = async () => { const got = await api.importTakes(u.id); if (!got.length) return; u.takes = [...(u.takes || []), ...got]; if (!u.pick) u.pick = got[0].file; touch(true); renderUnitPane(); renderTimeline(); gvUnit = undefined; applyVideo(true); toast(`${got.length}개를 생성영상\\${u.id}로 가져왔습니다`); };
  pane.querySelectorAll('[data-pick]').forEach(b => b.onclick = () => { u.pick = b.dataset.pick; touch(); renderUnitPane(); renderTimeline(); gvUnit = undefined; applyVideo(true); });
  pane.querySelectorAll('[data-unpick]').forEach(b => b.onclick = () => { u.takes = u.takes.filter(t => t.file !== b.dataset.unpick); if (u.pick === b.dataset.unpick) u.pick = u.takes[0]?.file || null; touch(); renderUnitPane(); renderTimeline(); gvUnit = undefined; applyVideo(true); });
}

/* ---------- library pane ---------- */
function usedBy(k) { return C().filter(c => (c.refs || []).includes(k)).length + P.units.filter(u => (u.extraRefs || []).includes(k)).length; }
/* 레퍼런스 탭: 등장인물 추가 · 색 (작업 순서상 시트를 뽑기 전에 정함) */
function peopleHtml() { return `
<div class="setrow"><section class="panel tagpanel"><h3>등장인물 · 의상</h3>${psub('먼저 등장인물을 추가하세요. 컷 정보 탭에서 컷마다 골라 붙입니다.')}
    ${['cast', 'costume'].map(k => `<div class="tgsec"><div class="tgh">${k === 'cast' ? '등장 (인물)' : '시트 (의상)'} <span class="note">${tagCat(k).length}개</span></div>
      <div class="tglist">${tagCat(k).map(v => { const n = tagUse(k, v); return `<span class="tgi">${tagChip(k, v)}<span class="note">${n}컷</span><button class="ibtn tgdel" type="button" data-tgdel="${k}" data-v="${esc(v)}" title="태그 삭제${n ? ` — 쓰고 있는 ${n}개 컷에서도 빠집니다` : ''}">×</button></span>`; }).join('') || '<span class="note">없음</span>'}</div>
      <div class="row"><input class="tgin" data-tgin="${k}" placeholder="${k === 'cast' ? '새 인물 이름' : '예: 홍길동 교복'}"><button class="btn sm" type="button" data-tgnew="${k}">＋ 추가</button></div></div>`).join('')}
    ${phint('컷 정보 탭에서 시나리오 잠금을 풀면 ‘＋’ 목록에 여기 태그가 나옵니다. 태그를 지우면 쓰던 컷에서도 빠집니다 (Ctrl+Z로 되돌리기).')}
  </section>
  <section class="panel"><h3>등장인물 색</h3>${psub('위에서 추가한 인물의 색입니다. 대사 · 컷 · 배치도에 쓰이고, 고르지 않으면 기본색입니다. 이름을 우클릭해도 바꿀 수 있습니다.')}
    <div class="cclist">${charNames().map(n => { const cur0 = whoColor(n), has = !!(P.charColors && P.charColors[nk(n)]); return `<div class="ccrow"><span class="ccname" style="color:${cur0}"><i class="dot" style="background:${cur0}"></i>${esc(n)}</span><span class="ccpal">${PALETTE.map(([pn, hx]) => `<button type="button" class="sw${cur0.toUpperCase() === hx ? ' on' : ''}" data-ccn="${esc(n)}" data-cch="${hx}" title="${pn}" style="--sw:${hx}"></button>`).join('')}</span><label class="cccustom" title="직접 입력"><input type="color" data-ccc="${esc(n)}" value="${/^#[0-9a-f]{6}$/i.test(cur0) ? cur0 : '#888888'}"></label>${has ? `<button class="btn sm" type="button" data-ccr="${esc(n)}">기본색</button>` : ''}</div>`; }).join('')}
      <div class="ccrow"><span class="ccname"><i class="dot" style="background:${CAM_COLOR};box-shadow:0 0 0 1px var(--fg)"></i>카메라</span><span class="note">검정 고정</span></div></div>
  </section></div>
`; }
function bindPeople(pane) {
  pane.querySelectorAll('[data-tgdel]').forEach(b => b.onclick = () => { const k = b.dataset.tgdel, v = b.dataset.v, n = tagUse(k, v); if (n && !b.dataset.c) { b.dataset.c = 1; b.textContent = `${n}컷에서도 빠짐 — 삭제?`; b.classList.add('confirm'); return; } tagDelCat(k, v); renderLibPane(); });
  const tgAdd = k => { const inp = pane.querySelector(`[data-tgin="${k}"]`); if (tagAddCat(k, inp.value)) { renderLibPane(); toast(k === 'cast' ? '등장인물을 추가했습니다' : '의상을 추가했습니다', 1500); } };
  pane.querySelectorAll('[data-tgnew]').forEach(b => b.onclick = () => tgAdd(b.dataset.tgnew));
  pane.querySelectorAll('[data-tgin]').forEach(i => i.onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter') tgAdd(i.dataset.tgin); });
  pane.querySelectorAll('[data-cch]').forEach(b => b.onclick = () => setCharColor(b.dataset.ccn, b.dataset.cch));
  pane.querySelectorAll('[data-ccc]').forEach(i => i.onchange = () => setCharColor(i.dataset.ccc, i.value));
  pane.querySelectorAll('[data-ccr]').forEach(b => b.onclick = () => setCharColor(b.dataset.ccr, null));
}
let libSel = null;
// 레퍼런스 빼기: 컷 · 생성 단위에서도 빠짐 (이미지 파일은 폴더에 남음) — Ctrl+Z로 되돌리기
function delRef(k) {
  const r = P.refs[k]; if (!r || refsGuard()) return; histBefore(`레퍼런스 빼기 (${r.name})`);
  delete P.refs[k]; for (const c of C()) { c.refs = (c.refs || []).filter(x => x !== k); if (c.plan === k) c.plan = ''; } for (const u of P.units) { u.extraRefs = (u.extraRefs || []).filter(x => x !== k); if (Array.isArray(u.excludeRefs)) u.excludeRefs = u.excludeRefs.filter(x => x !== k); }
  if (libSel === k) libSel = null; touch(); if (tab === 'lib') renderLibPane(); renderTimeline(); toast(`‘${r.name}’ 레퍼런스를 뺐습니다 (Ctrl+Z로 되돌리기)`, 2500);
}
function renderLibPane() {
  const pane = $('pane-lib');
  const GSUB = { 캐릭터: '인물의 얼굴·옷차림', 배경: '장소 사진 · 배치도(평면도)', 소품: '장면에 나오는 물건' };
  pane.innerHTML = `<div class="pintro libhead"><b>레퍼런스</b><span>등장인물 · 의상 · 레퍼런스 이미지</span><span class="spacer"></span>${lockBtnHtml(refsLocked(), 'data-rlock', '레퍼런스')}</div>` + peopleHtml() + `<div class="pintro"><b>레퍼런스 이미지</b><span>캐릭터 시트 · 배경 · 소품 이미지를 모아 두면 컷과 생성 단위에서 골라 씁니다. 이름은 생성 패키지의 파일 이름이 됩니다.</span></div>` + GROUPS.map(g => { const ks = Object.keys(P.refs).filter(k => P.refs[k].group === g); return `<section class="panel" data-refg="${g}"><h3>${g} <span class="cnt">${ks.length}</span><span class="spacer"></span><button class="btn sm" type="button" data-addref="${g}">＋ 이미지 추가</button></h3>${GSUB[g] ? psub(GSUB[g]) : ''}${ks.length ? '' : '<div class="pempty">아직 없습니다 — ‘＋ 이미지 추가’를 누르거나 이미지를 여기로 끌어다 놓으세요</div>'}
    <div class="refs" style="grid-template-columns:repeat(auto-fill,minmax(150px,1fr))">${ks.map(k => `<div class="ref${libSel === k ? ' sel' : ''}" data-rk="${k}"><img src="${urlOf(P.refs[k].file)}" alt="" loading="lazy" data-view="${k}" title="누르면 고르기 (Delete: 빼기) · 두 번 누르면 크게 보기"><span><input class="mono" data-rename="${k}" value="${esc(P.refs[k].name)}" style="width:100%;background:none;border:0;color:var(--fg);font-family:var(--f-body);font-size:12px"></span><span class="note refuse">${usedBy(k) ? `컷 ${usedBy(k)}개에서 사용` : '아직 안 씀'}<button class="btn sm danger" type="button" data-delref="${k}" title="이 레퍼런스 빼기 (쓰던 컷에서도 빠짐)">✕</button></span></div>`).join('')}</div></section>`; }).join('') + '<p class="note" style="padding:0 4px">넣은 이미지는 프로젝트의 ‘레퍼런스’ 폴더로 복사됩니다. 이름 칸을 눌러 바로 고칠 수 있습니다.</p>';
  bindPeople(pane);
  pane.querySelector('[data-rlock]').onclick = () => toggleLockP('lockRefs', '레퍼런스');
  pane.classList.toggle('reflocked', refsLocked());
  if (refsLocked()) pane.querySelectorAll('input, button, select, textarea').forEach(el => { if (el.matches('[data-rlock]')) return; if (el.matches('input:not([type]), input[type="text"]')) el.readOnly = true; else el.disabled = true; el.title = '레퍼런스가 잠겨 있습니다'; });
  pane.querySelectorAll('[data-view]').forEach(i => i.ondblclick = () => openImg(i.dataset.view));
  pane.querySelectorAll('.ref[data-rk]').forEach(r => r.addEventListener('click', e => { if (e.target.closest('input,button')) return; libSel = r.dataset.rk; pane.querySelectorAll('.ref[data-rk]').forEach(x => x.classList.toggle('sel', x.dataset.rk === libSel)); }));
  pane.querySelectorAll('[data-rename]').forEach(inp => inp.onchange = () => { P.refs[inp.dataset.rename].name = inp.value.trim() || P.refs[inp.dataset.rename].name; touch(); });
  pane.querySelectorAll('[data-addref]').forEach(b => b.onclick = async () => { const got = await api.addRef(b.dataset.addref); for (const r of got) { let k = 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5); P.refs[k] = { group: b.dataset.addref, name: r.name, file: r.file }; } if (got.length) { touch(); renderLibPane(); toast(got.length + '개 추가했습니다'); } });
  pane.querySelectorAll('[data-delref]').forEach(b => b.onclick = () => delRef(b.dataset.delref));
}

/* ---------- settings pane ---------- */
// 색을 정할 수 있는 이름: 등장인물 + 대사에만 나오는 이름(내레이션, 행인 …)
/* 등장·시트(의상) 태그 — 설정 탭에서 목록 관리, 시나리오 편집에서 고르기 */
const costumeLines = c => String(c.costume || '').split('\n').map(x => x.trim()).filter(Boolean);
const costumeWho = l => charNames0().find(x => l.includes(x));
const charNames0 = () => { const o = []; for (const c of C()) for (const n of c.cast || []) if (n && n !== '-' && n !== '—' && !o.includes(n)) o.push(n); return o; };
// 장소 목록: 저장해 둔 장소(P.tags.loc) + 다른 컷에 쓴 장소
function locCat() { const out = [...((P.tags && P.tags.loc) || [])]; for (const c of C()) { const x = String(c.loc || '').trim(); if (x && !out.includes(x)) out.push(x); } return out; }
function locMenu(c, btn) { const r = btn.getBoundingClientRect(), cur = String(c.loc || '').trim(), saved = (P.tags && P.tags.loc) || [], all = locCat();
  const set = v => { histBefore(`${c.id} 장소: ${v || '비움'}`); c.loc = v; mksCache = null; touch(); renderCutPane(); };
  const save = (v, on) => { histBefore(`장소 목록 ${on ? '추가' : '빼기'}: ${v}`); P.tags = { ...(P.tags || {}), loc: on ? [...saved, v] : saved.filter(x => x !== v) }; touch(); renderCutPane(); toast(on ? `‘${v}’를 장소 목록에 저장했습니다` : `‘${v}’를 장소 목록에서 뺐습니다`, 2000); };
  openMenu(r.left, r.bottom + 4, '장소 고르기', [...(all.length ? all.map(v => ({ label: (v === cur ? '✓ ' : '') + v + (saved.includes(v) ? '' : '  (목록에 저장 안 됨)'), fn: () => set(v) })) : [{ label: '아직 장소가 없습니다 — 칸에 적고 아래 ‘목록에 저장’', dis: 1 }]),
    { sep: 1 }, ...(cur && !saved.includes(cur) ? [{ label: `＋ ‘${cur}’ 장소 목록에 저장`, fn: () => save(cur, true) }] : []), ...(cur && saved.includes(cur) ? [{ label: `‘${cur}’ 장소 목록에서 빼기`, fn: () => save(cur, false) }] : []), ...(cur ? [{ label: '이 컷 장소 비우기', fn: () => set('') }] : [])]); }
function tagCat(kind) { const T = (P.tags && P.tags[kind]) || [], out = [...T]; for (const c of C()) for (const v of kind === 'cast' ? (c.cast || []) : costumeLines(c)) { const x = String(v).trim(); if (x && x !== '-' && x !== '—' && !out.includes(x)) out.push(x); } return out; }
function tagUse(kind, v) { return C().filter(c => kind === 'cast' ? (c.cast || []).includes(v) : costumeLines(c).includes(v)).length; }
function tagToggle(c, kind, v, on) {
  histBefore(`${c.id} ${kind === 'cast' ? '등장' : '시트'} ${on ? '추가' : '빼기'}: ${v}`);
  if (kind === 'cast') { const a = (c.cast || []).filter(x => x !== v); if (on) a.push(v); c.cast = a; }
  else { const a = costumeLines(c).filter(x => x !== v); if (on) a.push(v); c.costume = a.join('\n'); }
  mksCache = null; touch(); renderCutPane(); if (tab === 'lib') renderLibPane();
}
function tagAddCat(kind, v) { v = String(v || '').trim(); if (!v) return false; if (tagCat(kind).includes(v)) { toast('이미 있는 태그입니다', 1800); return false; } histBefore(`${kind === 'cast' ? '등장' : '시트'} 태그 추가: ${v}`); P.tags = { cast: [], costume: [], ...(P.tags || {}) }; P.tags[kind] = [...P.tags[kind], v]; touch(); return true; }
function tagDelCat(kind, v) { const n = tagUse(kind, v); histBefore(`${kind === 'cast' ? '등장' : '시트'} 태그 삭제: ${v}`); P.tags = { cast: [], costume: [], ...(P.tags || {}) }; P.tags[kind] = P.tags[kind].filter(x => x !== v);
  for (const c of C()) { if (kind === 'cast') c.cast = (c.cast || []).filter(x => x !== v); else if (costumeLines(c).includes(v)) c.costume = costumeLines(c).filter(x => x !== v).join('\n'); }
  mksCache = null; touch(); if (tab === 'cut') renderCutPane(); toast(`‘${v}’ 태그를 지웠습니다${n ? ` — ${n}개 컷에서 빠짐` : ''} (Ctrl+Z로 되돌리기)`, 3500); }
function tagChip(kind, v, edit) { const n = kind === 'cast' ? v : costumeWho(v), col = whoColor(n || v); return `<span class="chip tchip"${n ? ` data-who="${esc(n)}"` : ''} data-tgk="${kind}" data-tgv="${esc(v)}" style="color:${col};border-color:${col}"${edit ? ` title="우클릭: 이 컷에서 빼기"` : ''}>${kind === 'cast' ? `<i class="dot" style="background:${col}"></i>` : ''}${esc(v)}</span>`; }
function tagEditor(c, kind) { const vals = kind === 'cast' ? (c.cast || []) : costumeLines(c); return `<div class="tagedit" data-tgk="${kind}">${vals.map(v => tagChip(kind, v, true)).join('')}<button class="btn sm tagadd" type="button" data-tgadd="${kind}" title="목록에서 고르기 · 새 태그 추가">＋</button></div>`; }
function tagMenu(c, kind, btn) {
  const r = btn.getBoundingClientRect(), have = kind === 'cast' ? (c.cast || []) : costumeLines(c), cat = tagCat(kind);
  openMenu(r.left, r.bottom + 4, kind === 'cast' ? '등장 — 눌러서 넣기/빼기' : '시트(의상) — 눌러서 넣기/빼기', [
    ...cat.map(v => ({ label: v, on: have.includes(v), dot: whoColor(kind === 'cast' ? v : costumeWho(v) || v), fn: () => tagToggle(c, kind, v, !have.includes(v)) })),
    ...(cat.length ? [{ sep: 1 }] : []),
    { label: '＋ 새 태그 추가…', fn: () => { const box = btn.closest('.tagedit'); if (box.querySelector('.tagnew')) return; btn.insertAdjacentHTML('beforebegin', `<input class="tagnew" placeholder="${kind === 'cast' ? '이름' : '예: 홍길동 교복'} 입력 후 Enter">`); const inp = box.querySelector('.tagnew'); inp.focus();
      inp.onkeydown = e => { e.stopPropagation(); if (e.key === 'Escape') inp.remove(); if (e.key === 'Enter') { const v = inp.value.trim(); if (!v) return; if (!tagCat(kind).includes(v)) tagAddCat(kind, v); tagToggle(c, kind, v, true); } }; inp.onblur = () => setTimeout(() => inp.isConnected && inp.remove(), 150); } },
  ]);
}
function charNames() { const out = MKS().slice(1).map(x => x[1]); for (const n of (P.tags && P.tags.cast) || []) if (n && !out.some(o => nk(o) === nk(n))) out.push(n); for (const d of P.dlg || []) { const w = String(d.who || '').trim(); if (w && !out.some(o => nk(o) === nk(w))) out.push(w); } return out; }
function setCharColor(name, hx) { const n = nk(name); histBefore(`${name} 색 바꾸기`); P.charColors = { ...(P.charColors || {}) }; if (hx) P.charColors[n] = hx.toUpperCase(); else delete P.charColors[n]; mksCache = null; touch(); refreshColors(); }
let modelDetOpen = false, addKind = null;
function renderSetPane() {
  const pane = $('pane-set');
  pane.innerHTML = `<section class="panel"><h3>프로젝트</h3>${psub('이 브라우저 안에만 저장됩니다. 중요한 작업은 ZIP으로 받아 두세요.')}
    <div class="row" style="margin-bottom:6px;flex-wrap:wrap;gap:6px" id="sArRow"><span class="note" style="white-space:nowrap">화면 비율</span>${ARS.map(a => `<button type="button" class="btn sm${a === arOf() ? ' primary' : ''}" data-ar="${a[0]}" title="${a[1]}×${a[2]} · ${a[3]}">${a[0]}</button>`).join('')}<span class="note">모니터 · 생성 패키지 프리비즈 영상(${arOf()[1]}×${arOf()[2]}) · 프리미어 시퀀스</span></div>
    <div class="row" style="margin-bottom:6px;flex-wrap:wrap;gap:6px" id="sResRow"><span class="note" style="white-space:nowrap">해상도</span>${RES.map(r => `<button type="button" class="btn sm${r === resOf() ? ' primary' : ''}" data-res="${r[0]}">${r[1]} <span class="note">${r[2]}p</span></button>`).join('')}<span class="note">프리미어 시퀀스 ${arPx()[0]}×${arPx()[1]} — 생성 패키지의 프리비즈 영상은 생성 모델에 넣는 참조라 1080 기준 그대로</span></div>
    ${P.sampleRev == null ? `<div class="row" style="margin-bottom:6px"><label class="ck"><input type="checkbox" id="sAutoNum"${numOn() ? ' checked' : ''}> 컷 · 씬 번호 자동 매기기 <span class="note">— 컷을 지우거나 옮기면 S01_C0010, C0020…으로 다시 매김</span></label></div>` : ''}
    <div class="row" style="margin-bottom:6px"><label class="note" for="sProjName" style="white-space:nowrap">프로젝트 이름</label><input class="tgin" id="sProjName" value="${esc(projName())}"><button class="btn sm primary" type="button" id="sRename">이름 바꾸기</button></div>
    <p class="note" style="margin:0 0 8px" id="sWebUse">저장 공간 확인 중…</p><div class="row" id="sOutRow" style="flex-wrap:wrap;gap:6px;margin-bottom:6px"></div><div class="row"><button class="btn sm" type="button" id="sOpen">프로젝트 ZIP으로 받기</button><button class="btn sm" type="button" id="sChange">프로젝트 목록 · 새 프로젝트</button></div>
    ${phint('파일은 서버로 올라가지 않습니다. 브라우저의 사이트 데이터를 지우면 프로젝트도 함께 지워지니, 다른 컴퓨터로 옮기거나 보관할 때는 ‘프로젝트 ZIP으로 받기’를 쓰세요.')}</section>
  <section class="panel"><h3>3D 프리비즈</h3>${psub('한 편으로 만든 프리비즈를 컷마다 구간으로 나눠 쓰거나, 컷마다 따로 만든 영상 · 이미지를 넣을 수 있습니다.')}<p class="mono" style="margin:0 0 8px;word-break:break-all">${P.previs ? '전체 프리비즈: ' + esc(P.previs) : '전체 프리비즈: 없음'} ${P.previs && !INFO.previsUrl ? '<span class="bad">— 파일이 없습니다</span>' : ''}${C().some(c => c.src || c.still) ? ` · 컷마다 넣은 영상 ${C().filter(c => c.src).length}개 · 이미지 ${C().filter(c => c.still).length}개` : ''}</p>
    <div class="row"><button class="btn sm" type="button" id="sPrevis">3D 프리비즈 파일 고르기</button><button class="btn sm" type="button" id="sAutoSplit" title="3D 프리비즈 줄의 모든 영상에서 장면이 바뀌는 곳마다 컷을 나눕니다 (타임라인에 끌어 넣은 영상도 포함 · 컷 하나만은 그 클립 우클릭)">컷 자동 나누기</button><button class="btn sm" type="button" id="sFitCuts" title="컷 목록을 먼저 만든 뒤 통째 3D 프리비즈를 넣었을 때: 장면이 바뀌는 곳으로 나눈 조각을 지금 컷에 순서대로 하나씩 넣습니다 (컷 정보는 그대로, 길이만 맞춤)">기존 컷에 장면대로 넣기</button></div>
    ${phint('<ul><li>전체 프리비즈만 다른 파일로 바꾸면 컷 구간은 그대로 남습니다. 왼쪽 3D 프리비즈 화면에 영상을 끌어다 놓아도 바뀝니다.</li><li>타임라인 ‘3D 프리비즈’ 줄에 영상 · 이미지를 놓으면 놓은 컷부터 한 컷에 한 파일씩 들어갑니다 (영상 하나면 ‘이 컷에 넣기 / 프리비즈 전체로’를 물어봄).</li></ul>')}</section>
  <section class="panel" id="sModels"><h3>생성형 AI 모델</h3>${psub('눌러서 켜고 끕니다. 켠 모델만 생성 단위에서 고를 수 있습니다.')}
    ${[['video', '영상 모델']].map(([kind, lab]) => `<div class="mrow"><span class="mlab">${lab}</span>${Object.entries(P.presets).filter(([, p]) => kindOf(p) === kind).map(([k, p]) => `<button type="button" class="mchip tog${p.off ? '' : ' on'}" data-mon="${k}" title="${esc(p.note || '')}">${p.custom ? '★ ' : ''}${esc(p.name)}<small>${p.off ? '꺼짐' : '켜짐'} · ${esc(lenTxt(p))}</small></button>`).join('')}<button type="button" class="mchip madd" data-addm="${kind}">＋ 직접 추가<small>${kind === 'video' ? '영상 모델' : '이미지 모델'}</small></button></div>${addKind === kind ? `<div class="maddf"><input id="maName" placeholder="모델 이름 (예: ${kind === 'video' ? 'Runway Gen-4.5' : 'Midjourney V8'})">${kind === 'video' ? '<label>최소<input id="maMin" type="number" value="4" min="0.5" step="0.5">초</label><label>최대<input id="maMax" type="number" value="10" min="1" step="0.5">초</label>' : ''}<label>참조 이미지<input id="maImg" type="number" value="${kind === 'video' ? 4 : 10}" min="0">장</label><button class="btn sm primary" type="button" id="maOk">추가하고 저장</button><button class="btn sm" type="button" id="maNo">취소</button></div>` : ''}`).join('')}
    <p class="note" style="margin:8px 0 0">목록에 없는 모델은 ‘＋ 직접 추가’ — 이 브라우저에 저장되어 다음 프로젝트에도 나옵니다.</p>
    <div class="pblock"><div class="pbh">프롬프트 속 참조 표기 <span class="note">— 지금: ${esc(refTag('img', 1))} · ${esc(refTag('vid', 1))}</span></div>
    <div class="row" style="margin-bottom:4px;flex-wrap:wrap;gap:6px"><input class="tgin" id="sRefImg" style="width:120px" value="${esc(refFmt().img)}" title="이미지 표기 — {n} 자리에 번호"><input class="tgin" id="sRefVid" style="width:120px" value="${esc(refFmt().vid)}" title="영상 표기 — {n} 자리에 번호"><button class="btn sm" type="button" data-reffmt="image {n}|video {n}">기본 (image 1)</button><button class="btn sm" type="button" data-reffmt="@Image{n}|@Video{n}">@ 태그 (@Image1)</button></div>
    ${phint('쓰는 도구의 규칙에 맞게 고르세요. 자동 프롬프트와 설정값_프롬프트.txt에 이 표기로 들어갑니다 ({n} 자리에 번호). 파일 이름은 늘 번호만 붙습니다 (01_홍길동_교복.jpg).')}</div>
    <details class="mdet"${modelDetOpen ? ' open' : ''}><summary>모델별 이름 · 제한 값 고치기 (길이 · 참조 개수)</summary>
    ${Object.entries(P.presets).filter(([, p]) => !isImg(p)).map(([k, p]) => { const img = isImg(p); return `<div class="form" style="margin-top:8px;padding-top:8px;border-top:1px solid var(--line)">
      <label class="f half">이름 <span class="note">${img ? '이미지 모델' : '영상 모델'}${p.off ? ' · 꺼짐' : ''}</span><input data-pk="${k}" data-pf="name" value="${esc(p.name)}"></label>
      ${img ? '' : `<label class="f">최소(초)<input type="number" data-pk="${k}" data-pf="minSec" value="${p.minSec}"></label>
      <label class="f">최대(초)<input type="number" data-pk="${k}" data-pf="maxSec" value="${p.maxSec}"></label>
      <label class="f">고정 길이(쉼표)<input data-pk="${k}" data-pf="fixed" value="${(p.fixed || []).join(', ')}"></label>`}
      <label class="f">참조 이미지 최대<input type="number" data-pk="${k}" data-pf="maxImages" value="${p.maxImages}"></label>
      ${img ? '' : `<label class="f">참조 영상 최대<input type="number" data-pk="${k}" data-pf="maxVideos" value="${p.maxVideos}"></label>
      <label class="f">참조 오디오 최대<input type="number" data-pk="${k}" data-pf="maxAudio" value="${p.maxAudio}"></label>`}
      <label class="f full">메모<input data-pk="${k}" data-pf="note" value="${esc(p.note || '')}"></label>${p.custom ? `<div class="row"><span class="note">★ 직접 추가한 모델 — 이 브라우저에 저장되어 새 프로젝트에도 나옴</span><button class="btn sm danger" type="button" data-mdel="${k}">이 모델 지우기</button></div>` : ''}</div>`; }).join('')}
    </details>
  </section>
  <section class="panel"><h3>앱 정보</h3><p class="mono" style="margin:0 0 8px">제작보드 ${esc(INFO.version || '')}</p>
    ${psub('접속할 때마다 최신 버전이 됩니다. 파일 하나 500MB(1080p 영상 약 4~8분 · 4K 약 1분 30초) · 프로젝트 하나 2GB까지 넣을 수 있습니다. 형식은 영상 mp4·mov·m4v·webm (H.264 mp4 권장) · 이미지 png·jpg·webp · 소리 mp3·wav·m4a — 재생이나 내보내기가 안 되는 형식(ProRes·AV1·AVI·WMV 등)은 넣을 때 막습니다.')}
    <div class="row"><button class="btn sm" type="button" id="sLog">오류 기록 보기</button><span class="note" id="sLogMsg">이상하게 동작했다면 받은 app_errors.log를 함께 보내 주세요</span></div></section>
`;
  $('sOpen').onclick = () => api.open('');
  renderOutRow();
  const doRename = async () => { const nm = $('sProjName').value.trim(); if (!nm || nm === projName()) return; await saveNow();
    // 영상·소리 파일을 놓아야 폴더 이름을 바꿀 수 있음
    pvLoad(''); gv.removeAttribute('src'); delete gv.dataset.file; gv.load(); for (const [, el] of AUD) { el.pause(); el.removeAttribute('src'); el.load(); } AUD.clear(); gvUnit = undefined;
    toast('이름을 바꾸는 중…', 10000);
    try { const r = await api.renameProject(nm); INFO = r; P = r.data; P.title = projName(); touch(true); boot2(); setTab('set'); toast(`프로젝트 이름을 ‘${projName()}’(으)로 바꿨습니다`, 3500); }
    catch (e) { pvLoad(INFO.previsUrl); applyVideo(true); toast('바꾸지 못했습니다: ' + e.message, 7000); } };
  const setRef = (img, vid) => { P.refFmt = { img: img.includes('{n}') ? img : img + '{n}', vid: vid.includes('{n}') ? vid : vid + '{n}' }; touch(true); renderSetPane(); toast(`참조 표기: ${refTag('img', 1)} · ${refTag('vid', 1)}`); };
  for (const id of ['sRefImg', 'sRefVid']) { $(id).onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter') e.target.blur(); }; $(id).onchange = () => setRef($('sRefImg').value.trim() || REF_FMT0.img, $('sRefVid').value.trim() || REF_FMT0.vid); }
  pane.querySelectorAll('[data-reffmt]').forEach(b => b.onclick = () => { const [i, v] = b.dataset.reffmt.split('|'); setRef(i, v); });
  $('sRename').onclick = doRename; $('sProjName').onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter') doRename(); };
  $('sLog').onclick = async () => { const r = await api.openLog(); $('sLogMsg').textContent = r === 'none' ? '기록된 오류가 없습니다' : ''; };
  $('sChange').onclick = async () => { const r = await api.changeDir(); if (r) { INFO = r; P = r.data; boot2(); } };
  pane.querySelectorAll('[data-ar]').forEach(b => b.onclick = () => setAR(b.dataset.ar));
  if ($('sAutoNum')) $('sAutoNum').onchange = e => { histBefore(e.target.checked ? '번호 자동 매기기 켜기' : '번호 자동 매기기 끄기'); if (e.target.checked) delete P.autoNum; else P.autoNum = false; touch(); toast(e.target.checked ? '컷 · 씬 번호를 자동으로 매깁니다 (Ctrl+Z로 되돌리기)' : '번호 자동 매기기를 껐습니다 — 지금 번호가 그대로 남습니다'); };
  pane.querySelectorAll('[data-res]').forEach(b => b.onclick = () => { const k = b.dataset.res, before = P.res; if ((before || 'hd') === k) return; const put = v => { if (v && v !== 'hd') P.res = v; else delete P.res; renderSetPane(); }; histBefore('해상도 바꾸기', null, { undo: () => put(before), redo: () => put(k) }); put(k); touch(true); toast(`해상도 ${resOf()[1]} — 프리미어 시퀀스 ${arPx()[0]}×${arPx()[1]}`, 2500); });
  $('sAutoSplit').onclick = () => autoSplitCuts(C().map((c, i) => i));
  $('sFitCuts').onclick = () => fitPrevisToCuts();
  $('sPrevis').onclick = async () => { toast('복사하는 중…', 10000); const r = await api.choosePrevis(); if (!r) { $('toast').hidden = true; return; } setPrevisUndoable(r); toast('3D 프리비즈를 연결했습니다 (Ctrl+Z로 되돌리기)'); };
  pane.querySelectorAll('[data-pk]').forEach(inp => inp.onchange = () => { const p = P.presets[inp.dataset.pk], f = inp.dataset.pf; let v = inp.value; if (f === 'fixed') v = v.split(/[,\s]+/).map(Number).filter(n => n > 0); else if (f !== 'name' && f !== 'note') v = +v; p[f] = v; touch(); renderTimeline(); if (p.custom && api.saveMyModel) api.saveMyModel(inp.dataset.pk, p); });
  pane.querySelectorAll('[data-addm]').forEach(bt => bt.onclick = () => { addKind = addKind === bt.dataset.addm ? null : bt.dataset.addm; renderSetPane(); if ($('maName')) $('maName').focus(); });
  if ($('maNo')) $('maNo').onclick = () => { addKind = null; renderSetPane(); };
  if ($('maName')) $('maName').onkeydown = e => { if (e.key === 'Enter') $('maOk').click(); };
  if ($('maOk')) $('maOk').onclick = async () => {
    const name = $('maName').value.trim(); if (!name) { $('maName').focus(); return toast('모델 이름을 적어 주세요'); }
    if (Object.values(P.presets).some(p => p.name === name)) return toast('같은 이름의 모델이 이미 있습니다');
    const img = addKind === 'image', mn = Math.max(0.5, +($('maMin') || {}).value || 4), mx = Math.max(mn, +($('maMax') || {}).value || 10);
    const k = 'my_' + Date.now().toString(36), p = img ? { kind: 'image', name, minSec: 0, maxSec: 0, fixed: [], maxImages: Math.max(0, +$('maImg').value || 0), maxVideos: 0, maxAudio: 0, note: '직접 추가한 모델', custom: true } : { kind: 'video', name, minSec: mn, maxSec: mx, fixed: [], maxImages: Math.max(0, +$('maImg').value || 0), maxVideos: 0, maxAudio: 0, note: '직접 추가한 모델', custom: true };
    histBefore(name + ' 모델 추가', null, myModelFx(k, null, p)); P.presets[k] = p; addKind = null; touch(); renderSetPane(); syncToolSel();
    try { if (api.saveMyModel) await api.saveMyModel(k, p); toast(name + ' — 추가하고 저장했습니다 (다음 프로젝트에도 나옵니다)', 3500); } catch { toast(name + ' — 이 프로젝트에 추가했습니다'); }
  };
  pane.querySelectorAll('[data-mdel]').forEach(bt => bt.onclick = async () => { const k = bt.dataset.mdel, p = P.presets[k]; const n = P.units.filter(u => u.tool === k).length; if (n) return toast(`${p.name}을(를) 쓰는 생성 단위가 ${n}개 있습니다 — 먼저 다른 모델로 바꿔 주세요`, 3500); if (!bt.dataset.c) { bt.dataset.c = 1; bt.textContent = '정말 지우기 (새 프로젝트에도 더는 안 나옴)'; return; } histBefore(p.name + ' 모델 지우기', null, myModelFx(k, p, null)); delete P.presets[k]; touch(); renderSetPane(); syncToolSel(); if (api.saveMyModel) await api.saveMyModel(k, null); toast(p.name + ' 모델을 지웠습니다'); });
  pane.querySelectorAll('[data-mon]').forEach(bt => bt.onclick = () => { const p = P.presets[bt.dataset.mon]; if (!p.off && Object.values(P.presets).filter(x => !x.off).length < 2) return toast('모델은 하나 이상 켜 두어야 합니다'); if (p.off) delete p.off; else p.off = true; touch(); const y = $('sModels') && $('sModels').getBoundingClientRect().top; renderSetPane(); syncToolSel(); renderTimeline(); if (tab === 'unit') renderUnitPane(); void y; });
  { const d = pane.querySelector('.mdet'); if (d) d.ontoggle = () => { modelDetOpen = d.open; }; }
}

/* ---------- lightbox / picker ---------- */
function openImg(k) { const r = P.refs[k]; $('lbT').textContent = r.name + '  ·  ' + r.file; $('lbB').innerHTML = `<img src="${urlOf(r.file)}" alt="">`; $('lb').hidden = false; }
function closeLb() { $('lb').hidden = true; if (pickerDone) { const f = pickerDone; pickerDone = null; f(); } }
$('lbX').onclick = closeLb;
let pickerDone = null;
function openPicker(list, onDone) {
  const sel = new Set(list);
  $('lbT').textContent = '레퍼런스 고르기 — 누르면 넣기·빼기, 다 고르면 닫기';
  $('lbB').innerHTML = `<div class="lib">${GROUPS.map(g => `<h4>${g}</h4>` + Object.keys(P.refs).filter(k => P.refs[k].group === g).map(k => `<button class="ref${sel.has(k) ? ' on' : ''}" type="button" data-pick="${k}"><img src="${urlOf(P.refs[k].file)}" alt="" loading="lazy"><i class="ck">${sel.has(k) ? '✓' : ''}</i><span>${esc(P.refs[k].name)}</span></button>`).join('')).join('')}</div>`;
  $('lbB').querySelectorAll('[data-pick]').forEach(b => b.onclick = () => { const k = b.dataset.pick; sel.has(k) ? sel.delete(k) : sel.add(k); b.classList.toggle('on', sel.has(k)); b.querySelector('.ck').textContent = sel.has(k) ? '✓' : ''; });
  pickerDone = () => onDone(Object.keys(P.refs).filter(k => sel.has(k)));
  $('lb').hidden = false;
}

/* 소리 파형 (오디오 트랙) */
const WAVES = {}; let waveT = null;
function waveOf(file) { const w = WAVES[file]; if (w === undefined) { WAVES[file] = null; api.audioWave(file).then(r => { WAVES[file] = r || { none: true }; clearTimeout(waveT); waveT = setTimeout(() => { const keep = tlEl.scrollLeft; renderTimeline(); tlEl.scrollLeft = keep; }, 120); }).catch(() => { WAVES[file] = { none: true }; }); return null; } return w; }
/* 영상 소리를 오디오 줄로: 3D 프리비즈 컷 · 연출 레퍼런스 영상의 소리를 A2·A3에 '연결된' 오디오 클립(x.link)으로 둠
   영상을 옮기거나 길이를 바꾸면 소리도 따라가고, 영상을 지우면 소리도 함께 빠짐. 소리 클립만 좌우로 끌면 연결이 풀려 따로 움직임 */
// 같은 줄(연출 레퍼런스 · A1~A3)의 클립끼리 안 겹치게
const occOf = (tr, skip, row) => [...(P.audio || []).filter(y => y.tr === tr && !skip.has(y) && (row == null || (vrefRows().map[y.key] || 0) === row)).map(y => [y.t0, y.t1]),
  ...(tr === 1 ? P.units.filter(u => u.pick && !u.noAudio && !isImgF(u.pick)).flatMap(u => gVis(u).map(p => [p.a, p.b])) : [])].sort((p, q) => p[0] - q[0]);
// 연출 레퍼런스: 겹치는 클립은 줄 안에서 아래 칸으로 나눠 보여 줌 (왼쪽 줄 이름 칸은 하나)
function vrefRows() { const map = {}, ends = []; for (const x of (P.audio || []).filter(y => y.tr === 0).sort((p, q) => p.t0 - q.t0 || (p.key < q.key ? -1 : 1))) { let r = ends.findIndex(e => e <= x.t0 + 1e-4); if (r < 0) { r = ends.length; ends.push(0); } ends[r] = x.t1; map[x.key] = r; } return { map, n: Math.max(1, ends.length) }; }
// 오디오를 [a, a+L]에 놓을 자리: 그 줄이 차 있으면 아래 줄(없으면 새 줄, A8까지), 그래도 없으면 같은 줄의 가장 가까운 빈자리
function placeAud(tr, a, L, skip = new Set()) {
  if (tr === 0) return { tr: 0, t: a };
  const free = k => !isLocked('a' + k) && !occOf(k, skip).some(([p, q]) => a < q - 1e-4 && a + L > p + 1e-4);
  for (let k = tr; k <= AMAX; k++) if (free(k)) return { tr: k, t: a };
  return { tr, t: fitFree(tr, a, L, skip) };
}
function fitFree(tr, a, L, skip = new Set()) { // [a, a+L]이 들어갈 가장 가까운 빈자리
  const occ = occOf(tr, skip), ok = s => s >= -1e-6 && !occ.some(([p, q]) => s < q - 1e-4 && s + L > p + 1e-4);
  if (ok(a)) return a; let best = null; for (const [p, q] of occ) for (const s of [q, p - L]) if (ok(s) && (best == null || Math.abs(s - a) < Math.abs(best - a))) best = s;
  return best ?? Math.max(0, a);
}
function edgeRoom(x) { let lo = 0, hi = Infinity; for (const [p, q] of occOf(x.tr, new Set([x]), x.tr === 0 ? (vrefRows().map[x.key] || 0) : null)) { if (q <= x.t0 + 1e-4) lo = Math.max(lo, q); if (p >= x.t1 - 1e-4) hi = Math.min(hi, p); } return { lo, hi }; }
function linkSpan(x) {
  const L = x.link; if (!L) return null;
  if (L.v) { const v = (P.audio || []).find(y => y.key === L.v && y.tr === 0); if (!v || isImgF(v.file)) return null; return { file: v.file, t0: v.t0, t1: v.t1, in: v.in || 0, dur: v.dur, rate: 1 }; }
  if (L.c) { const i = C().findIndex(c => c.id === L.c); if (i < 0 || !hasSrc(i) || C()[i].still || !ES.length) return null; const f = srcRel(i); if (!f || isImgF(f)) return null;
    const Lc = len(i), sl = srcLen(i), sp = fit(i) === 'speed'; return { file: f, t0: ES[i], t1: ES[i] + (sp ? Lc : Math.min(Lc, sl)), in: C()[i].srcIn, rate: sp ? sl / Lc : 1 }; }
  return null;
}
function syncLinkedAudio() {
  if (!P || !P.audio || !P.audio.some(x => x.link)) return; let gone = false;
  for (const x of P.audio) { if (!x.link) continue; const s = linkSpan(x); if (!s) { x._gone = gone = true; continue; }
    if (x.file !== s.file) { x.file = s.file; x.name = s.file.split('/').pop(); } x.t0 = r4(s.t0); x.t1 = r4(s.t1); x.in = r4(s.in); if (s.dur) x.dur = s.dur;
    if (Math.abs(s.rate - 1) > 1e-3) x.rate = r4(s.rate); else delete x.rate; }
  if (gone) P.audio = P.audio.filter(x => !x._gone);
}
const linkId = l => l.c ? 'c' + l.c : 'v' + l.v;
const hasLinked = l => (P.audio || []).some(x => x.link && linkId(x.link) === linkId(l));
// 모든 영상(또는 고른 것)의 소리를 오디오 줄에 넣기 — 소리가 없는 영상은 건너뜀
const allVideoLinks = () => [...C().map((c, i) => hasSrc(i) && !c.still && srcRel(i) && !isImgF(srcRel(i)) ? { c: c.id } : null), ...(P.audio || []).filter(x => x.tr === 0 && !isImgF(x.file)).map(x => ({ v: x.key }))].filter(Boolean);
async function linkAudioFor(targets, o = {}) {
  const todo = targets.filter(t => !hasLinked(t) && linkSpan({ link: t }));
  if (!todo.length) { if (!o.quiet) toast(targets.length ? '이 영상들의 소리는 이미 오디오 줄에 들어가 있습니다' : '소리를 꺼낼 영상이 없습니다', 3000); return 0; }

  const files = [...new Set(todo.map(t => linkSpan({ link: t }).file))];
  if (!o.quiet && files.length > 1) toast(`영상 ${files.length}개의 소리를 확인하는 중…`, 20000);
  for (const f of files) if (!WAVES[f]) { try { WAVES[f] = (await api.audioWave(f)) || { none: true }; } catch { WAVES[f] = { none: true }; } }
  const pre = snapState(); let n = 0, silent = 0;
  for (const t of todo) { const s = linkSpan({ link: t }); if (!s || hasLinked(t)) continue; if (WAVES[s.file] && WAVES[s.file].none) { silent++; continue; }
    const pl = placeAud(2, s.t0, s.t1 - s.t0); if (pl.t !== s.t0 && Math.abs(pl.t - s.t0) > 1e-3) continue; const tr = pl.tr;
    (P.audio = P.audio || []).push({ key: 'a' + ukey(), tr, file: s.file, name: s.file.split('/').pop(), t0: r4(s.t0), t1: r4(s.t1), in: r4(s.in), dur: s.dur, link: t }); n++; }
  if (!n) { if (!o.quiet) toast(silent ? '소리가 들어 있는 영상이 없습니다' : '넣을 소리가 없습니다', 3000); return 0; }
  syncLinkedAudio(); histBefore(`영상 소리 ${n}개를 오디오 줄에 넣기`, pre); touch();
  const keep = tlEl.scrollLeft; renderTimeline(); tlEl.scrollLeft = keep;
  toast(`영상 소리 ${n}개를 오디오 줄에 넣었습니다 — 영상을 옮기거나 지우면 소리도 따라갑니다 · 소리만 좌우로 끌면 연결이 풀립니다${silent ? ` (소리 없는 영상 ${silent}개는 건너뜀)` : ''} (Ctrl+Z로 되돌리기)`, 4500);
  return n;
}
/* ---------- timeline ---------- */
function renderTimeline() {
  layout(); syncToolSel();
  const W = Math.max(Math.ceil(PEND * pps) + 80, (tlEl.clientWidth || 0) - 170); // 줄이 화면 끝까지 이어져야 빈 곳에 끌어 놓을 수 있음
  const lane = (cls, label, inner, o = {}) => { const t = TRK_OF[cls], lk = t === 'units' ? `<button type="button" class="lk ulk${isLocked(t) ? ' on' : ''}" data-lock="units" aria-pressed="${isLocked(t)}" title="${isLocked(t) ? '묶음 잠금 중: 단위나 그 안의 클립을 끌면 아래 프리비즈 · 연출 레퍼런스 · 생성 영상 · 대사 · 오디오가 함께 움직입니다. 누르면 풀림' : '누르면 묶음 잠금: 생성 단위 아래 클립들이 단위와 함께 움직이게 됩니다. 지금은 클립을 하나씩 자유롭게 옮깁니다'}">${isLocked(t) ? LOCK_ON : LOCK_OFF}<span>${isLocked(t) ? '묶음' : '풀림'}</span></button>` : t ? `<button type="button" class="lk${isLocked(t) ? ' on' : ''}" data-lock="${t}" title="${TRNAME[t]} 줄 ${isLocked(t) ? '잠금 풀기' : '잠그기'}">${isLocked(t) ? LOCK_ON : LOCK_OFF}</button>` : ''; const ey = t && t !== 'a1' && t !== 'a2' && t !== 'a3' ? eyeBtn(t) : ''; return `<div class="trk ${cls}${t && isLocked(t) ? ' locked' : ''}${t && isHidden(t) ? ' hid' : ''}${o.gap ? ' gapT' : ''}"${o.h ? ` style="min-height:${o.h}px"` : ''}><div class="lbl"><span class="lbt">${label}</span>${ey}${lk}</div><div class="lane${o.rh ? ' rows' : ''}" style="width:${W}px${o.rh ? `;--rh:${o.rh}px` : ''}">${inner}</div></div>`; };
  // 눈금: 프레임 단위(24fps). 많이 확대하면 프레임 칸과 타임코드(시:분:초:프레임)가 보임
  const fpx = pps / 24, stepF = [1, 2, 3, 4, 6, 12, 24, 48, 120, 240, 360, 720, 1440].find(f => f * fpx >= 72) || 1440, frameMode = stepF < 24;
  const minorF = fpx >= 5 ? 1 : [2, 3, 4, 6, 12, 24, 48, 120, 240].find(f => f * fpx >= 6 && stepF % f === 0) || stepF;
  const tcLbl = f => { const s = Math.floor(f / 24), fr = f % 24; return frameMode ? `${String(Math.floor(s / 3600)).padStart(2, '0')}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}:${String(fr).padStart(2, '0')}` : s >= 60 ? Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0') : s + 's'; };
  const totF = Math.round(PEND * 24);
  let ticks = `<span class="minor${fpx >= 5 ? ' frames' : ''}" style="--mp:${minorF * fpx}px"></span>`; for (let f = 0; f <= totF; f += stepF) ticks += `<span class="tick${frameMode ? ' tc' : ''}" style="left:${f * fpx}px">${tcLbl(f)}</span>`;
  const blk = (i, cls, html, extra = '', sty = '') => `<button type="button" class="blk ${cls}${i === cur ? ' cur' : ''}" data-i="${i}" style="left:${ES[i] * pps + 1}px;width:${Math.max(3, len(i) * pps - 2)}px;${sty}"${extra}>${html}</button>`;
  const scn = (() => { const runs = []; C().forEach((c, k) => { const r = runs[runs.length - 1]; if (r && r.s === c.scene) r.z = k; else runs.push({ s: c.scene, a: k, z: k }); });
    return runs.map(r => { const s = P.scenes.find(x => x.id === r.s); if (!s) return ''; const a = ES[r.a], z = ES[r.z] + len(r.z); return `<button type="button" class="blk sc" data-sc="${s.id}" style="left:${a * pps + 1}px;width:${Math.max(3, (z - a) * pps - 2)}px"><span class="ln">${s.id} ${esc(s.title)}</span></button>`; }).join(''); })();
  const thumb = i => {
    const c = C()[i], L = len(i), S = srcLen(i), changed = S != null && Math.abs(L - S) >= FR / 2;
    const tk = thumbKey(i); if (tk && !c.still && !thumbs[tk] && srcUrl(i) && !thumbTried.has(tk + srcRel(i))) thumbAsk();
    const img = c.still ? `<img src="${urlOf(c.still)}" alt="">` : thumbs[tk] ? `<img src="${thumbs[tk]}" alt="">` : '';
    let extra = ''; if (changed && fit(i) === 'hold' && L > S) extra = `<span class="hold" style="left:${S / L * 100}%"></span>`;
    const tag = S == null ? (c.still ? ' 이미지' : ' 프리비즈 없음') : !changed ? '' : fit(i) === 'speed' ? ` ×${(S / L).toFixed(2)}` : (L > S ? ' 정지' : ' 자름');
    const bw = Math.max(3, L * pps - 2), tw = img ? Math.min(bw, 96) : 0; // 보여 줄 그림이 없으면 검은 칸 없이
    return blk(i, 'th clip' + (isShell() ? ' shell' : '') + (changed ? ' edited' : '') + (S == null && !c.still ? ' noreel' : '') + (selReel === i ? ' rsel' : '') + (MS.cuts.has(c.id) ? ' msel' : ''), `${img ? `<span class="cth" style="width:${tw}px">${img}</span>` : ''}${extra}${bw > tw + 14 ? `<span class="cnm" style="left:${tw + 5}px">${c.cname ? esc(c.cname) : esc(c.id) + (c.shot ? ' · ' + esc(c.shot) : '')}</span>` : `<span class="cap">${c.id.slice(4)}</span>`}${bw > tw + 50 ? `<span class="dur">${fs2(L)}s${tag}</span>` : ''}`, ` title="${c.id} · ${fs2(L)}초${tag}\n우클릭: 레이블 색 · 줄 잠금"`, `--lc:${labelCut(c)}`) + `<span class="handle" data-h="${i}" style="left:${(ES[i] + L) * pps - 6}px" title="끌어서 길이 조절"></span>`;
  };
  // 생성 단위가 겹치면 대사처럼 줄을 나눔 (생성 영상·A1도 같은 줄)
  const uRow = {}; { const ends = []; [...P.units].sort((x, y) => unitRange(x)[0] - unitRange(y)[0]).forEach(u => { const [a, b] = unitRange(u); let r = ends.findIndex(e => e <= a + 1e-3); if (r < 0) { r = ends.length; ends.push(0); } ends[r] = b; uRow[u.key] = r; }); uRow.n = Math.max(1, ends.length); }
  const UH = 40, GH = 54, AH = 28, rowSt = (u, h) => uRow.n > 1 ? `;top:${3 + uRow[u.key] * h}px;height:${h - 5}px;bottom:auto` : '';
  const units = P.units.map(u => { const [a, b] = unitRange(u); const bad = unitIssues(u).some(x => x[0] === 'bad'); const pr = preset(u); return `<div class="blk un${u.lock ? ' ulocked' : ''}${bad ? ' bad' : ''}${u.id === selUnit ? ' cur' : ''}${MS.units.has(u.key) ? ' msel' : ''}" data-u="${u.id}" style="left:${a * pps + 1}px;width:${Math.max(4, (b - a) * pps - 2)}px;--lc:${labelUnit(u)}${rowSt(u, UH)}" title="${u.id} · ${fs2(b - a)}초${pr ? ' · ' + esc(pr.name) : ''} — 끌기: ${isLocked('units') ? '아래 컷 묶음째 옮기기 (묶음 잠금)' : '생성 단위만 옮기기 (줄 이름의 ‘풀림’을 눌러 묶으면 아래 클립도 함께)'} · 우클릭: 삭제 · 상태 · 레이블 색 · 줄 잠금 · Alt+끌기: 복사"><button type="button" class="unlk${u.lock ? ' on' : ''}" data-ulock="${u.key}" title="${u.lock ? `${u.id} 묶음 잠금 중 — 누르면 풀림` : `${u.id}만 묶음 잠그기 (끌면 아래 컷 묶음째 · 길이 · 삭제 · 자르기 막힘)`}">${u.lock ? LOCK_ON : LOCK_OFF}</button><span class="ln">${isLocked('units') ? `<i class="ulki">${LOCK_ON}</i>` : ''}<b>${u.id}</b> ${esc(pr ? pr.name : '')}</span>${(u.takes || []).length ? `<span class="ln note">테이크 ${u.takes.length}</span>` : ''}<span class="uh l" data-uh="a"></span><span class="uh r" data-uh="b"></span></div>`; }).join('');
  const uEnd = P.units.reduce((m, u) => Math.max(m, unitRange(u)[1]), 0);
  let uAdd = '';
  if (!isLocked('units')) { const past = uEnd >= EDUR - .2, w = Math.max(56, (past ? 8 : Math.min(EDUR - uEnd, 8)) * pps - 4); uAdd = `<button type="button" class="uadd" data-uadd="${uEnd}" style="left:${uEnd * pps + 2}px;width:${w}px" title="${past ? '맨 끝에 빈 컷을 이어 붙이고 그 자리에 생성 단위 추가' : fs2(uEnd) + '초부터 생성 단위 추가'}"><span class="pl">＋</span>${w > 150 ? '<span class="tx">생성 단위 추가</span>' : ''}</button>`;
    if (!P.units.length) uAdd += `<span class="lanehint" style="left:${uEnd * pps + w + 14}px">AI로 한 번에 만들 구간 — ＋를 누르거나 이 줄을 우클릭해 추가, 양 끝을 끌어 길이 조절</span>`; }
  const gen = P.units.map(u => {
    const take = u.pick && (u.takes || []).find(t => t.file === u.pick);
    const [a, b] = take ? takeRange(u) : unitRange(u), L = b - a, st = `left:${a * pps + 1}px;width:${Math.max(4, L * pps - 2)}px${rowSt(u, GH)}`;
    if (take) { const PCS = gPieces(u); if (PCS.length > 1 || PCS[0].gone) { const sdp = strips[take.file]; ensureStrip(take.file);
      return PCS.filter(p => !p.gone).map(p => { const pw = Math.max(4, (p.b - p.a) * pps - 2), ptw = Math.min(pw, 96), ps = gSrcAt(u, p.a), pf = sdp && sdp.frames ? sdp.frames[Math.min(sdp.frames.length - 1, Math.floor(ps / (sdp.step || 1)))] : null;
        return `<button type="button" class="blk gv clip gpc${u.id === selUnit ? ' cur' : ''}${u.id === selTake ? ' tsel' : ''}${MS.gens.has(u.key) ? ' msel' : ''}${GP && GP.k === u.key && GP.i === p.i ? ' gpsel' : ''}" data-u="${u.id}" data-gp="${p.i}" style="left:${p.a * pps + 1}px;width:${pw}px${rowSt(u, GH)};--lc:${labelGen(u)}" title="${esc((take.cname || u.id + ' · ' + take.name) + ` — 조각 ${p.i + 1} (${fs2(p.b - p.a)}초)\n눌러 고르고 Delete: 이 조각만 지우기 (생성 단위는 그대로) · 우클릭: 자른 곳·지운 조각 되돌리기`)}"><span class="cth" style="width:${ptw}px">${pf ? `<img src="${pf}" alt="">` : ''}</span>${pw > ptw + 14 ? `<span class="cnm" style="left:${ptw + 5}px">${esc(take.cname || take.name)}</span>` : ''}</button>`; }).join(''); } }
    if (!take) return `<button type="button" class="blk gempty${u.id === selUnit ? ' cur' : ''}" data-u="${u.id}" style="${st}" title="${u.id} — AI 생성 최종 영상 없음 (영상 · 이미지 파일을 끌어다 놓으면 들어감)">${L * pps > 60 ? u.id + ' 생성 전' : ''}</button>`;
    const sd = strips[take.file]; ensureStrip(take.file);
    const tin = u.tin || 0, dur = sd && sd.duration ? sd.duration - tin : null, bw = Math.max(4, L * pps - 2), tw = Math.min(bw, 96), f0 = sd && sd.frames ? sd.frames[Math.min(sd.frames.length - 1, Math.floor(tin / (sd.step || 1)))] : null;
    let inner = `<span class="cth" style="width:${tw}px">${f0 ? `<img src="${f0}" alt="">` : ''}</span>`;
    if (bw > tw + 14) inner += `<span class="cnm" style="left:${tw + 5}px">${esc(take.cname || take.name)}</span>`;
    const TOL = Math.max(FR * 2, 0.1); // 생성 영상은 0.5초 단위, 컷은 프레임 단위라 0.1초 안쪽 차이는 맞는 것으로 봄
    if (dur != null && dur < L - TOL) inner += `<span class="short" style="left:${dur / L * 100}%" title="생성 영상이 ${fs2(L - dur)}초 짧습니다"></span>`;
    const lab = dur == null ? '' : `${fs2(dur)}s / ${fs2(L)}s` + (dur < L - TOL ? ` · ${fs2(L - dur)}s 부족` : dur > L + TOL ? ` · ${fs2(dur - L)}s 남음` : '');
    return `<button type="button" class="blk gv clip${u.id === selUnit ? ' cur' : ''}${u.id === selTake ? ' tsel' : ''}${MS.gens.has(u.key) ? ' msel' : ''}" data-u="${u.id}" style="${st};--lc:${labelGen(u)}" title="${esc(u.id + ' · ' + take.name + (lab ? ' · ' + lab : '') + '\n끌기: 이 영상만 옮기기 (컷 끝 너머로도) · Ctrl+C/V: 복사·붙여넣기 · 우클릭: 레이블 색 · 줄 잠금')}">${inner}${lab && bw > tw + 180 ? `<span class="dur${dur > L + TOL ? ' over' : ''}">${lab}</span>` : ''}</button>`;
  }).join('');
  const dlgLane = () => {
    const rowEnd = [], items = dlgSorted().map(d => { const [a, b] = dlgRange(d); let r = rowEnd.findIndex(x => x <= a + 1e-3); if (r < 0) { r = rowEnd.length; rowEnd.push(0); } rowEnd[r] = b; return { d, a, b, r }; });
    const nr = Math.max(1, rowEnd.length);
    const html = items.map(({ d, a, b, r }) => { const col = whoColor(d.who), inner = isInner(d.text), txt = inner ? innerText(d.text) : d.text;
      const lcol = labelDlg(d); return `<div class="blk dl${inner ? ' inner' : ''}${d.key === selDlg ? ' cur' : ''}${MS.dlgs.has(d.key) ? ' msel' : ''}" data-dk="${d.key}" style="left:${a * pps + 1}px;width:${Math.max(4, (b - a) * pps - 2)}px;top:${3 + r * 22}px;height:19px;bottom:auto;border-color:${lcol};--lc:${lcol}" title="${esc(d.who + (inner ? ' (속마음)' : '') + ': ' + txt + (dlgTrD(d) && dlgTrD(d).en ? '\nEN: ' + dlgTrD(d).en : '') + '\n' + fs2(a) + '–' + fs2(b) + '초 · ' + fs2(b - a) + '초\n끌기: 옮기기 · 양 끝 끌기: 길이 · Delete: 지우기 · Alt+끌기: 복사')}"><span class="ln"><b style="color:${col}">${esc(d.who)}</b> ${esc(txt)}</span><span class="dh l" data-dh="a"></span><span class="dh r" data-dh="b"></span></div>`; }).join('');
    const lk = `<button type="button" class="lk${isLocked('dlg') ? ' on' : ''}" data-lock="dlg" title="대사 줄 ${isLocked('dlg') ? '잠금 풀기' : '잠그기'}">${isLocked('dlg') ? LOCK_ON : LOCK_OFF}</button>`;
    return `<div class="trk dlgs gapT${isLocked('dlg') ? ' locked' : ''}${isHidden('dlg') ? ' hid' : ''}" style="min-height:${nr * 22 + 6}px"><div class="lbl"><span class="lbt">대사</span>${eyeBtn('dlg')}${lk}</div><div class="lane${nr > 1 ? ' rows' : ''}" style="width:${W}px;--rh:22px">${html || '<span class="lanehint">컷 정보 탭에서 대사를 추가하면 여기 나옵니다 — 끌어서 위치 · 양 끝을 끌어 길이 조절</span>'}</div></div>`;
  };
  const audLane = tr => {
    const tk = 'a' + tr, mu = !!(P.amute && P.amute[tk]), lk = `<button type="button" class="lk${isLocked(tk) ? ' on' : ''}" data-lock="${tk}" title="${TRNAME[tk]} 줄 ${isLocked(tk) ? '잠금 풀기' : '잠그기'}">${isLocked(tk) ? LOCK_ON : LOCK_OFF}</button>`;
    const mb = `<button type="button" class="mute${mu ? ' on' : ''}" data-mute="${tk}" title="${mu ? '소리 켜기' : '소리 끄기 (음소거)'}">M</button>`;
    let html = '';
    if (tr === 1) html = P.units.map(u => { const take = u.pick && (u.takes || []).find(t => t.file === u.pick); if (!take || isImgF(take.file)) return ''; const wv = waveOf(take.file); if (u.noAudio || (wv && wv.none)) return ''; return gVis(u).map(p => { const a = p.a, b = p.b, off = gSrcAt(u, p.a);
      const st = `left:${a * pps + 1}px;width:${Math.max(4, (b - a) * pps - 2)}px;--lc:${labelA1(u)}${uRow.n > 1 ? `;top:${3 + uRow[u.key] * AH}px;height:${AH - 5}px;bottom:auto` : ''}` + (wv && wv.url ? `;--wv:url('${wv.url}');--ws:${(wv.dur || (b - a)) * pps}px;--wo:${-off * pps}px` : '');
      if (u.noAudio || (wv && wv.none)) return ''; // 소리가 없거나 뺀 생성 영상은 오디오 줄에 아무것도 안 둠
      return `<button type="button" class="blk au a1${MS.a1.has(u.key) ? ' msel' : ''}" data-u="${u.id}" style="${st}" title="${esc((take.cname || u.id + ' · ' + take.name) + ' — AI 생성 최종 영상의 소리\nAI 생성 최종 영상과 함께 움직입니다 · Delete: 소리 빼기 · 우클릭: 이름 바꾸기 · 레이블 색')}"><span class="aln">${esc(take.cname || u.id)}</span></button>`; }).join(''); }).join('');
    html += (P.audio || []).filter(x => x.tr === tr).map(x => { const wv = waveOf(x.file);
      const st = `left:${x.t0 * pps + 1}px;width:${Math.max(4, (x.t1 - x.t0) * pps - 2)}px;--lc:${labelAud(x)}` + (wv && wv.url ? `;--wv:url('${wv.url}');--ws:${(wv.dur || x.dur || (x.t1 - x.t0)) / (x.rate || 1) * pps}px;--wo:${-(x.in || 0) / (x.rate || 1) * pps}px` : '');
      return `<div class="blk au${x.link ? ' lnk' : ''}${wv && wv.none ? ' silent' : ''}${MS.auds.has(x.key) ? ' msel' : ''}" data-ak="${x.key}" style="${st}" title="${esc(x.name + '\n' + fs2(x.t0) + '–' + fs2(x.t1) + '초 · ' + fs2(x.t1 - x.t0) + '초' + (x.link ? `\n🔗 ${x.link.c ? x.link.c + ' 3D 프리비즈' : '연출 레퍼런스'} 영상의 소리 — 영상을 옮기면 함께 움직이고, 이 소리만 좌우로 끌면 연결이 풀립니다` : '') + (wv && wv.missing ? '\n파일을 찾을 수 없습니다: ' + x.file : '') + '\n끌기: 옮기기(위아래로 A1~A3) · 양 끝 끌기: 길이 · Ctrl+C/V: 복사·붙여넣기 · Delete: 지우기')}"><span class="ah" data-ah="a"></span><span class="aln">${x.link ? '<i class="lki">🔗</i>' : ''}${esc(x.cname || (x.link ? x.link.c || x.name : x.name))}</span><span class="ah" data-ah="b"></span></div>`; }).join('');
    const multi = tr === 1 && uRow.n > 1;
    return `<div class="trk aud aud${tr}${tr === 1 ? ' gapT' : ''}${isLocked(tk) ? ' locked' : ''}${mu ? ' muted' : ''}"${multi ? ` style="min-height:${uRow.n * AH + 6}px"` : ''}><div class="lbl">${TRNAME[tk]}${mb}${lk}</div><div class="lane${multi ? ' rows' : ''}" style="width:${W}px${multi ? `;--rh:${AH}px` : ''}">${html}${!html ? '<span class="lanehint">오디오 파일(더빙·효과음·BGM)을 여기로 끌어다 놓기</span>' : ''}</div></div>`;
  };
  const VR = vrefRows(), VH = 44, vrow = x => VR.n > 1 ? `;top:${3 + (VR.map[x.key] || 0) * VH}px;height:${VH - 5}px;bottom:auto` : '';
  const vref = (P.audio || []).filter(x => x.tr === 0).map(x => { const sd = strips[x.file]; ensureStrip(x.file);
    const bw = Math.max(4, (x.t1 - x.t0) * pps - 2), tw = Math.min(bw, 96), f0 = sd && sd.frames && sd.frames.length ? sd.frames[Math.min(sd.frames.length - 1, Math.floor((x.in || 0) / (sd.step || 1)))] : null;
    return `<div class="blk au clip vr${MS.auds.has(x.key) ? ' msel' : ''}" data-ak="${x.key}" style="left:${x.t0 * pps + 1}px;width:${bw}px;--lc:${labelAud(x)}${vrow(x)}" title="${esc(x.name + '\n' + fs2(x.t0) + '–' + fs2(x.t1) + '초 · ' + fs2(x.t1 - x.t0) + '초' + (sd && sd.duration == null && !sd.img ? '\n파일을 읽지 못했습니다: ' + x.file : '') + '\n프리비즈가 없는 구간에서는 왼쪽 화면에 이 영상이 나옵니다\n끌기: 옮기기 · 양 끝 끌기: 길이 · Delete: 지우기 · 우클릭: 레이블 색')}"><span class="ah" data-ah="a"></span><span class="cth" style="width:${tw}px">${f0 ? `<img src="${f0}" alt="">` : ''}</span>${bw > tw + 14 ? `<span class="cnm" style="left:${tw + 5}px">${esc(x.cname || x.name)}</span>` : ''}<span class="ah" data-ah="b"></span></div>`; }).join('')
    || '<span class="lanehint">연출 참고 영상 · 이미지를 여기로 끌어다 놓기 — 프리비즈가 없는 구간은 왼쪽 화면에 이 영상 · 이미지가 나옵니다</span>';
  const rows = [
    lane('ruler', '시간', ticks),
    lane('scn', '씬', scn),
    dlgLane(),
    lane('units', '생성 단위', units + uAdd, uRow.n > 1 ? { h: uRow.n * UH + 6, rh: UH } : {}),
    lane('thumbs', '3D 프리비즈', isShell() ? thumb(0) + `<span class="lanehint" style="left:${Math.round(len(0) * pps) + 10}px">3D 프리비즈 영상 · 이미지를 여기로 끌어다 놓기 — 컷마다 따로 만든 영상은 여러 개를 한꺼번에 놓으면 차례로 컷이 됩니다</span>` : C().map((c, i) => thumb(i)).join('')),
    lane('vref', '연출 레퍼런스', vref, VR.n > 1 ? { h: VR.n * VH + 6, rh: VH } : {}),
    lane('gen', 'AI 생성 최종 영상', gen || '<span class="lanehint">AI로 만든 최종 영상(또는 이미지)을 여기로 끌어다 놓기 — 그 자리에 생성 단위가 함께 만들어집니다</span>', uRow.n > 1 ? { h: uRow.n * GH + 6, rh: GH } : {}),
    lane('stl', '상태', P.units.map(u => { const [a, b] = unitRange(u), st = u.status || '대기'; return `<button type="button" class="blk stb su" data-su="${u.id}" style="left:${a * pps + 1}px;width:${Math.max(4, (b - a) * pps - 2)}px;--sc:${STC[st] || 'var(--dim)'}${uRow.n > 1 ? `;top:${3 + uRow[u.key] * 24}px;height:19px;bottom:auto` : ''}" title="${u.id} · ${esc(st)} — 누르면 상태 바꾸기 (이 생성 단위의 컷 전체)"><span class="ln st"><i class="dot"></i><span class="stt">${(b - a) * pps > 90 ? u.id + ' · ' : ''}${esc(st)}</span></span></button>`; }).join('') || '<span class="lanehint">생성 단위를 만들면 단위마다 상태가 여기 나옵니다</span>', { gap: 1, ...(uRow.n > 1 ? { h: uRow.n * 24 + 6, rh: 24 } : {}) }),
    ...Array.from({ length: audN() }, (_, k) => audLane(k + 1)),
  ];
  $('tlInner').innerHTML = rows.join('') + `${snapHitT != null ? `<div class="snapline" id="snapline" style="left:${snapHitT * pps}px"></div>` : ''}<div class="ph${pps / 24 >= 8 ? ' wide' : ''}" id="ph" style="left:${phX()}px;--fw:${pps / 24}px"></div>`;
  paint(); applyHide(); listLater();
}
function markSel() { document.querySelectorAll('#tlInner .trk.thumbs .blk[data-i]').forEach(b => b.classList.toggle('rsel', +b.dataset.i === selReel)); document.querySelectorAll('#tlInner .trk.gen .blk.gv').forEach(b => b.classList.toggle('tsel', b.dataset.u === selTake)); }
function markDlg() { document.querySelectorAll('#tlInner .blk.dl').forEach(b => b.classList.toggle('cur', b.dataset.dk === selDlg)); }
function markTimeline() { document.querySelectorAll('#tlInner .blk[data-i]').forEach(b => b.classList.toggle('cur', +b.dataset.i === cur)); }
function scrollTo(t) { const tl = $('tl'); const x = 104 + t * pps; if (x < tl.scrollLeft + 104 || x > tl.scrollLeft + tl.clientWidth - 40) tl.scrollTo({ left: Math.max(0, x - 200), behavior: 'smooth' }); }
function scrollTimeline() { scrollTo(ES[cur]); }

$('tlInner').addEventListener('click', e => {
  const uad = e.target.closest('[data-uadd]'); if (uad) { if (!tlMoved) addUnitAt(+uad.dataset.uadd); return; }
  const sub = e.target.closest('.trk.stl .blk[data-su]'); if (sub) { const u = P.units.find(x => x.id === sub.dataset.su); if (u) openUnitSt(e.clientX, e.clientY, u); return; }
  const ulb = e.target.closest('[data-ulock]'); if (ulb) { const u = P.units.find(x => x.key === ulb.dataset.ulock); if (u && !tlMoved) toggleULock(u); return; }
  const lkb = e.target.closest('[data-lock]'); if (lkb) { toggleLock(lkb.dataset.lock); return; }
  const eyb = e.target.closest('[data-eye]'); if (eyb) { toggleHide(eyb.dataset.eye); return; }
  const mub = e.target.closest('[data-mute]'); if (mub) { const k = mub.dataset.mute; histBefore(`${TRNAME[k]} ${P.amute && P.amute[k] ? '소리 켜기' : '음소거'}`); P.amute = { ...(P.amute || {}), [k]: !(P.amute && P.amute[k]) }; touch(); const keep = tlEl.scrollLeft; renderTimeline(); tlEl.scrollLeft = keep; applyVideo(true); return; }
  if (e.target.closest('.blk.au')) { const a1 = e.target.closest('.blk.a1[data-u]'); if (a1 && !tlMoved) { const u = P.units.find(x => x.id === a1.dataset.u); if (u) msPick('a1', u.key, e); } return; }
  if (e.target.closest('.handle') || e.target.closest('.uh') || e.target.closest('[data-dk]') || tlMoved) return;
  { const g0 = e.target.closest('.trk.gen .blk.gv[data-u]'), th0 = e.target.closest('.trk.thumbs .blk[data-i]');
    if (g0) { const u = P.units.find(x => x.id === g0.dataset.u); if (u) msPick('gen', u.key, e); }
    else if (th0) msPick('cut', C()[+th0.dataset.i].id, e);
    else if (!e.ctrlKey && !e.shiftKey && !e.metaKey && msSize()) { msClear(); markMS(); }
    if ((g0 || th0) && (e.ctrlKey || e.shiftKey || e.metaKey)) return; }
  if (selDlg && !e.target.closest('.ruler')) { selDlg = null; markDlg(); }
  { const vr = e.target.closest('.trk.vref .blk.au[data-ak]'); selVref = vr ? vr.dataset.ak : null; }
  { const g = e.target.closest('.trk.gen .blk.gv[data-u]'), th = e.target.closest('.trk.thumbs .blk[data-i]'); const nt = g ? g.dataset.u : null, nr = th ? +th.dataset.i : null; if (nt !== selTake || nr !== selReel) { selTake = nt; selReel = nr; markSel(); } }
  const sc = e.target.closest('[data-sc]'); if (sc) { const i = C().findIndex(c => c.scene === sc.dataset.sc); setCut(i, { seek: true, scroll: false }); return; }
  const un = e.target.closest('[data-u]'); if (un) { if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur(); selUnit = un.dataset.u; setTab('unit'); renderTimeline(); return; }
  const b = e.target.closest('.blk[data-i]'); if (b) { if (selUnit) { selUnit = null; syncToolSel(); renderTimeline(); } setCut(+b.dataset.i, { seek: true, scroll: false }); if (tab !== 'cut') setTab('cut'); }
});

/* 끌어다 놓기: 영상 파일을 생성 영상·생성 단위 줄(또는 생성 영상 모니터)에 놓으면 그 단위의 테이크로, 프리비즈 줄(또는 프리비즈 모니터)에 놓으면 3D 프리비즈로 */
const VIDEO_RE = /\.(mp4|mov|m4v|webm)$/i;
const dropFiles = e => { let inner = null; try { inner = jbPaths(e); } catch {} if (Array.isArray(inner) && inner.length) return inner.map(p => ({ p })).filter(x => VIDEO_RE.test(x.p)); return [...(e.dataTransfer?.files || [])].map(f => ({ f, p: api.pathOf ? api.pathOf(f) : f.path })).filter(x => x.p && VIDEO_RE.test(x.p)); };
const IMG_RE = /\.(png|jpe?g|webp)$/i;
const dropImgs = e => { let inner = null; try { inner = jbPaths(e); } catch {} if (Array.isArray(inner) && inner.length) return inner.filter(p => IMG_RE.test(p)); return [...(e.dataTransfer?.files || [])].map(f => api.pathOf ? api.pathOf(f) : f.path).filter(p => p && IMG_RE.test(p)); };
const mediaTrkOf = e => { const t = e.target.closest && e.target.closest('#tl .trk'); return t && /\b(vref|gen|units|thumbs)\b/.test(t.className) ? t : null; };
const dragImgOnly = e => { if (fromMB(e)) return !!(typeof DRAGI !== 'undefined' && DRAGI && DRAGI.items.length && DRAGI.items.every(x => x.kind === 'image')); const it = [...(e.dataTransfer?.items || [])].filter(x => x.kind === 'file'); return it.length > 0 && it.every(x => /^image\//.test(x.type)); };
// 이미지를 놓을 자리: 타임라인(그 시간의 컷) · 컷 정보 탭(지금 컷) · 레퍼런스 탭(컷 없이)
function imgTarget(e) {
  if (e.target.closest('#pane-lib')) { const sec = e.target.closest('[data-refg]'); return { cut: -1, group: sec ? sec.dataset.refg : null }; }
  if (e.target.closest('#pane-cut')) return { cut: cur };
  const blk = e.target.closest('.blk[data-i]'); if (blk) return { cut: +blk.dataset.i };
  if (e.target.closest('#tl .trk')) return { cut: cutAtE(Math.min(Math.max(0, laneX(e) / pps), EDUR - 1e-3)) };
  return null;
}
async function dropImages(e, paths, tg) {
  if (refsGuard()) return;
  const go = async g => {
    let got = []; try { got = await api.addRefPaths(g, paths); } catch (err) { return toast('넣지 못했습니다: ' + err.message, 5000); }
    if (!got.length) return;
    histBefore('레퍼런스 넣기'); const ks = [];
    for (const r of got) { const k = 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5); P.refs[k] = { group: g, name: r.name, file: r.file }; ks.push(k); }
    const c = tg.cut >= 0 ? C()[tg.cut] : null; if (c) c.refs = [...new Set([...(c.refs || []), ...ks])];
    touch(true); renderPane(); renderTimeline();
    toast(c ? `${c.id}에 레퍼런스 ${got.length}개를 넣었습니다 (${g} · Ctrl+Z로 되돌리기)` : `레퍼런스 ${got.length}개를 ${g}에 넣었습니다`, 3500);
  };
  if (tg.group && GROUPS.includes(tg.group)) return go(tg.group);
  openMenu(e.clientX, e.clientY, `이미지 ${paths.length}개 — 어떤 레퍼런스인가요?`, GROUPS.map(g => ({ label: g, fn: () => go(g) })));
}
let DRAGI = null;
// 파일 패널에서 끄는 중이면 DRAGI가 있음 — 일부 Chrome은 끄는 동안 형식(types)을 비워 보내서, 형식 대신 이것으로 판단
const hasFiles = e => { if (DRAGI) return true; const t = [...(e.dataTransfer?.types || [])]; return t.includes('Files') || t.includes('application/x-jb-paths'); };
const fromMB = e => { const t = [...(e.dataTransfer?.types || [])]; return t.includes('application/x-jb-paths') || (!!DRAGI && !t.includes('Files')); }; // PC에서 끄는 파일(Files)이면 패널 것이 아님
function jbPaths(e) { let a = null; try { a = JSON.parse(e.dataTransfer?.getData('application/x-jb-paths') || 'null'); } catch {} if (Array.isArray(a) && a.length) return a; return DRAGI && !(e.dataTransfer?.files || []).length && DRAGI.items.length ? DRAGI.items.map(x => x.p) : null; }
function dropTarget(e) {
  const tr = e.target.closest('.trk'), onMonG = e.target.closest('#gvScreen'), onMonP = !onMonG && e.target.closest('#pvScreen');
  if (onMonP) return { kind: 'reel' };
  if (onMonG) { const u = P.units.find(x => { const [a, b] = unitRange(x); return et >= a - 1e-3 && et < b; }) || P.units.find(x => x.id === selUnit); return u ? { kind: 'take', u } : { kind: 'none', msg: '지금 재생 위치에 생성 단위가 없습니다' }; }
  if (!tr) return null;
  if (tr.classList.contains('vref')) return { kind: 'audio', tr: 0, t: Math.max(0, laneX(e) / pps) };
  if (trOfEl(tr)) return { kind: 'audio', tr: trOfEl(tr), t: Math.max(0, laneX(e) / pps) };
  if (tr.classList.contains('thumbs')) return { kind: 'reel' };
  if (tr.classList.contains('gen') || tr.classList.contains('units')) {
    const el = e.target.closest('[data-u]'); let u = el ? P.units.find(x => x.id === el.dataset.u) : null;
    if (!u) { const t = laneX(e) / pps; u = P.units.find(x => { const [a, b] = unitRange(x); return t >= a && t < b; }); }
    return u ? { kind: 'take', u, el } : { kind: 'take-new', t: Math.max(0, laneX(e) / pps) };
  }
  return null;
}
// ── 끌어올 때 놓일 자리 미리 보기: 어느 줄 · 어느 시간(또는 어느 컷)부터 · 대략 길이 ──
// 파일 패널에서 끄는 파일은 길이를 미리 읽어 두고(DRAGI), PC에서 끄는 파일은 놓기 전에는 길이를 알 수 없어 개수·종류만 씀
function dragKinds(e) {
  if (DRAGI) return DRAGI.items;
  const its = [...(e.dataTransfer?.items || [])].filter(x => x.kind === 'file');
  return its.map(x => ({ kind: /^video\//.test(x.type) ? 'video' : /^image\//.test(x.type) ? 'image' : /^audio\//.test(x.type) ? 'audio' : 'other', dur: null }));
}
const ghostEl = () => { let g = $('dropGhost'); if (!g) { $('tlInner').insertAdjacentHTML('beforeend', '<div id="dropGhost"><span class="dgb"></span><span class="dgt"></span></div>'); g = $('dropGhost'); } return g; };
function clearDropGhost() { const g = $('dropGhost'); if (g) g.remove(); tlEl.querySelectorAll('.blk.drop-fill').forEach(b => b.classList.remove('drop-fill')); }
function showDropGhost(e, d) {
  tlEl.querySelectorAll('.blk.drop-fill').forEach(b => b.classList.remove('drop-fill'));
  const tr = e.target.closest('.trk'); if (!d || !tr || e.target.closest('.screen')) { const g = $('dropGhost'); if (g) g.remove(); return; }
  const lane = tr.querySelector('.lane') || tr, ib = $('tlInner').getBoundingClientRect(), lb = lane.getBoundingClientRect(), x0 = lb.left - ib.left + $('tlInner').scrollLeft * 0;
  const items = dragKinds(e).filter(x => x.kind !== 'other'), n = items.length || 1;
  const sum = (def, list = items) => { let s = 0, unk = false; for (const x of list) { if (x.kind === 'image') s += def; else if (x.dur) s += x.dur; else { s += def; unk = true; } } return { s, unk }; };
  const durTxt = ({ s, unk }) => unk ? (s > 0 && items.some(x => x.dur) ? `약 ${fs2(s)}초 이상` : '길이는 놓으면 파일 길이대로') : `길이 ${fs2(s)}초`;
  let t = 0, w = 0, txt = '';
  if (d.kind === 'reel') {
    if (isShell()) { t = 0; const r = sum(3); w = r.s; txt = `3D 프리비즈 · 첫 컷부터 ${n > 1 ? `${n}개 컷으로` : '한 컷으로'} 넣기 — ${durTxt(r)}`; }
    else {
      const blk = e.target.closest('.blk[data-i]'), tx = Math.max(0, laneX(e) / pps); const i = blk ? +blk.dataset.i : tx >= EDUR - 1e-3 ? C().length : cutAtE(tx);
      const inN = Math.max(0, Math.min(n, C().length - i)), over = items.slice(inN);
      for (let k = i; k < i + inN; k++) { const b = tlEl.querySelector(`.trk.thumbs .blk[data-i="${k}"]`); if (b) b.classList.add('drop-fill'); }
      if (inN) { t = ES[i]; w = ES[i + inN - 1] + len(i + inN - 1) - t; }
      if (over.length) { const r = sum(3, over); if (!inN) t = EDUR; w += r.s; }
      const one = items.length === 1 && items[0].kind === 'video';
      txt = i >= C().length ? `3D 프리비즈 · 맨 끝에 새 컷 ${n}개로 붙이기 — ${durTxt(sum(3))}`
        : `3D 프리비즈 · ${C()[i].id}${inN > 1 ? `부터 ${inN}개 컷에 차례로` : '에'} 넣기${over.length ? ` + 끝에 새 컷 ${over.length}개` : ''} — 컷 길이가 ${one && items[0].dur ? `${fs2(items[0].dur)}초(영상 길이)로` : '영상 길이대로'} 바뀜${one ? ' · 놓으면 이 컷에 넣을지 전체 프리비즈로 쓸지 물어봄' : ''}`;
    }
  } else if (d.kind === 'audio') {
    const isV = d.tr === 0; t = snapAt(d.t, false, null, null).t; const r = sum(5); w = r.s;
    txt = `${isV ? '연출 레퍼런스' : TRNAME['a' + d.tr] || '오디오'} · ${fs2(t)}초부터${n > 1 ? ` ${n}개 이어서` : ''} — ${durTxt(r)}`;
  } else if (d.kind === 'take-new') {
    t = Math.max(0, snapAt(d.t, false, null, null).t);
    const near = P.units.filter(u => u.pick).map(u => takeRange(u)[1]).filter(b => Math.abs(b - t) < 1); if (near.length) t = Math.max(...near);
    const endAll = Math.max(EDUR, ...P.units.filter(u => u.pick).map(u => takeRange(u)[1])); if (t > endAll) t = endAll;
    const r = sum(5); w = r.s; txt = `AI 생성 최종 영상 · ${fs2(t)}초부터 새 생성 단위${n > 1 ? ` ${n}개로 이어서` : '로'} — ${durTxt(r)}`;
  } else if (d.kind === 'take') {
    const [a, b] = unitRange(d.u); t = a; w = b - a; txt = `${d.u.id}에 테이크${n > 1 ? ` ${n}개` : ''}로 넣기 — 마지막 것이 골라짐`;
  } else { const g = $('dropGhost'); if (g) g.remove(); return; }
  const g = ghostEl(); g.style.left = (x0 + t * pps) + 'px'; g.style.top = (lb.top - ib.top) + 'px'; g.style.height = lb.height + 'px'; g.querySelector('.dgb').style.width = Math.max(6, w * pps) + 'px'; g.querySelector('.dgt').textContent = txt;
  const dg = g.querySelector('.dgt'), tlr = tlEl.getBoundingClientRect(), gl = g.getBoundingClientRect().left, lw = dg.offsetWidth; let off = 0; // 안내 글이 화면 밖으로 잘리지 않게
  if (gl + lw > tlr.right - 10) off = tlr.right - 10 - (gl + lw); if (gl + off < tlr.left + 112) off = tlr.left + 112 - gl; dg.style.left = off + 'px';
}
let dropHi = null;
const clearDropHi = () => { if (dropHi) dropHi.classList.remove('drop-hi'); dropHi = null; clearDropGhost(); };
// 끄는 동안 브라우저에 따라 e.target이 body로 오는 경우가 있어(dragenter를 안 받으면) 실제 커서 아래 요소로 바로잡음
function dropAim(e) { if (!(e.clientX || e.clientY)) return; const el = document.elementFromPoint(e.clientX, e.clientY); if (el && el !== e.target) try { Object.defineProperty(e, 'target', { value: el, configurable: true }); } catch {} }
document.addEventListener('dragenter', e => { if (hasFiles(e)) e.preventDefault(); });
let DRAGDBG = null; // 놓기가 안 될 때 원인을 화면에 알리려고 마지막 dragover 상태를 기억
document.addEventListener('dragover', e => { DRAGDBG = { types: [...(e.dataTransfer?.types || [])].join(','), tgt: (e.target.id ? '#' + e.target.id : '') + '.' + String(e.target.className || e.target.tagName).split(' ')[0], err: DRAGDBG && DRAGDBG.err };
  try { dragOver(e); } catch (err) { DRAGDBG.err = err.message; e.preventDefault(); } });
function dragOver(e) {
  if (!hasFiles(e)) return; e.preventDefault(); dropAim(e);
  if (e.target.closest('#mb')) { if (fromMB(e)) { const t = mbMoveTarget(e); e.dataTransfer.dropEffect = t ? 'move' : 'none'; const el = t && t.el; if (el !== dropHi) { clearDropHi(); if (el) { el.classList.add('drop-hi'); dropHi = el; } } return; } e.dataTransfer.dropEffect = 'copy'; const g = $('mbGrid'); if (g !== dropHi) { clearDropHi(); g.classList.add('drop-hi'); dropHi = g; } return; }
  if (dragImgOnly(e) && !mediaTrkOf(e)) { const tg = imgTarget(e); e.dataTransfer.dropEffect = tg ? 'copy' : 'none'; const hi = tg ? (e.target.closest('#pane-lib [data-refg]') || e.target.closest('#pane-lib,#pane-cut') || (tg.cut >= 0 && tlEl.querySelector(`.blk.th[data-i="${tg.cut}"]`))) : null; if (hi !== dropHi) { clearDropHi(); if (hi) { hi.classList.add('drop-hi'); dropHi = hi; } } return; }
  const d = dropTarget(e); e.dataTransfer.dropEffect = d && d.kind !== 'none' ? 'copy' : 'none';
  const hi = d && d.kind === 'audio' && d.tr === 0 ? tlEl.querySelector('.trk.vref .lane') : d && d.kind === 'take-new' ? tlEl.querySelector('.trk.gen .lane') : d && d.kind === 'take' ? (tlEl.querySelector(`.trk.gen [data-u="${d.u.id}"]`) || e.target.closest('.screen')) : d && d.kind === 'reel' ? (e.target.closest('.screen') || tlEl.querySelector('.trk.thumbs .lane')) : null;
  if (hi !== dropHi) { clearDropHi(); if (hi) { hi.classList.add('drop-hi'); dropHi = hi; } }
  showDropGhost(e, d);
}
document.addEventListener('dragend', e => { const was = DRAGI; DRAGI = null; clearDropHi();
  if (was && e.dataTransfer && e.dataTransfer.dropEffect === 'none' && document.elementFromPoint(e.clientX, e.clientY)?.closest('#tl, .screen'))
    toast(`놓지 못했습니다 — 다시 끌어 보거나 파일을 우클릭해 ‘3D 프리비즈 줄에 넣기’를 쓰세요 (확인용: ${DRAGDBG ? [DRAGDBG.types || '형식 없음', DRAGDBG.tgt, DRAGDBG.err].filter(Boolean).join(' / ') : 'dragover 없음'})`, 9000);
  DRAGDBG = null; });
document.addEventListener('dragleave', e => { if (!e.relatedTarget) clearDropHi(); });
document.addEventListener('drop', e => { dropIn(e).catch(err => toast('놓지 못했습니다: ' + err.message, 6000)); });
async function dropIn(e) {
  if (!hasFiles(e)) return; e.preventDefault(); dropAim(e); clearDropHi();
  if (e.target.closest('#mb')) { if (!fromMB(e)) mbDrop(e); else { const t = mbMoveTarget(e); if (t) { let ps = []; try { ps = (jbPaths(e) || []); } catch {} mbMoveTo(ps, t.dir); } } return; }
  const imgs = dropImgs(e), files = dropFiles(e), mt = mediaTrkOf(e);
  if (imgs.length && mt) {
    if (mt.classList.contains('vref')) return dropAudio(e, { kind: 'audio', tr: 0, t: Math.max(0, laneX(e) / pps) });
    if (mt.classList.contains('thumbs')) return dropPrevisSeq(e, rawPaths(e));
    else files.push(...imgs.map(p => ({ p }))); // AI 생성 최종 영상 · 생성 단위: 이미지도 테이크로
  }
  if (imgs.length && !files.length) { const tg = imgTarget(e); if (!tg) return toast('이미지는 타임라인의 컷 · 컷 정보 탭 · 레퍼런스 탭에 놓으세요', 3500); return dropImages(e, imgs, tg); }
  const d = dropTarget(e);
  if (!d) { if (e.target.closest('#tl, .screen')) toast('여기에는 놓을 수 없습니다 — 3D 프리비즈 · 생성 단위 · AI 생성 최종 영상 · 연출 레퍼런스 · 오디오 줄이나 화면 위에 놓으세요', 3500); return; }
  if (d.kind === 'none') return toast(d.msg, 3000);
  if (d.kind === 'audio') return dropAudio(e, d);
  if (!files.length) return toast('영상(mp4·mov·m4v·webm)이나 이미지(png·jpg·webp) 파일만 놓을 수 있습니다', 3500);
  if (d.kind === 'take-new') return dropTakesSeq(files.map(x => x.p), d.t);
  if (d.kind === 'take-new-old') { // (예전) 그 컷으로 단위를 하나 만들고 거기에 넣음
    if (lockGuard('gen') || lockGuard('units')) return;
    const i = cutAtE(Math.min(d.t, EDUR - 1e-3)), n0 = P.units.length; createUnit(ES[i], ES[i] + len(i));
    if (P.units.length === n0) return;
    d.kind = 'take'; d.u = P.units.find(x => x.id === selUnit); d.made = true;
  }
  if (d.kind === 'take') {
    if (lockGuard('gen')) return;
    const u = d.u; toast(`${u.id}에 파일 ${files.length}개를 복사하는 중…`, 20000);
    let got = []; try { got = await api.importTakePaths(u.id, files.map(x => x.p)); } catch (err) { return toast('가져오지 못했습니다: ' + err.message, 5000); }
    if (!got.length) return;
    const key = u.key, before = { takes: clone(u.takes || []), pick: u.pick ?? null }, after = { takes: [...clone(u.takes || []), ...got], pick: got[got.length - 1].file };
    const put = v => { const x = P.units.find(y => y.key === key); if (x) { x.takes = clone(v.takes); x.pick = v.pick; } };
    histBefore(`${u.id} 생성 영상 가져오기`, null, { undo: () => put(before), redo: () => put(after) });
    put(after); selUnit = u.id; touch(true);
    gvUnit = undefined; renderTimeline(); if (tab === 'unit') renderUnitPane(); applyVideo(true);
    toast(d.made ? `생성 단위가 없던 자리라 ${u.id}를 만들어 넣었습니다 — 단위 양 끝을 끌어 묶을 컷을 늘리세요` : `${u.id}에 생성 영상 ${got.length}개를 넣고 ‘${got[got.length - 1].name}’을 골랐습니다 (Ctrl+Z로 되돌리기 · 파일은 생성영상 폴더에 남음)`, d.made ? 5000 : 3500);
  } else if (d.kind === 'reel') {
    if (lockGuard('previs')) return;
    if (!e.target.closest('#pvScreen')) return dropPrevisSeq(e, files.map(x => x.p));
    const f = files[0];
    if (!(await uiConfirm(`${f.p.split(/[\\/]/).pop()}\n\n컷마다 지정한 구간(시작·끝 시간)은 그대로 쓰입니다.`, { title: '3D 프리비즈를 이 영상으로 바꿀까요?', ok: '바꾸기' }))) return;
    toast('3D 프리비즈를 복사하는 중…', 20000);
    let r; try { r = await api.setPrevisPath(f.p); } catch (err) { return toast('바꾸지 못했습니다: ' + err.message, 5000); }
    setPrevisUndoable(r);
    toast('3D 프리비즈를 ' + r.rel + '(으)로 바꿨습니다 (Ctrl+Z로 되돌리기)', 3500);
  }
}

// 직접 추가한 모델은 다른 프로젝트에도 쓰이게 브라우저에 따로 저장됨 → 되돌리기·다시 실행 때 그 저장도 맞춤
const myModelFx = (k, before, after) => ({ undo: () => { if (api.saveMyModel) api.saveMyModel(k, before).catch(() => {}); if (tab === 'set') renderSetPane(); syncToolSel(); }, redo: () => { if (api.saveMyModel) api.saveMyModel(k, after).catch(() => {}); if (tab === 'set') renderSetPane(); syncToolSel(); } });
// 3D 프리비즈 바꾸기 (설정 탭에서 고르기 · 화면에 끌어다 놓기) — 되돌리면 영상·썸네일도 이전 것으로
function setPrevisUndoable(r) {
  const before = { rel: P.previs, url: INFO.previsUrl }, after = { rel: r.rel, url: r.url };
  const put = v => { P.previs = v.rel; INFO.previsUrl = v.url; pvLoad(v.url); thumbs = {}; thumbTried.clear(); requestThumbs(); if (tab === 'set') renderSetPane(); };
  histBefore('3D 프리비즈 바꾸기', null, { undo: () => put(before), redo: () => put(after) });
  put(after); touch(true); applyVideo(true); setTimeout(offerFitPrevis, 400);
  setTimeout(() => linkAudioFor(C().filter((c, i) => hasSrc(i) && !c.src && !c.still).map(c => ({ c: c.id })), { quiet: true }), 300);
}
// 타임라인 끝에 빈 컷 하나 붙이기 (기록 없이 · 생성 영상 · 이미지를 이어 놓다 모자랄 때)
// 아무것도 안 넣은 컷 하나만 남은 상태 = 빈 3D 프리비즈 줄 (속으로는 컷 하나를 두되 점선 빈칸으로 보임)
const isShell = () => C().length === 1 && !srcUrl(0) && !C()[0].still && !P.units.length && !['desc', 'shot', 'loc', 'snd', 'prompt', 'notes', 'plan'].some(k => String(C()[0][k] || '').trim()) && !(C()[0].dialog || []).length && !(C()[0].refs || []).length;
function blankShell(c) { Object.assign(c, { desc: '', shot: '', loc: '', snd: '', dialog: [], cast: [], srcIn: P.previs ? 0 : null, srcOut: P.previs ? 3 : null, len: P.previs ? null : 3, fit: 'speed', status: '대기', tool: '', prompt: '', notes: '', refs: [], plan: '', marks: {}, costume: '' }); delete c.src; delete c.still; delete c.fm; }
function appendCutCore(L) { const i = C().length - 1, c = C()[i]; const nb = { ...clone(c), id: newCutId(i), desc: '', shot: '', loc: '', snd: '', dialog: [], cast: [], srcIn: null, srcOut: null, src: undefined, still: undefined, fm: undefined, len: r4(L), status: '대기', tool: '', prompt: '', notes: '', refs: [], plan: '', marks: {}, costume: '' }; delete nb.still; C().push(nb); layout(); return nb; }
async function dropTakesSeq(paths, t0) {
  if (lockGuard('gen') || lockGuard('units')) return;
  const pre = snapState(); t0 = Math.max(0, snapAt(t0, false, null, null).t);
  const near = P.units.filter(u => u.pick).map(u => takeRange(u)[1]).filter(b => Math.abs(b - t0) < 1); if (near.length) t0 = Math.max(...near); // 앞 영상 끝 가까이 놓으면 딱 붙임
  const endAll = Math.max(EDUR, ...P.units.filter(u => u.pick).map(u => takeRange(u)[1])); if (t0 > endAll) t0 = endAll; // 끝 뒤 빈 곳에 놓으면 마지막 것 바로 옆에
  toast(`파일 ${paths.length}개를 넣는 중…`, 20000);
  let t = t0, extra = 0; const made = [], newRels = [];
  for (const p of paths) {
    const id = newUnitId(); let got = []; try { got = await api.importTakePaths(id, [p]); } catch (err) { toast('가져오지 못했습니다: ' + err.message, 5000); break; }
    if (!got.length) continue; const g = got[0]; newRels.push(g.file);
    let dur = 5; if (!isImgF(g.file) && api.mediaDur) { const v = await api.mediaDur(g.file).catch(() => null); if (v) dur = v; }
    dur = r4(dur); if (t + dur > EDUR + 1e-3) { const need = r4(t + dur - EDUR); appendCutCore(need); extra += need; }
    const u = { id, key: ukey(), a: posToAnchor(t), b: posToAnchor(t + dur), tool: curTool(), prompt: '', notes: '', extraRefs: [], excludeRefs: [], takes: [g], pick: g.file, status: '대기' };
    P.units.push(u); made.push(u); t = r4(t + dur);
  }
  if (!made.length) { $('toast').hidden = true; return toast('넣을 수 있는 파일이 없습니다 — 영상이나 이미지를 놓아 주세요', 3000); }
  renumberUnits(); selUnit = made[made.length - 1].id;
  histBefore(`AI 생성 최종 영상 ${made.length}개 넣기`, pre, newRels.length ? fsFx(newRels) : undefined);
  touch(true); gvUnit = undefined; relayout(); if (tab === 'unit') renderUnitPane(); applyVideo(true);
  toast(`AI 생성 최종 영상 ${made.length}개를 ${fs2(t0)}초부터 옆으로 이어 놓았습니다${extra > .01 ? ` — 타임라인이 짧아 끝에 빈 컷을 붙여 ${fs2(extra)}초 늘렸습니다` : ''} (Ctrl+Z로 되돌리기)`, 4500);
}
// 3D 프리비즈 줄에 이미지: 놓은 컷부터 차례로 그 컷의 정지 화면이 됨 (프로젝트 ‘프리비즈’ 폴더로 복사)
// 3D 프리비즈 줄에 영상 · 이미지 놓기: 놓은 컷부터 차례로 한 컷에 한 파일 (영상은 컷 길이를 그 영상 길이로, 모자라면 끝에 컷을 붙임)
// 영상 한 개만 놓으면: 이 컷의 영상으로 넣을지, 프리비즈 전체(한 편을 컷마다 나눠 쓰기)로 바꿀지 물어봄
const rawPaths = e => { let a = null; try { a = jbPaths(e); } catch {} return Array.isArray(a) && a.length ? a : [...(e.dataTransfer?.files || [])].map(f => api.pathOf ? api.pathOf(f) : f.path); }; // 놓은 순서 그대로
async function dropPrevisSeq(e, paths) {
  if (lockGuard('previs')) return;
  paths = paths.filter(p => p && (VIDEO_RE.test(p) || isImgF(p)));
  if (!paths.length) return toast('영상(mp4·mov·m4v·webm)이나 이미지(png·jpg·webp) 파일만 놓을 수 있습니다', 3500);
  const vids = paths.filter(p => VIDEO_RE.test(p));
  if (!vids.length) return dropStills(e, paths);
  if (paths.length === 1) {
    const nm = vids[0].split(/[\\/]/).pop();
    const how = await uiDialog(`${nm}\n\n· 이 컷에 넣기 — 컷마다 따로 만든 프리비즈 영상일 때. 놓은 컷이 이 영상 길이가 됩니다.\n· 프리비즈 전체로 — 한 편으로 완성한 프리비즈일 때. 컷마다 구간(시작·끝 시간)을 나눠 씁니다.`, { kind: 'confirm', title: '3D 프리비즈 영상을 어떻게 넣을까요?', ok: '이 컷에 넣기', alt: '프리비즈 전체로', cancel: '취소' });
    if (how === 'alt') { toast('3D 프리비즈를 복사하는 중…', 20000); let r; try { r = await api.setPrevisPath(vids[0]); } catch (err) { return toast('바꾸지 못했습니다: ' + err.message, 5000); } setPrevisUndoable(r); return toast('3D 프리비즈를 ' + r.rel + '(으)로 바꿨습니다 (Ctrl+Z로 되돌리기)', 3500); }
    if (!how) return;
  }
  const blk = e.target.closest('.blk[data-i]'), tx = Math.max(0, laneX(e) / pps); let i = blk ? +blk.dataset.i : tx >= EDUR - 1e-3 ? C().length : cutAtE(tx);
  toast(`파일 ${paths.length}개를 넣는 중…`, 20000);
  let got = []; try { got = await api.mbImport(paths, INFO.dir + (INFO.dir.includes('\\') ? '\\' : '/') + '프리비즈'); } catch (err) { return toast('가져오지 못했습니다: ' + err.message, 5000); }
  if (!got.length) return toast('넣을 수 있는 파일이 없습니다', 2500);
  const pre = snapState(), uPos = P.units.map(x => unitRange(x)), i0 = i; let nv = 0, ni = 0, added = 0; const vidIds = [];
  for (const g of got) {
    const rel = g.rel || g.path.slice(INFO.dir.length + 1).split(/[\\/]/).join('/');
    if (i >= C().length) { if (isLocked('previs')) break; appendCutCore(3); i = C().length - 1; added++; }
    const c = C()[i];
    if (isImgF(rel)) { if (!srcUrl(i)) { c.len = r4(len(i)); c.srcIn = c.srcOut = null; } c.still = rel; ni++; }
    else { const d = (api.mediaDur ? await api.mediaDur(rel).catch(() => null) : null) || 3; c.src = rel; c.srcIn = 0; c.srcOut = r4(d); c.len = null; c.fit = 'speed'; delete c.still; nv++; vidIds.push(c.id); }
    i++;
  }
  layout(); // 컷 길이가 바뀌어도 생성 단위는 원래 시간 자리에 그대로
  P.units.forEach((x, k) => { x.a = posToAnchor(Math.min(uPos[k][0], EDUR)); x.b = posToAnchor(Math.min(uPos[k][1], EDUR)); });
  const newRels = got.filter(g => g.rel).map(g => g.rel); histBefore(`3D 프리비즈 ${nv + ni}개 넣기`, pre, newRels.length ? fsFx(newRels) : undefined); touch();
  relayout(); requestThumbs(); applyVideo(true);
  toast(`3D 프리비즈 줄 ${C()[i0] ? C()[i0].id : ''}부터 ${[nv && `영상 ${nv}개`, ni && `이미지 ${ni}개`].filter(Boolean).join(' · ')}를 차례로 넣었습니다${added ? ` — 컷이 모자라 ${added}개를 끝에 붙였습니다` : ''} (Ctrl+Z로 되돌리기)`, 4500);
  if (vidIds.length) setTimeout(() => linkAudioFor(vidIds.map(id => ({ c: id })), { quiet: true }), 300); // 영상 소리도 오디오 줄로
}
async function dropStills(e, paths) {
  if (lockGuard('previs')) return;
  const blk = e.target.closest('.blk[data-i]'), tx = Math.max(0, laneX(e) / pps); let i = blk ? +blk.dataset.i : tx >= EDUR - 1e-3 ? C().length : cutAtE(tx);
  toast(`이미지 ${paths.length}개를 넣는 중…`, 20000);
  let got = []; try { got = await api.mbImport(paths, INFO.dir + (INFO.dir.includes('\\') ? '\\' : '/') + '프리비즈'); } catch (err) { return toast('가져오지 못했습니다: ' + err.message, 5000); }
  if (!got.length) return toast('넣을 수 있는 이미지가 없습니다', 2500);
  const pre = snapState(); let n = 0;
  for (const g of got) { if (i >= C().length) { if (isLocked('previs')) break; appendCutCore(3); i = C().length - 1; } if (!srcUrl(i)) { C()[i].len = r4(len(i)); C()[i].srcIn = C()[i].srcOut = null; } C()[i].still = g.rel || g.path.slice(INFO.dir.length + 1).split(/[\\/]/).join('/'); i++; n++; }
  const newRels = got.filter(g => g.rel).map(g => g.rel); histBefore(`3D 프리비즈 이미지 ${n}개 넣기`, pre, newRels.length ? fsFx(newRels) : undefined); touch();
  const keep = tlEl.scrollLeft; renderTimeline(); tlEl.scrollLeft = keep; applyVideo(true);
  toast(`3D 프리비즈 줄에 이미지 ${n}개를 넣었습니다 — 그 컷 동안 왼쪽 화면에 나옵니다 (Ctrl+Z로 되돌리기 · 우클릭 › 넣은 이미지 빼기)`, 4000);
}
// 오디오 파일을 A1~A3 줄에 놓기: 프로젝트 ‘미디어’ 폴더로 복사(이미 프로젝트 안이면 그대로) → 놓은 위치부터 차례로
const AUDIO_RE = /\.(mp3|wav|m4a|aac|ogg|flac|mp4|mov|m4v|webm)$/i;
async function dropAudio(e, d) {
  if (lockGuard('a' + d.tr)) return;
  let inner = null; try { inner = jbPaths(e); } catch {}
  const isV = d.tr === 0, what = isV ? '연출 레퍼런스' : '오디오';
  const paths = (Array.isArray(inner) && inner.length ? inner : [...(e.dataTransfer?.files || [])].map(f => api.pathOf ? api.pathOf(f) : f.path)).filter(p => p && (isV ? VIDEO_RE.test(p) || isImgF(p) : AUDIO_RE.test(p)));
  if (!paths.length) return toast(isV ? '영상(mp4·mov·m4v·webm)이나 이미지(png·jpg·webp) 파일만 놓을 수 있습니다' : '오디오(mp3·wav·m4a 등)나 영상 파일만 놓을 수 있습니다', 3000);
  toast(`${what} ${paths.length}개를 넣는 중…`, 20000);
  let got = []; try { got = await api.mbImport(paths, INFO.dir + (INFO.dir.includes('\\') ? '\\' : '/') + '미디어'); } catch (err) { return toast('가져오지 못했습니다: ' + err.message, 5000); }
  const pre = snapState(); let t = snapAt(d.t, false, null, null).t; const added = [];
  for (const g of got) {
    const absP = g.path, rel = g.rel || absP.slice(INFO.dir.length + 1).split(/[\\/]/).join('/');
    let dur = 5;
    if (isV && isImgF(rel)) { dur = 5; ensureStrip(rel); } // 이미지: 5초로 놓고 끝을 끌어 늘림
    else if (isV) { if (api.mediaDur) { const v = await api.mediaDur(rel).catch(() => null); if (v) dur = v; } else { const s = await api.takeStrip(rel).catch(() => null); strips[rel] = s || { duration: null, step: 1, frames: [] }; if (s && s.duration) dur = s.duration; } }
    else { const w = await api.audioWave(rel).catch(() => null); WAVES[rel] = w || { none: true }; if (w && w.dur) dur = w.dur; }
    const pl = placeAud(d.tr, t, dur); t = pl.t;
    const x = { key: 'a' + ukey(), tr: pl.tr, file: rel, name: rel.split('/').pop(), t0: r4(t), t1: r4(t + dur), in: 0, dur: isImgF(rel) ? undefined : r4(dur) };
    (P.audio = P.audio || []).push(x); added.push(x); t += dur;
  }
  if (!added.length) return toast('넣을 수 있는 파일이 없습니다', 2500);
  const newRels = got.filter(g => g.rel).map(g => g.rel); histBefore(`${what} ${added.length}개 넣기`, pre, newRels.length ? fsFx(newRels) : undefined); touch(); msClear(); for (const x of added) MS.auds.add(x.key);
  const keep = tlEl.scrollLeft; renderTimeline(); tlEl.scrollLeft = keep;
  if (isV) { applyVideo(true); const vv = added.filter(x => !isImgF(x.file)); if (vv.length) setTimeout(() => linkAudioFor(vv.map(x => ({ v: x.key })), { quiet: true }), 300); return toast(`연출 레퍼런스 ${added.length}개를 넣었습니다 — 프리비즈가 없는 구간은 왼쪽 화면에 이 영상 · 이미지가 나옵니다 (Ctrl+Z로 되돌리기)`, 3500); }
  toast(`A${d.tr}에 오디오 ${added.length}개를 넣었습니다${added.some(x => WAVES[x.file] && WAVES[x.file].none) ? ' — 소리가 없는 파일이 있습니다' : ''} (Ctrl+Z로 되돌리기)`, 3500);
}
// 소리 재생: A1~A3 오디오 클립은 각각 <audio>로, A1은 생성 영상 모니터의 소리를 켜고 끔
const AUD = new Map();
function audioTick(force) {
  const live = new Set();
  if (playing) for (const x of P.audio || []) {
    if (x.tr === 0 || (P.amute && P.amute['a' + x.tr])) continue; if (et < x.t0 || et >= x.t1) continue; live.add(x.key);
    let el = AUD.get(x.key); if (!el || el.dataset.file !== x.file) { if (el) el.pause(); el = new Audio(urlOf(x.file)); el.dataset.file = x.file; el.preload = 'auto'; AUD.set(x.key, el); }
    const rt = Math.min(4, Math.max(.25, x.rate || 1)); if (el.playbackRate !== rt) el.playbackRate = rt; el.preservesPitch = true;
    const tgt = (x.in || 0) + (et - x.t0) * (x.rate || 1); if (force || Math.abs(el.currentTime - tgt) > .2) { try { el.currentTime = tgt; } catch {} } if (el.paused) el.play().catch(() => {});
  }
  for (const [k, el] of AUD) { if (!live.has(k) && !el.paused) el.pause(); if (!(P.audio || []).some(x => x.key === k)) { el.pause(); AUD.delete(k); } }
  const un = takeAt(et); gv.muted = !!(P.amute && P.amute.a1) || !un || !!un.noAudio;
  for (const el of AUD.values()) vuHook(el); if (playing && !gv.muted) vuHook(gv);
}
/* 소리 게이지 (타임라인 오른쪽): 재생 중인 소리(A1 생성 영상 · A2·A3 오디오)를 한데 모아 L·R 세로 막대로 */
const VU = { ac: null, an: [], hooked: new WeakSet(), lv: [-90, -90], pk: [-90, -90], pkT: [0, 0] };
function vuHook(el) {
  if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return; // 사용자가 한 번은 눌러야 소리 길을 엶 (안 그러면 소리가 막힘)
  if (VU.hooked.has(el)) { if (VU.ac && VU.ac.state === 'suspended') VU.ac.resume().catch(() => {}); return; }
  try {
    if (!VU.ac) {
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
      const ac = new AC(), bus = ac.createGain(), sp = ac.createChannelSplitter(2);
      bus.channelCount = 2; bus.channelCountMode = 'explicit'; bus.channelInterpretation = 'speakers';
      bus.connect(ac.destination); bus.connect(sp);
      VU.an = [0, 1].map(i => { const a = ac.createAnalyser(); a.fftSize = 1024; sp.connect(a, i); return a; });
      VU.ac = ac; VU.bus = bus; VU.buf = new Float32Array(1024);
    }
    VU.ac.createMediaElementSource(el).connect(VU.bus); VU.hooked.add(el);
    if (VU.ac.state === 'suspended') VU.ac.resume().catch(() => {});
  } catch {}
}
(function vuLoop() {
  const cv = $('vuCv'); if (!cv) return;
  const draw = () => {
    requestAnimationFrame(draw); if (!cv.offsetParent) return;
    const dpr = devicePixelRatio || 1, W = cv.clientWidth, H = cv.clientHeight; if (!W || !H) return;
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); VU.dirty = 1; }
    const now = performance.now(); let still = true;
    for (let i = 0; i < 2; i++) {
      let db = -90;
      if (VU.an[i] && playing) { VU.an[i].getFloatTimeDomainData(VU.buf); let m = 0; for (const v of VU.buf) { const a = Math.abs(v); if (a > m) m = a; } db = m > 0 ? 20 * Math.log10(m) : -90; }
      if (!playing) { VU.lv[i] = -90; VU.pk[i] = -90; } // 멈추면 바로 비움
      else {
        VU.lv[i] = db > VU.lv[i] ? db : Math.max(db, VU.lv[i] - 4); // 올라갈 땐 바로, 내려갈 때도 빠르게 (약 0.2초)
        if (VU.lv[i] >= VU.pk[i]) { VU.pk[i] = VU.lv[i]; VU.pkT[i] = now; } else if (now - VU.pkT[i] > 500) VU.pk[i] = Math.max(VU.lv[i], VU.pk[i] - 3);
      }
      if (VU.lv[i] > -90 || VU.pk[i] > -90) still = false;
    }
    const th = document.documentElement.dataset.theme;
    if (still && !VU.live && !VU.dirty && VU.th === th) return; VU.live = !still; VU.dirty = 0; VU.th = th;
    if (VU.colTh !== th) { VU.colTh = th; VU.col = {}; const cs = getComputedStyle(document.documentElement); for (const n of ['--dim', '--f-mono', '--accent-hi', '--line', '--fg']) VU.col[n] = cs.getPropertyValue(n).trim(); }
    const g = cv.getContext('2d'), col = (n, d) => VU.col[n] || d;
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    const MIN = -48, top = 5, bot = H - 14, y = db => top + (bot - top) * (1 - (Math.max(MIN, Math.min(0, db)) - MIN) / -MIN);
    const bw = Math.max(6, Math.min(48, (W - 30) / 2)), x0 = W - 2 * bw - 5, dim = col('--dim', '#888');
    g.font = '9px ' + col('--f-mono', 'monospace'); g.textAlign = 'right'; g.textBaseline = 'middle'; g.fillStyle = dim;
    for (const d of [0, -6, -12, -24, -48]) { g.fillText(String(-d || 0), x0 - 4, y(d)); g.fillRect(x0 - 3, Math.round(y(d)), 2, 1); }
    const hi = col('--accent-hi', '#7394ac'), grd = g.createLinearGradient(0, bot, 0, top);
    grd.addColorStop(0, hi); grd.addColorStop(.7, hi); grd.addColorStop(.86, '#e2b84a'); grd.addColorStop(1, '#e0533d');
    for (let i = 0; i < 2; i++) {
      const x = x0 + i * (bw + 3);
      g.fillStyle = col('--line', 'rgba(128,128,128,.25)'); g.fillRect(x, top, bw, bot - top);
      if (VU.lv[i] > MIN) { const yy = y(VU.lv[i]); g.fillStyle = grd; g.fillRect(x, yy, bw, bot - yy); }
      if (VU.pk[i] > MIN) { g.fillStyle = VU.pk[i] > -1 ? '#e0533d' : col('--fg', '#ddd'); g.fillRect(x, Math.round(y(VU.pk[i])), bw, 2); }
      g.fillStyle = dim; g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.fillText(i ? 'R' : 'L', x + bw / 2, H - 2);
    }
  };
  VU.dirty = 1; requestAnimationFrame(draw);
})();
/* 자르기 도구 (C) / 선택 도구 (V) — 프리미어처럼. 자르기: 누른 줄의 클립을 그 시점에서 둘로 · Shift+누르기: 그 시점의 모든 줄 */
let TOOL = 'v';
function setTool(t) { TOOL = t; $('tlInner').classList.toggle('razor', t === 'c'); document.querySelectorAll('[data-tool]').forEach(b => b.classList.toggle('on', b.dataset.tool === t)); if (t !== 'c') razorLine(null); toast(t === 'c' ? '자르기 도구 (C) — 클립을 누르면 그 자리에서 둘로 나뉩니다 · Shift+누르기: 모든 줄 · V: 선택 도구' : '선택 도구 (V)', 1800); }
function razorLine(t) { let el = $('razorln'); if (t == null) { if (el) el.remove(); return; } if (!el) { $('tlInner').insertAdjacentHTML('beforeend', '<div id="razorln"></div>'); el = $('razorln'); } el.style.left = (t * pps) + 'px'; }
const razorT = e => snapAt(laneX(e) / pps, false, null, null).t;
function splitMarks(m, f) {
  const A = {}, B = {};
  for (const [k, p] of Object.entries(m || {})) {
    if (!hasKeys(p)) { A[k] = clone(p); B[k] = clone(p); continue; }
    const mid = poseAt(m, k, f, 1), ka = p.keys.filter(q => q.t < f - 1e-4).map(q => ({ ...q, t: +(q.t / f).toFixed(4) })), kb = p.keys.filter(q => q.t > f + 1e-4).map(q => ({ ...q, t: +((q.t - f) / (1 - f)).toFixed(4) }));
    ka.push({ t: 1, ...mid }); kb.unshift({ t: 0, ...mid });
    A[k] = { ...clone(p), x: ka[0].x, y: ka[0].y, a: ka[0].a, keys: ka }; B[k] = { ...clone(p), x: mid.x, y: mid.y, a: mid.a, keys: kb };
  }
  return [A, B];
}
// 3D 프리비즈 컷 자동 나누기: 그 컷의 영상에서 장면이 바뀌는 곳마다 컷을 자름 (끌어 넣은 컷 · 통째 프리비즈 모두)
const SCN = {}; // 파일별로 찾은 장면 전환 시간 (다시 찾지 않게)
// 통째 3D 프리비즈를 이미 만든 컷 목록에 맞추기: 장면이 바뀌는 곳으로 나눈 조각을 컷 순서대로 하나씩 (컷마다 따로 넣은 영상은 그대로)
async function fitPrevisToCuts() {
  if (lockGuard('previs')) return;
  const f = P.previs; if (!f || !api.detectCuts) return toast('먼저 3D 프리비즈 파일을 연결하세요 (설정 탭 · 화면에 끌어다 놓기)', 3500);
  const tgt = C().map((c, i) => i).filter(i => !C()[i].src);
  if (!tgt.length) return toast('나눠 넣을 컷이 없습니다 — 모든 컷에 따로 넣은 영상이 있습니다', 3500);
  if (!SCN[f]) { toast('장면이 바뀌는 곳을 찾는 중…', 600000);
    try { SCN[f] = await api.detectCuts(f, 0.3, p => toast(`장면이 바뀌는 곳을 찾는 중… ${Math.round(p * 100)}%`, 600000)); } catch (err) { return toast('장면을 찾지 못했습니다: ' + err.message, 5000); } }
  const dur = await (api.mediaDur ? api.mediaDur(f) : null)?.catch?.(() => null); if (!dur) return toast('3D 프리비즈 길이를 읽지 못했습니다', 3500);
  const MIN = .25, pts = [0]; for (const t of SCN[f]) if (t - pts[pts.length - 1] >= MIN && dur - t >= MIN) pts.push(t); pts.push(dur);
  const segs = pts.slice(1).map((b, k) => [pts[k], b]);
  const pre = snapState(); let added = 0, stills = 0, put = 0;
  for (let k = 0; k < segs.length; k++) { const [a, b] = segs[k]; let i;
    if (k < tgt.length) i = tgt[k]; else { if (isLocked('previs')) break; appendCutCore(r4(b - a)); i = C().length - 1; added++; }
    const c = C()[i]; c.srcIn = r4(a); c.srcOut = r4(b); c.len = null; c.fit = 'speed'; if (c.still) { delete c.still; stills++; } put++; }
  layout(); histBefore(`3D 프리비즈 장면대로 컷에 나눠 넣기 (${put}개)`, pre); touch(); relayout(); requestThumbs(); applyVideo(true); renderPane();
  const left = tgt.length - Math.min(segs.length, tgt.length);
  toast(`3D 프리비즈에서 장면 ${segs.length}개를 찾아 컷 순서대로 넣었습니다${added ? ` — 컷이 모자라 ${added}개를 끝에 붙였습니다` : ''}${left ? ` — 장면이 모자라 뒤쪽 컷 ${left}개는 그대로 둡니다 (컷 경계를 끌어 맞추거나 자르기 도구 C로 더 나누세요)` : ''}${stills ? ` · 프리비즈 줄 이미지 ${stills}개는 영상으로 바뀜` : ''} (Ctrl+Z로 되돌리기)`, 7000);
}
// 통째 프리비즈를 새로 연결했을 때 컷 목록이 이미 있으면 물어봄
async function offerFitPrevis() {
  const n = C().filter(c => !c.src).length; if (!n || isShell() || !api.detectCuts || isLocked('previs')) return;
  const ok = await uiConfirm(`컷 ${n}개가 이미 있습니다. 3D 프리비즈에서 장면이 바뀌는 곳을 찾아, 나뉜 장면을 컷 순서대로 하나씩 넣습니다.\n\n컷 정보 · 프롬프트 · 레퍼런스는 그대로이고 컷 길이만 장면에 맞춰집니다. 컷마다 따로 넣은 영상은 건드리지 않습니다. Ctrl+Z로 되돌릴 수 있습니다.`, { title: '기존 컷에 장면대로 나눠 넣을까요?', ok: '장면대로 나눠 넣기', cancel: '나중에 (설정 탭)' });
  if (ok) fitPrevisToCuts();
}
const canAutoSplit = i => hasSrc(i) && !C()[i].still && srcRel(i) && !isImgF(srcRel(i));
async function autoSplitCuts(idx) {
  if (lockGuard('previs') || !api.detectCuts) return;
  idx = [...new Set(idx)].filter(canAutoSplit); if (!idx.length) return toast('나눌 3D 프리비즈 영상이 없습니다 — 영상이 들어간 컷에서 쓰세요', 3000);
  const ids = idx.map(i => C()[i].id), files = [...new Set(idx.map(srcRel))];
  for (let k = 0; k < files.length; k++) { const f = files[k]; if (SCN[f]) continue;
    toast(`장면이 바뀌는 곳을 찾는 중… ${files.length > 1 ? `(${k + 1}/${files.length}) ` : ''}${f.split('/').pop()}`, 600000);
    try { SCN[f] = await api.detectCuts(f, 0.3, p => toast(`장면이 바뀌는 곳을 찾는 중… ${files.length > 1 ? `(${k + 1}/${files.length}) ` : ''}${Math.round(p * 100)}%`, 600000)); }
    catch (err) { return toast('장면을 찾지 못했습니다: ' + err.message, 5000); } }
  const pre = snapState(), n0 = C().length; let n = 0, cuts = 0, MIN = .25;
  for (const id of ids.reverse()) { const i = C().findIndex(c => c.id === id); if (i < 0 || !canAutoSplit(i)) continue; const c = C()[i], a = c.srcIn, b = c.srcOut, sp = fit(i) === 'speed', rt = rate(i);
    let ts = SCN[srcRel(i)].filter(s => s > a + MIN && s < b - MIN); const keep = []; for (const s of ts) if (!keep.length || s - keep[keep.length - 1] >= MIN) keep.push(s);
    let did = 0; for (const s of keep.reverse()) { const u = sp ? (s - a) / rt : s - a; if (u >= len(i) - FR) continue; if (splitCutAt(i, ES[i] + u)) { n++; did++; if (numOn()) C()[i + 1].id = `${C()[i + 1].scene}_C0000~a${n}`; } } if (did) cuts++; }
  if (!n) { $('toast').hidden = true; return toast('장면이 바뀌는 곳을 찾지 못했습니다 — 이 구간은 한 장면입니다. 직접 나누려면 자르기 도구(C)를 쓰세요', 4000); }
  histBefore(`컷 자동 나누기 (${n}곳)`, pre); touch(); relayout(); if (tab === 'cut') renderCutPane(); if (tab === 'list') renderListPane(); applyVideo(true); requestThumbs();
  toast(`장면이 바뀌는 ${n}곳에서 컷을 나눴습니다 (전체 컷 ${n0}개 → ${C().length}개) — 너무 잘게 나뉜 곳은 Ctrl+Z로 되돌리거나 컷을 지워 합치세요`, 5000);
}
function splitCutAt(i, t) {
  const c = C()[i], L = len(i), u = t - ES[i]; if (u < FR || u > L - FR) return false;
  const f = u / L, uPos = P.units.map(x => unitRange(x));
  const nb = clone(c); nb.id = newCutId(i); // 자른 뒤쪽 조각: 다음 컷과의 사이 번호 (C0010 → C0015)
  const s0 = hasSrc(i) ? srcAt(i, u) : null;
  if (s0 != null) { const so = c.srcOut; c.srcOut = r4(s0); nb.srcIn = r4(Math.min(s0, so - FR)); nb.srcOut = so; }
  const la = r4(u), lb = r4(L - u);
  c.len = la; nb.len = lb; nb.dialog = [];
  [c.marks, nb.marks] = splitMarks(c.marks, f);
  C().splice(i + 1, 0, nb); layout();
  for (const j of [i, i + 1]) { const S = srcLen(j); if (S != null && Math.abs(C()[j].len - S) < FR / 2) C()[j].len = null; }
  layout(); P.units.forEach((x, k) => { x.a = posToAnchor(uPos[k][0]); x.b = posToAnchor(uPos[k][1]); });
  return true;
}
// 컷 잇기: 잘못 자른 두 컷을 하나로 — 같은 영상이 끊김 없이 이어질 때만 (빈 컷끼리는 언제나)
function joinWhy(i) {
  const a = C()[i], b = C()[i + 1]; if (!a || !b) return '뒤에 이을 컷이 없습니다';
  const sa = hasSrc(i), sb = hasSrc(i + 1);
  if (!sa && !sb) return (a.still || b.still) && JSON.stringify(a.still || null) !== JSON.stringify(b.still || null) ? '다른 이미지가 들어간 컷입니다' : null;
  if (sa !== sb) return '한쪽에만 영상이 있는 컷입니다';
  if (srcRel(i) !== srcRel(i + 1)) return '서로 다른 영상의 컷입니다';
  if (fit(i) !== fit(i + 1)) return '길이 맞추는 방식이 다른 컷입니다';
  if (Math.abs(a.srcOut - b.srcIn) > FR * 1.5) return '영상이 이어지지 않는 컷입니다 (사이가 빠졌거나 순서가 바뀜)';
  if (fit(i) === 'hold' && len(i) > srcLen(i) + FR * 1.5) return '앞 컷 끝이 멈춘 화면이라 이을 수 없습니다';
  return null;
}
function joinMarks(A, B, f) {
  const out = {}, ks = p => hasKeys(p) ? p.keys : [{ t: 0, x: p.x, y: p.y, a: p.a }, { t: 1, x: p.x, y: p.y, a: p.a }];
  for (const k of new Set([...Object.keys(A || {}), ...Object.keys(B || {})])) {
    const pa = A && A[k], pb = B && B[k];
    if (!pa || !pb) { out[k] = clone(pa || pb); continue; }
    if (!hasKeys(pa) && !hasKeys(pb) && pa.x === pb.x && pa.y === pb.y && pa.a === pb.a) { out[k] = clone(pa); continue; }
    const ka = ks(pa).map(q => ({ ...q, t: +(q.t * f).toFixed(4) })), kb = ks(pb).map(q => ({ ...q, t: +(f + q.t * (1 - f)).toFixed(4) }));
    const la = ka[ka.length - 1], fb = kb[0]; if (fb && la && Math.abs(fb.t - la.t) < 1e-3 && fb.x === la.x && fb.y === la.y && fb.a === la.a) kb.shift();
    const keys = [...ka, ...kb]; out[k] = { ...clone(pa), x: keys[0].x, y: keys[0].y, a: keys[0].a, keys };
  }
  return out;
}
function joinCutCore(i) { // 기록 없이 i번과 i+1번 컷을 하나로 (앞 컷 번호가 남음)
  const a = C()[i], b = C()[i + 1], La = len(i), Lb = len(i + 1), uPos = P.units.map(x => unitRange(x));
  const dPos = (P.dlg || []).map(d => d.t0 == null ? dlgRange(d) : null);
  a.marks = joinMarks(a.marks, b.marks, La / (La + Lb));
  if (hasSrc(i)) a.srcOut = b.srcOut;
  a.len = r4(La + Lb);
  a.dialog = [...(a.dialog || []), ...(b.dialog || [])];
  const skip = new Set(['id', 'srcIn', 'srcOut', 'len', 'marks', 'dialog', 'status', 'fit', 'src', 'still']);
  for (const k of Object.keys(b)) { if (skip.has(k)) continue; const va = a[k], vb = b[k];
    if (Array.isArray(va) && Array.isArray(vb)) { const seen = new Set(va.map(v => JSON.stringify(v))); a[k] = [...va, ...vb.filter(v => !seen.has(JSON.stringify(v)))]; }
    else if (va == null || va === '') a[k] = clone(vb); }
  if (!hasLinked({ c: a.id })) for (const x of P.audio || []) if (x.link && x.link.c === b.id) x.link.c = a.id;
  MS.cuts.delete(b.id); C().splice(i + 1, 1); layout();
  { const S = srcLen(i); if (S != null && Math.abs(a.len - S) < FR / 2) a.len = null; }
  layout(); P.units.forEach((x, k) => { x.a = posToAnchor(uPos[k][0]); x.b = posToAnchor(uPos[k][1]); });
  (P.dlg || []).forEach((d, k) => { if (dPos[k]) { d.a = posToAnchor(dPos[k][0]); d.b = posToAnchor(dPos[k][1]); } });
}
function joinCuts(ids) { // 고른 컷들(이웃끼리)을 하나로 — 이을 수 없는 곳은 건너뜀
  if (lockGuard('previs')) return;
  const idx = ids.map(id => C().findIndex(c => c.id === id)).filter(i => i >= 0).sort((p, q) => p - q); if (!idx.length) return;
  const pairs = idx.length === 1 ? [idx[0]] : idx.slice(0, -1).filter((v, k) => idx[k + 1] === v + 1);
  const ok = pairs.filter(i => !joinWhy(i)); if (!ok.length) return toast('이을 수 없습니다: ' + (joinWhy(pairs[0]) || '이웃한 컷을 고르세요'), 4000);
  const first = C()[ok[0]].id; histBefore('컷 잇기');
  for (const i of ok.slice().reverse()) joinCutCore(i);
  touch(true); renderTimeline(); renderPane(); applyVideo(true);
  toast(`컷 ${ok.length + 1}개를 하나로 이었습니다 → ${first}${ok.length < pairs.length ? ` (이을 수 없는 ${pairs.length - ok.length}곳은 그대로)` : ''} · Ctrl+Z로 되돌리기`, 4000);
}
// 컷 삭제: 컷을 시나리오에서 빼고 뒤를 당김 (생성 단위는 컷을 따라가고, 뒤쪽 대사·오디오도 같은 만큼 당김)
function cutRemoveCore(i) { // 기록 없이 컷 하나 빼고 뒤를 당김
  const A = ES[i], L = len(i), uPos = P.units.map(x => unitRange(x));
  const sh = t => t >= A + L - 1e-4 ? t - L : t > A ? A : t;
  C().splice(i, 1); layout(); P.units.forEach((x, k) => { x.a = posToAnchor(sh(uPos[k][0])); x.b = posToAnchor(sh(uPos[k][1])); });
  P.units = P.units.filter(x => { const [a, b] = unitRange(x); return b - a > FR; });
  for (const d of P.dlg || []) { const [a, b] = dlgRange(d); if (a >= A + L - 1e-4) { d.t0 = r4(a - L); d.t1 = r4(b - L); } }
  for (const x of P.audio || []) if (x.t0 >= A + L - 1e-4) { x.t0 = r4(x.t0 - L); x.t1 = r4(x.t1 - L); }
  return L;
}
// 컷 추가: 지금 컷 바로 뒤에 빈 컷(3초, 프리비즈 없음)을 끼워 넣고 뒤를 밈
function newCutId(i) { // i번 컷 바로 뒤에 들어갈 새 컷 번호: 맨 뒤면 다음 10 단위(C0040), 중간이면 추가 컷 끝자리(C0030 → C0031 → C0032) · 자리가 없으면 글자(C0039a)
  const c = C()[i], m = /^(.*_C)(\d+)([a-z]*)$/i.exec(c.id), has = id => C().some(x => x.id === id);
  if (m) {
    const n = +m[2]; let hi = Infinity;
    for (let j = i + 1; j < C().length; j++) { const mn = /^(.*_C)(\d+)/i.exec(C()[j].id); if (mn && mn[1] === m[1]) { hi = +mn[2]; break; } }
    const base = Math.floor(n / 10) * 10, ks = hi === Infinity ? [base + 10] : []; for (let k = n + 1; k <= base + 9; k++) ks.push(k); // 컷 번호 규칙: 10 단위가 본 컷, 끝자리는 그 컷 뒤에 급히 넣은 추가 컷(C0031 = 3번 컷 뒤 첫 추가 컷)
    for (const k of ks) { const id = m[1] + String(k).padStart(m[2].length, '0'); if (k > n && k < hi && !has(id)) return id; }
    let ch = 97, id = m[1] + m[2] + 'a'; while (has(id) && ch < 122) id = m[1] + m[2] + String.fromCharCode(++ch); if (!has(id)) return id;
  }
  let id = c.id + 'a', ch = 97; while (has(id)) id = c.id + String.fromCharCode(++ch); return id;
}
function addCutAfter(i, opt = {}) {
  if (isLocked('previs')) { lockGuard('previs'); return; }
  const pre = opt.pre || snapState(), c = C()[i], T = i < 0 ? 0 : ES[i] + len(i), L = 3, uPos = P.units.map(x => unitRange(x));
  const nb = { ...clone(c), id: newCutId(i), desc: '', shot: '', loc: '', snd: '', dialog: [], cast: [], srcIn: null, srcOut: null, src: undefined, still: undefined, fm: undefined, len: L, status: '대기', tool: '', prompt: '', notes: '', refs: [], plan: '', marks: {}, costume: '' };
  C().splice(i + 1, 0, nb); layout();
  const sh = t => t >= T - 1e-4 ? t + L : t;
  P.units.forEach((x, q) => { x.a = posToAnchor(sh(uPos[q][0])); x.b = posToAnchor(sh(uPos[q][1])); });
  for (const d of P.dlg || []) { const [a0, b0] = dlgRange(d); if (a0 >= T - 1e-4) { d.t0 = r4(a0 + L); d.t1 = r4(b0 + L); } }
  for (const x of P.audio || []) if (x.t0 >= T - 1e-4) { x.t0 = r4(x.t0 + L); x.t1 = r4(x.t1 + L); }
  histBefore(`${nb.id} 컷 추가`, pre);
  if (P.lockScen !== false) P.lockScen = false;
  if (opt.quiet) return nb;
  touch(); relayout(); setCut(i + 1, { seek: true }); setTab('cut');
  const d = document.querySelector('#pane-cut [data-cf="desc"]'); if (d) d.focus();
  toast(`${nb.id} 컷을 추가했습니다 — 장면 설명을 적어 주세요 (Ctrl+Z로 되돌리기)`, 3500);
}
function removeCut(i) { const c = C()[i]; msClear(); MS.cuts.add(c.id); deleteSelection(); }
// Alt+끌기로 프리비즈 컷 복사: 놓은 컷 경계(k번째)에 끼워 넣고 뒤를 밈
function dupCutCore(i, k) {
  const c = C()[i], L = len(i), T = k < ES.length ? ES[k] : EDUR, uPos = P.units.map(x => unitRange(x));
  const nb = clone(c); let id; if (k > 0) id = newCutId(k - 1); else { let n = 97; id = c.id + 'a'; while (C().some(x => x.id === id)) id = c.id + String.fromCharCode(++n); } nb.id = id; nb.dialog = []; // 놓인 자리 앞뒤 컷 사이 번호
  C().splice(k, 0, nb); layout();
  const sh = t => t >= T - 1e-4 ? t + L : t;
  P.units.forEach((x, q) => { x.a = posToAnchor(sh(uPos[q][0])); x.b = posToAnchor(sh(uPos[q][1])); });
  for (const d of P.dlg || []) { const [a, b] = dlgRange(d); if (a >= T - 1e-4) { d.t0 = r4(a + L); d.t1 = r4(b + L); } }
  for (const x of P.audio || []) if (x.t0 >= T - 1e-4) { x.t0 = r4(x.t0 + L); x.t1 = r4(x.t1 + L); }
  return { id, T, L };
}
function dupCutAt(i, k, pre) {
  const c = C()[i], { id, T, L } = dupCutCore(i, k);
  histBefore(`${c.id} 컷 복사 → ${id}`, pre);
  msClear(); MS.cuts.add(id); touch(); relayout(); if (tab === 'cut') renderCutPane();
  toast(`${c.id}을(를) ${id}(으)로 복사해 ${fs2(T)}초에 끼워 넣었습니다 — 뒤가 ${fs2(L)}초 밀림 (Ctrl+Z로 되돌리기)`, 4000);
}
// 컷 묶음(i0~i1)을 k번째 컷 경계로 옮김(뒤·앞은 당겨지거나 밀림)
// mode 'all': 그 구간에서 시작하는 생성 단위 · 대사 · 오디오 · 연출 레퍼런스도 함께 / 'cut': 대사만 함께, 나머지는 제자리
function moveCutBlock(i0, i1, k, mode) {
  const S0 = ES[i0], S1 = ES[i1] + len(i1), BL = S1 - S0, T = k < ES.length ? ES[k] : EDUR, NS = k <= i0 ? T : T - BL;
  const sh = t => { if (t >= S0 - 1e-4 && t < S1 - 1e-4) return t - S0 + NS; if (k <= i0) { if (t >= T - 1e-4 && t < S0 - 1e-4) return t + BL; } else if (t >= S1 - 1e-4 && t < T - 1e-4) return t - BL; return t; };
  const mv = (a, b) => { const na = sh(a); return [na, na + (b - a)]; };
  const uPos = P.units.map(x => unitRange(x)), cid = (C()[cur] || {}).id;
  const blk = C().splice(i0, i1 - i0 + 1); C().splice(k <= i0 ? k : k - blk.length, 0, ...blk); layout();
  P.units.forEach((x, q) => { const [ua, ub] = mode === 'all' ? mv(...uPos[q]) : uPos[q]; x.a = posToAnchor(ua); x.b = posToAnchor(ub); });
  for (const d of P.dlg || []) { const [na, nb] = mv(...dlgRange(d)); d.t0 = r4(na); d.t1 = r4(nb); delete d.a; delete d.b; }
  if (mode === 'all') for (const x of P.audio || []) { const [na, nb] = mv(x.t0, x.t1); x.t0 = r4(na); x.t1 = r4(nb); }
  if (cid) cur = Math.max(0, cutIdx(cid));
  return NS;
}
// 컷 목록에서 옮기기: i번 컷을 k번째 자리로, 놓은 곳의 씬으로
function listMoveCut(i, k, scene) {
  const c = C()[i]; if (!c) return; const same = k === i || k === i + 1;
  if (same && c.scene === scene) return; if (lockGuard('previs')) return;
  const pre = snapState(), oid = c.id;
  if (!same) { moveCutBlock(i, i, k, 'cut'); renumberUnits(); }
  c.scene = scene; if (!(P.scenes || []).some(x => x.id === scene)) (P.scenes = P.scenes || []).push({ id: scene, title: '', costume: '' });
  histBefore(`${oid} 컷 옮기기`, pre); touch(); relayout(); renderScenes(); setCut(C().indexOf(c), { seek: true }); renderPane();
  toast(oid === c.id ? `${c.id} 컷을 옮겼습니다 (Ctrl+Z로 되돌리기)` : `${oid} → ${c.id}로 옮겼습니다 — 번호를 다시 매겼습니다 (Ctrl+Z로 되돌리기)`, 3500);
}
const sceneIdx = sc => C().map((c, k) => c.scene === sc ? k : -1).filter(k => k >= 0);
function listMoveScene(sc, k) {
  const ix = sceneIdx(sc); if (!ix.length) return; const i0 = ix[0], i1 = ix[ix.length - 1];
  if (i1 - i0 + 1 !== ix.length) return toast('이 씬의 컷이 떨어져 있어 한 번에 옮길 수 없습니다 — 컷을 먼저 모아 주세요', 4000);
  if (k >= i0 && k <= i1 + 1) return; if (lockGuard('previs')) return;
  const pre = snapState(), cid = (C()[cur] || {}).id; moveCutBlock(i0, i1, k, 'all'); renumberUnits();
  histBefore(`${sc} 씬 옮기기`, pre); const first = C()[k <= i0 ? k : k - ix.length]; touch(); relayout(); renderScenes(); setCut(C().indexOf(first), { seek: true }); renderPane(); applyVideo(true);
  toast(`${sc} 씬을 옮겼습니다${first.scene !== sc ? ` → ${first.scene}` : ''} (Ctrl+Z로 되돌리기)`, 3500);
}
const nextSceneId = () => 'S' + String(Math.max(0, ...(P.scenes || []).map(x => +((/\d+/.exec(x.id) || [0])[0]) || 0), ...C().map(c => +((/\d+/.exec(c.scene || '') || [0])[0]) || 0)) + 1).padStart(2, '0');
// 컷 추가: 씬 · 컷 번호를 적어 넣음 — 없는 씬이면 새 씬, 컷 번호는 그 씬 안의 자리(번호 자동 매기기가 켜져 있으면 놓인 순서대로 다시 매김)
const numOf = (v, re) => { const m = re.exec(String(v || '').trim()); return m ? +m[1] : null; };
const normScene = v => { const n = numOf(v, /^s?\s*0*(\d+)$/i); return n ? 'S' + String(n).padStart(2, '0') : null; };
const normCut = v => { const n = numOf(v, /^c?\s*0*(\d+)$/i); return n ? n : null; };
const cutNo = c => numOf((/_C(\d+)/i.exec(c.id) || [])[1], /^(\d+)$/);
function addCutAt(sceneIn, cutIn) {
  if (isLocked('previs')) { lockGuard('previs'); return false; }
  const sc = normScene(sceneIn); if (!sc) { toast('씬 번호를 숫자로 적어 주세요 (예: S02 또는 2)', 3000); return false; }
  const cn = String(cutIn || '').trim() ? normCut(cutIn) : null; if (String(cutIn || '').trim() && !cn) { toast('컷 번호를 숫자로 적어 주세요 (예: C0030 또는 30)', 3000); return false; }
  const ix = sceneIdx(sc); let k;
  if (ix.length) { const after = cn == null ? [] : ix.filter(i => (cutNo(C()[i]) ?? 0) >= cn); /* 있는 번호를 적으면 그 자리를 차지하고 원래 컷이 뒤로 밀림 */ k = after.length ? after[0] : ix[ix.length - 1] + 1;
    if (cn != null && !numOn()) { const id = `${sc}_C${String(cn).padStart(4, '0')}`; if (C().some(c => c.id === id)) { toast(`${id}는 이미 있습니다 — 다른 번호를 적어 주세요`, 3000); return false; } } }
  else { const sn = +sc.slice(1), j = C().findIndex(c => (numOf(c.scene, /^s?0*(\d+)$/i) ?? 0) > sn); k = j < 0 ? C().length : j; }
  const pre = snapState();
  addCutAfter(Math.max(0, k - 1), { quiet: true, pre });
  let c = C()[Math.max(0, k - 1) + 1];
  if (k === 0) { moveCutBlock(1, 1, 0, 'cut'); c = C()[0]; }
  c.scene = sc; if (!(P.scenes || []).some(x => x.id === sc)) (P.scenes = P.scenes || []).push({ id: sc, title: '', costume: '' });
  if (!numOn()) c.id = `${sc}_C${String(cn ?? ((Math.max(0, ...ix.map(i => cutNo(C()[i]) || 0)) + 10))).padStart(4, '0')}`;
  else if (cn != null) c.id = `${sc}_C${String(cn).padStart(4, '0')}~n`; // 잠깐 붙인 표시 — 아래 번호 다시 매기기에서 끝자리로 본 컷/추가 컷을 가름
  touch(); relayout(); renderScenes(); setCut(C().indexOf(c), { seek: true }); setTab('cut'); renderPane();
  setTimeout(() => { const d = document.querySelector('#pane-cut [data-cf="desc"]'); if (d) d.focus(); }, 60); // Enter가 새 칸에 줄바꿈으로 들어가지 않게 한 박자 뒤
  toast(`${c.id} 컷을 추가했습니다${ix.length ? '' : ' — 새 씬'} (Ctrl+Z로 되돌리기)`, 3500); return true;
}
// ＋ 컷 추가 버튼: 씬 · 컷 번호 칸이 있는 작은 창 (기본값 = 지금 컷 바로 뒤) — Enter로 바로 추가
function addCutAsk(btn) {
  if (isLocked('previs')) { lockGuard('previs'); return; }
  document.getElementById('addCutPop')?.remove();
  const c = C()[cur] || C()[C().length - 1], ix = sceneIdx(c.scene), nx = ix.find(i => i > cur), n0 = cutNo(c) || 0, n1 = nx != null ? cutNo(C()[nx]) : null;
  const defCut = n1 == null ? Math.floor(n0 / 10) * 10 + 10 : n0 % 10 < 9 && n0 + 1 < n1 ? n0 + 1 : n0 + 10, scenes = [...new Set(C().map(x => x.scene))];
  const r = btn.getBoundingClientRect(), el = document.createElement('div'); el.id = 'addCutPop'; el.className = 'addcutpop';
  el.innerHTML = `<div class="acp-t">컷 추가</div><div class="acp-row"><label>씬<input id="acpS" list="acpSL" value="${esc(c.scene || 'S01')}" autocomplete="off"></label><label>컷<input id="acpC" value="C${String(defCut).padStart(4, '0')}" autocomplete="off"></label></div><datalist id="acpSL">${scenes.map(x => `<option value="${esc(x)}">`).join('')}<option value="S${String(scenes.length + 1).padStart(2, '0')}">새 씬</option></datalist>
    <div class="note acp-n">없는 씬 번호를 적으면 새 씬이 됩니다. 끝자리가 0이면 새 컷(C0040 — 뒤 번호가 밀림), 0이 아니면 앞 컷 뒤에 급히 넣는 추가 컷(C0031 = 3번 컷 뒤 첫 추가 컷)입니다.</div><div class="acp-b"><button type="button" class="btn sm" id="acpX">취소</button><button type="button" class="btn sm primary" id="acpGo">추가</button></div>`;
  document.body.appendChild(el);
  const w = el.offsetWidth; el.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.right - w)) + 'px'; el.style.top = Math.min(innerHeight - el.offsetHeight - 8, r.bottom + 6) + 'px';
  const close = () => { el.remove(); document.removeEventListener('pointerdown', out, true); };
  const out = e => { if (!el.contains(e.target)) close(); }; setTimeout(() => document.addEventListener('pointerdown', out, true), 0);
  const go = () => { if (addCutAt($('acpS').value, $('acpC').value)) close(); };
  $('acpGo').onclick = go; $('acpX').onclick = close;
  el.querySelectorAll('input').forEach(i => i.onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); go(); } if (e.key === 'Escape') { e.preventDefault(); close(); } });
  $('acpC').focus(); $('acpC').select();
}
// 컷 정보에서 씬 바꾸기: 그 씬의 맨 앞(뒤쪽 씬) 또는 맨 끝(앞쪽 씬)으로 옮겨 붙임 · '새 씬'은 지금 씬 바로 뒤에 새로
function setCutScene(i, sid) {
  const c = C()[i]; if (!c) return;
  if (sid === '__new') { const ix = sceneIdx(c.scene); if (ix.length === 1) return toast('이 컷만 있는 씬입니다 — 새 씬을 만들 필요가 없습니다', 3500);
    return listMoveCut(i, ix[ix.length - 1] + 1, nextSceneId()); }
  if (sid === c.scene) return; const ix = sceneIdx(sid); if (!ix.length) return;
  listMoveCut(i, ix[0] > i ? ix[0] : ix[ix.length - 1] + 1, sid);
}
// 끄는 동안: 놓을 컷 경계(k)를 찾아 초록 선으로 보여 주고, 끄는 것들을 손을 따라 옮겨 그림
function blkDrag(g, t, label) {
  const S0 = ES[g.i0], BL = ES[g.i1] + len(g.i1) - S0, pts = [...ES, EDUR], want = S0 + (t - g.t0); let k = g.i0, bd = Infinity;
  for (let j = 0; j < pts.length; j++) { if (j > g.i0 && j <= g.i1) continue; const x = Math.abs((j <= g.i0 ? pts[j] : pts[j] - BL) - want); if (x < bd) { bd = x; k = j; } }
  g.k = k; let el = $('insln'); if (!el) { $('tlInner').insertAdjacentHTML('beforeend', '<div id="insln"></div>'); el = $('insln'); }
  const nop = k === g.i0 || k === g.i1 + 1; el.style.left = pts[k] * pps + 'px'; el.style.display = nop ? 'none' : ''; el.dataset.t = label;
  for (const x of g.els || []) x.style.transform = `translateX(${(t - g.t0) * pps}px)`;
}
function blkEls(g, u) {
  const S0 = ES[g.i0], S1 = ES[g.i1] + len(g.i1), inB = v => v >= S0 - 1e-4 && v < S1 - 1e-4, out = [];
  for (let i = g.i0; i <= g.i1; i++) out.push(...tlEl.querySelectorAll(`.trk.thumbs .blk[data-i="${i}"], .trk.thumbs .handle[data-h="${i}"]`));
  for (const d of P.dlg || []) if (inB(dlgRange(d)[0])) out.push(...tlEl.querySelectorAll(`.blk.dl[data-dk="${d.key}"]`));
  if (u) { for (const v of P.units) if (inB(unitRange(v)[0])) out.push(...tlEl.querySelectorAll(`[data-u="${v.id}"], [data-su="${v.id}"]`)); for (const x of P.audio || []) if (inB(x.t0)) out.push(...tlEl.querySelectorAll(`.blk.au[data-ak="${x.key}"]`)); }
  out.forEach(x => x.classList.add('blkmv')); return out;
}
function blkReset(g) { const el = $('insln'); if (el) el.remove(); for (const x of g.els || []) { x.style.transform = ''; x.classList.remove('blkmv'); } }
/* 타임라인 복사 · 붙여넣기: Ctrl+C로 고른 클립을 담고 Ctrl+V로 재생 위치에 붙임.
   영상(3D 프리비즈 컷 · 연출 레퍼런스 · 생성 영상)끼리, 오디오(A1~A3 · 생성 영상 소리)끼리 — 마지막으로 누른 줄에 붙임 */
let TLCB = null;
function tlCopy(quiet) {
  const it = [];
  C().forEach((c, i) => { if (MS.cuts.has(c.id)) it.push({ k: 'v', src: 'cut', id: c.id, t0: ES[i], len: len(i) }); });
  for (const x of P.audio || []) if (MS.auds.has(x.key)) it.push({ k: x.tr === 0 ? 'v' : 'a', src: 'aud', tr: x.tr, file: x.file, name: x.name, t0: x.t0, len: x.t1 - x.t0, in: x.in || 0, dur: x.dur, label: x.label, cname: x.cname });
  for (const u of P.units) { const take = u.pick && (u.takes || []).find(t => t.file === u.pick); if (!take) continue; const [a, b] = takeRange(u);
    if (MS.gens.has(u.key)) it.push({ k: 'v', src: 'gen', file: take.file, name: take.name, t0: a, len: b - a, in: u.tin || 0 });
    if (MS.a1.has(u.key)) it.push({ k: 'a', src: 'gen', tr: 1, file: take.file, name: take.name, t0: a, len: b - a, in: u.tin || 0 }); }
  if (!it.length) return toast('복사할 클립을 먼저 고르세요 (3D 프리비즈 · 연출 레퍼런스 · AI 생성 최종 영상 · 오디오)', 2500);
  const t0 = Math.min(...it.map(x => x.t0)); it.forEach(x => { x.off = x.t0 - t0; }); TLCB = it;
  if (quiet) return it;
  toast(`클립 ${it.length}개 복사 — 붙일 줄을 누르고 재생 위치를 옮긴 뒤 Ctrl+V (영상끼리 · 오디오끼리)`, 3000);
}
function tlPaste(o = {}) { // o.T: 붙일 시간 · o.keep: 원래 줄 그대로 (Alt 끌기 복사) · o.pre: 되돌리기 기준
  if (!TLCB || !TLCB.length) return toast('먼저 클립을 고르고 Ctrl+C로 복사하세요', 2000);
  const vT = !o.keep && ['thumbs', 'vref', 'gen'].includes(lastTrk) ? lastTrk : null, aT = !o.keep && /^aud\d+$/.test(lastTrk || '') ? +lastTrk.slice(3) : null;
  const pre = o.pre || snapState(), T = o.T != null ? Math.max(0, o.T) : et, why = new Set(), added = []; let n = 0; msClear();
  const srcOf = x => { if (x.src !== 'cut') return x; const i = cutIdx(x.id); if (i < 0) return null; const c = C()[i]; if (c.still) return { ...x, file: c.still, name: x.id + ' 3D 프리비즈 이미지', in: 0 }; if (!hasSrc(i) || !srcRel(i)) return null; return { ...x, file: srcRel(i), name: x.id + ' 3D 프리비즈', in: c.srcIn, len: Math.min(x.len, srcLen(i)) }; };
  // 3D 프리비즈 줄: 프리비즈 컷만 — 재생 위치에서 가장 가까운 컷 경계에 끼워 넣음
  const cutsIn = TLCB.filter(x => x.k === 'v' && x.src === 'cut' && (vT || 'thumbs') === 'thumbs');
  if (cutsIn.length) { if (isLocked('previs')) why.add('3D 프리비즈 줄이 잠김'); else { const pts = [...ES, EDUR]; let k = 0; for (let j = 1; j < pts.length; j++) if (Math.abs(pts[j] - T) < Math.abs(pts[k] - T)) k = j;
    for (const x of cutsIn) { const i = cutIdx(x.id); if (i < 0) continue; const r = dupCutCore(i, k); added.push(r.id); MS.cuts.add(r.id); k++; n++; } } }
  for (const x0 of TLCB) {
    if (x0.k === 'v') {
      const tgt = vT || (x0.src === 'gen' ? 'gen' : x0.src === 'cut' ? 'thumbs' : 'vref'); if (tgt === 'thumbs') { if (x0.src !== 'cut') why.add('3D 프리비즈 줄에는 프리비즈 컷만 붙일 수 있음'); continue; }
      const x = srcOf(x0); if (!x) { why.add('3D 프리비즈 영상이 없는 컷'); continue; } const at = r4(T + x.off);
      if (tgt === 'vref') { if (isLocked('a0')) { why.add('연출 레퍼런스 줄이 잠김'); continue; } const nx = { key: 'a' + ukey(), tr: 0, file: x.file, name: x.name, t0: at, t1: r4(at + x.len), in: r4(x.in || 0), dur: x.dur || (strips[x.file] && strips[x.file].duration) || undefined }; if (x.label) nx.label = x.label; if (x.cname) nx.cname = x.cname; P.audio = [...(P.audio || []), nx]; MS.auds.add(nx.key); n++; }
      else { if (isLocked('gen')) { why.add('AI 생성 최종 영상 줄이 잠김'); continue; } const u = unitAt(at + 1e-3); if (!u) { why.add('붙일 자리에 생성 단위가 없음'); continue; }
        if (!(u.takes || []).some(t => t.file === x.file)) u.takes = [...(u.takes || []), { file: x.file, name: x.name }];
        u.pick = x.file; u.tin = r4(x.in || 0); const o = r4(at - unitRange(u)[0]); if (Math.abs(o) < 1e-4) delete u.goff; else u.goff = o; MS.gens.add(u.key); n++; }
    } else {
      const tr = aT || x0.tr || 2; if (isLocked('a' + tr)) { why.add(TRNAME['a' + tr] + ' 줄이 잠김'); continue; } const pl = placeAud(tr, T + x0.off, x0.len), at = r4(pl.t); // 같은 줄 클립과 겹치면 아래 줄로
      const nx = { key: 'a' + ukey(), tr: pl.tr, file: x0.file, name: x0.name, t0: at, t1: r4(at + x0.len), in: r4(x0.in || 0), dur: x0.dur || (WAVES[x0.file] && WAVES[x0.file].dur) || (strips[x0.file] && strips[x0.file].duration) || undefined };
      if (x0.label) nx.label = x0.label; if (x0.cname) nx.cname = x0.cname; P.audio = [...(P.audio || []), nx]; MS.auds.add(nx.key); n++;
    }
  }
  if (!n) return toast('붙이지 못했습니다' + (why.size ? ' — ' + [...why].join(' · ') : ''), 3000);
  if (added.length) renumberUnits();
  histBefore(o.keep ? `클립 ${n}개 Alt 끌어 복사` : `클립 ${n}개 붙여넣기`, pre); refreshAfterFx(); relayout(); markMS(); if (tab === 'cut') renderCutPane();
  toast(`클립 ${n}개를 ${fs2(T)}초에 붙였습니다${why.size ? ' (건너뜀: ' + [...why].join(' · ') + ')' : ''} (Ctrl+Z로 되돌리기)`, 3500);
}
function splitUnitAt(u, t) { if (u.lock) return false; const [a, b] = unitRange(u); if (t < a + FR || t > b - FR) return false; const nu = clone(u); nu.key = ukey(); nu.id = u.id + '_'; nu.a = posToAnchor(t); nu.b = u.b; nu.tin = r4((u.tin || 0) + (t - a)); u.b = posToAnchor(t); P.units.push(nu); return true; }
function splitDlgAt(d, t) { const [a, b] = dlgRange(d); if (t < a + FR || t > b - FR) return false; const nd = clone(d); nd.key = 'd' + ukey(); d.t1 = r4(t); nd.t0 = r4(t); nd.t1 = r4(b); P.dlg.push(nd); return true; }
function splitAudAt(x, t) { if (t < x.t0 + FR || t > x.t1 - FR) return false; const nx = clone(x); nx.key = 'a' + ukey(); delete x.link; delete nx.link; nx.in = r4((x.in || 0) + (t - x.t0) * (x.rate || 1)); nx.t0 = r4(t); x.t1 = r4(t); P.audio.push(nx); return true; } // 자르면 영상과의 연결은 풀림
// 오디오(연출 레퍼런스 포함) 잇기: 같은 줄·같은 파일이 빈틈 없이 이어지는 이웃 클립
function audNext(x, dir) { // dir 1: 뒤, -1: 앞
  return (P.audio || []).find(y => y !== x && y.tr === x.tr && y.file === x.file && Math.abs((y.rate || 1) - (x.rate || 1)) < 1e-3 && (y.row || 0) === (x.row || 0) &&
    (dir > 0 ? Math.abs(y.t0 - x.t1) < FR * 1.5 && Math.abs((y.in || 0) - ((x.in || 0) + (x.t1 - x.t0) * (x.rate || 1))) < FR * 1.5
             : Math.abs(x.t0 - y.t1) < FR * 1.5 && Math.abs((x.in || 0) - ((y.in || 0) + (y.t1 - y.t0) * (y.rate || 1))) < FR * 1.5)) || null;
}
function joinAud(x, dir) {
  const y = audNext(x, dir); if (!y) return toast('이어 붙일 수 있는 이웃 클립이 없습니다 (같은 파일을 잘라 붙어 있는 클립만)', 3500);
  if (lockGuard('a' + x.tr)) return;
  const [p, q] = dir > 0 ? [x, y] : [y, x]; histBefore('클립 잇기');
  p.t1 = q.t1; delete p.link;
  P.audio = P.audio.filter(z => z !== q); MS.auds.delete(q.key);
  touch(true); layout(); renderTimeline(); applyVideo(true); toast('클립 두 개를 하나로 이었습니다 (Ctrl+Z로 되돌리기)');
}
// 생성 영상 조각 잇기: 자른 곳을 없앰 — 옆 조각이 지운 조각이면 되살려 이음
function joinGen(u, i, dir) {
  const tk = tkOf(u), ps = gPieces(u), p = ps[i], q = ps[i + dir]; if (!tk || !p || !q) return false;
  const o = takeRange(u)[0] - (u.tin || 0), lo = Math.min(p.a, q.a) - o, hi = Math.max(p.b, q.b) - o;
  tk.sp = (tk.sp || []).filter(s => s <= lo + 1e-3 || s >= hi - 1e-3);
  tk.gaps = (tk.gaps || []).filter(([x, y]) => !(x >= lo - 1e-3 && y <= hi + 1e-3));
  if (!tk.sp.length) delete tk.sp; if (!tk.gaps.length) delete tk.gaps; return true;
}
// 편집점 찾기: 우클릭한 곳이 이웃한 두 클립 사이(±6px)면 그 자리 — 3D 프리비즈 컷 · 생성 영상 조각 · 오디오 클립
function seamAt(e, trk) {
  if (!trk) return null; const x = laneX(e), near = t => Math.abs(t * pps - x) <= 6;
  if (trk.classList.contains('thumbs')) { for (let i = 0; i + 1 < C().length; i++) if (near(ES[i + 1])) { const why = joinWhy(i);
    return { title: `편집점 ${C()[i].id} | ${C()[i + 1].id}`, why, fn: () => joinCuts([C()[i].id, C()[i + 1].id]) }; } return null; }
  if (trk.classList.contains('gen')) { for (const u of P.units) { if (!u.pick) continue; const ps = gPieces(u);
    for (let i = 0; i + 1 < ps.length; i++) if (near(ps[i].b) && !(ps[i].gone && ps[i + 1].gone)) return { title: `${u.id} 생성 영상 편집점`, fn: () => { if (lockGuard('gen')) return; histBefore(`${u.id} 생성 영상 조각 잇기`); joinGen(u, i, 1); GP = null; touch(); applyVideo(true); toast(`조각을 하나로 이었습니다${ps[i].gone || ps[i + 1].gone ? ' (지운 조각 되살림)' : ''} · Ctrl+Z로 되돌리기`); } }; } return null; }
  if (trk.classList.contains('aud') || trk.classList.contains('vref')) {
    for (const b of trk.querySelectorAll('.blk.au[data-ak]')) { const r = b.getBoundingClientRect(); if (e.clientY < r.top || e.clientY > r.bottom || Math.abs(r.right - e.clientX) > 6) continue;
      const a = (P.audio || []).find(y => y.key === b.dataset.ak); if (a && audNext(a, 1)) return { title: `${a.cname || a.name} 편집점`, fn: () => joinAud(a, 1) }; }
  }
  return null;
}
function razorAt(e) {
  const t = razorT(e), all = e.shiftKey, trk = e.target.closest('.trk'); if (!trk && !all) return;
  const kind = all ? 'all' : trk.classList.contains('thumbs') || trk.classList.contains('stl') ? 'previs' : trk.classList.contains('aud1') && e.target.closest('.blk.au[data-ak]') ? 'a1' : trk.classList.contains('gen') || trk.classList.contains('aud1') ? 'gen' : trk.classList.contains('units') ? 'unit' : trk.classList.contains('dlgs') ? 'dlg' : trk.classList.contains('vref') ? 'a0' : trk.classList.contains('aud2') ? 'a2' : trk.classList.contains('aud3') ? 'a3' : null;
  if (!kind) return;
  const pre = snapState(); let n = 0, cutDone = false; const skipped = new Set();
  const can = tk => { if (isLocked(tk)) { skipped.add(tk); return false; } return true; };
  if ((kind === 'previs' || kind === 'all') && can('previs')) { const i = cutAtE(t); if (splitCutAt(i, t)) { n++; cutDone = true; } }
  if ((kind === 'gen' || kind === 'all') && can('gen')) { const el = e.target.closest('[data-u]'), only = !all && el ? P.units.find(x => x.id === el.dataset.u) : null; for (const u of only ? [only] : P.units) if (splitGenAt(u, t)) n++; } // 생성 영상만 자름 — 생성 단위는 그대로
  if (kind === 'unit' && can('units')) { const u = P.units.find(x => { const [a, b] = unitRange(x); return t > a + FR && t < b - FR; }); if (u && splitUnitAt(u, t)) { n++; renumberUnits(); } }
  if ((kind === 'dlg' || kind === 'all') && can('dlg')) { const el = e.target.closest('.blk.dl[data-dk]'); const list = all ? [...(P.dlg || [])] : el ? [(P.dlg || []).find(d => d.key === el.dataset.dk)].filter(Boolean) : []; for (const d of list) if (splitDlgAt(d, t)) n++; }
  for (let tr = 0; tr <= AMAX; tr++) if ((kind === 'a' + tr || kind === 'all') && can('a' + tr)) { const el = e.target.closest('.blk.au[data-ak]'); const list = all ? (P.audio || []).filter(x => x.tr === tr) : el ? [(P.audio || []).find(x => x.key === el.dataset.ak)].filter(Boolean) : []; for (const x of list) if (splitAudAt(x, t)) n++; }
  if (skipped.size) toast(`잠긴 줄은 건너뜀: ${[...skipped].map(k => TRNAME[k]).join(', ')}`, 2500);
  if (!n) { if (!skipped.size) toast('자를 클립이 없습니다 (클립 안쪽을 누르세요)', 1500); return; }
  histBefore(`자르기 ${n}개 (${fs2(t)}초)`, pre);
  touch(); relayout(); if (tab === 'cut') renderCutPane(); if (tab === 'unit') renderUnitPane(); applyVideo(true);
  toast(`${fs2(t)}초에서 ${n}개를 잘랐습니다 (Ctrl+Z로 되돌리기)`, 2200);
}
/* 공용 우클릭 메뉴: items = [{sec}, {label, on, dis, dot, fn}, {sep:1}, {palette:{cur, fn, custom, reset}}] */
function openMenu(x, y, title, items) {
  closeStMenu();
  const m = document.createElement('div'); m.id = 'stMenu'; m.className = 'ctxmenu'; m.setAttribute('role', 'menu');
  const fns = []; let h = title ? `<div class="ctx-t">${esc(title)}</div>` : '';
  for (const it of items) {
    if (!it) continue;
    if (it.sep) { h += '<div class="ctx-sep"></div>'; continue; }
    if (it.sec) { h += `<div class="ctx-sec">${esc(it.sec)}</div>`; continue; }
    if (it.palette) {
      const pl = it.palette, curC = String(pl.cur || '').toUpperCase();
      h += `<div class="ctx-pal">${PALETTE.map(([n, hx]) => { fns.push(() => pl.fn(hx)); return `<button type="button" class="sw${curC === hx ? ' on' : ''}" data-fi="${fns.length - 1}" title="${n}" style="--sw:${hx}"></button>`; }).join('')}</div>`;
      if (pl.custom) { fns.push(null); h += `<div class="ctx-custom"><label>직접 입력 <input type="color" value="${/^#[0-9a-f]{6}$/i.test(pl.cur || '') ? pl.cur : '#888888'}" data-cfi="${fns.length - 1}"></label><input type="text" maxlength="7" placeholder="#RRGGBB" value="${esc(pl.cur && /^#/.test(pl.cur) ? pl.cur : '')}" data-hfi="${fns.length - 1}"></div>`; fns[fns.length - 1] = pl.fn; }
      if (pl.reset) { fns.push(pl.reset); h += `<button type="button" role="menuitem" data-fi="${fns.length - 1}">${esc(pl.resetLabel || '기본색으로')}</button>`; }
      continue;
    }
    fns.push(it.dis ? null : it.fn);
    h += `<button type="button" role="menuitem" data-fi="${fns.length - 1}" class="${it.on ? 'on' : ''}"${it.dis ? ' disabled' : ''}>${it.dot ? `<i class="dot" style="background:${it.dot}"></i>` : ''}${esc(it.label)}${it.on ? ' ✓' : ''}</button>`;
  }
  m.innerHTML = h; document.body.appendChild(m);
  const r = m.getBoundingClientRect(); m.style.left = Math.max(4, Math.min(x, innerWidth - r.width - 6)) + 'px'; m.style.top = Math.max(4, Math.min(y, innerHeight - r.height - 6)) + 'px';
  m.onclick = e => { const b = e.target.closest('[data-fi]'); if (!b || b.disabled) return; const f = fns[+b.dataset.fi]; closeStMenu(); if (f) f(); };
  const cin = m.querySelector('[data-cfi]'), hin = m.querySelector('[data-hfi]');
  if (cin) { cin.onchange = () => { const f = fns[+cin.dataset.cfi]; closeStMenu(); f(cin.value.toUpperCase()); }; }
  if (hin) { hin.onkeydown = e => { if (e.key === 'Enter') { const v = hin.value.trim(); if (/^#?[0-9a-f]{6}$/i.test(v)) { const f = fns[+hin.dataset.hfi]; closeStMenu(); f(('#' + v.replace('#', '')).toUpperCase()); } else toast('#RRGGBB 형식으로 넣어 주세요', 2500); } }; }
}
// 캐릭터 색 바꾸기 (어디서 바꿔도 앱 전체에 적용)
function charColorMenu(x, y, name) {
  const n = nk(name); if (!n) return;
  if (n === 'cam' || n === '카메라') return openMenu(x, y, '카메라', [{ label: '카메라 색은 검정으로 고정', dis: true }]);
  const cur0 = whoColor(name), has = !!(P.charColors && P.charColors[n]);
  const set = hx => setCharColor(name, hx);
  openMenu(x, y, `${name} 색`, [{ palette: { cur: cur0, fn: set, custom: true, reset: has ? () => set(null) : null } }]);
}
function refreshColors() { const keep = $('tl').scrollLeft; renderTimeline(); $('tl').scrollLeft = keep; renderPane(); }
document.addEventListener('contextmenu', e => {
  const el = e.target.closest('[data-who]'); if (!el || e.defaultPrevented) return;
  e.preventDefault(); charColorMenu(e.clientX, e.clientY, el.dataset.who);
});

/* 상태 바꾸기: 타임라인 ‘상태’ 줄(컷)이나 생성 단위 막대에서 우클릭 */
function closeStMenu() { const m = $('stMenu'); if (m) { m.removeAttribute('id'); m.classList.add('jb-out'); setTimeout(() => m.remove(), 170); } } // 닫을 때만 스르륵
function openUnitSt(X, Y, u) { const cur0 = u.status || '대기'; openStMenu(X, Y, cur0, `${u.id} 상태 (컷 ${unitCuts(u).length}개)`, st => { if (lockGuard('units')) return; histBefore(`${u.id} 상태 → ${st}`); setUnitSt(u, st); touch(); { const keep = tlEl.scrollLeft; renderTimeline(); tlEl.scrollLeft = keep; } if (tab === 'unit') renderUnitPane(); if (tab === 'cut') renderCutPane(); toast(`${u.id} 상태: ${st} (Ctrl+Z로 되돌리기)`); }); }
function openStMenu(x, y, cur0, title, apply, extra = []) { openMenu(x, y, title, [...STATUS.map(st => ({ label: st, on: st === cur0, dot: STC[st], fn: () => { if (st !== cur0) apply(st); } })), ...extra]); }
document.addEventListener('pointerdown', e => { if (!e.target.closest('#stMenu')) closeStMenu(); }, true);
document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('stMenu')) { closeStMenu(); e.stopPropagation(); } }, true);
$('tlInner').addEventListener('contextmenu', e => {
  e.preventDefault(); const X = e.clientX, Y = e.clientY;
  const trk = e.target.closest('.trk'), tk = trk ? [...trk.classList].map(c => TRK_OF[c]).find(Boolean) : null;
  const lockIt = tk ? { label: isLocked(tk) ? `${TRNAME[tk]} 줄 잠금 풀기` : `${TRNAME[tk]} 줄 잠그기`, fn: () => toggleLock(tk) } : null;
  const re = () => { const keep = tlEl.scrollLeft; renderTimeline(); tlEl.scrollLeft = keep; };
  { const sm = seamAt(e, trk); if (sm) return openMenu(X, Y, sm.title, [sm.why ? { label: `⛓ 이을 수 없음 — ${sm.why}`, dis: true } : { label: '⛓ 하나로 잇기', fn: () => { sm.fn(); re(); } }, ...(lockIt ? [{ sep: 1 }, lockIt] : [])]); }
  const pal = (cur0, kind, obj, resetLabel) => { const tg = labelTargets(kind, obj); return [{ sec: `레이블 색${tg.length > 1 ? ` — 선택한 ${tg.length}개` : ''}` }, { palette: { cur: cur0, fn: hx => applyLabel(tg, hx), reset: () => applyLabel(tg, null) } }]; };
  // 우클릭한 막대를 고름 (프리미어처럼) — 이미 여러 개 선택 안에 있으면 그대로
  { const ukeyOf = id => (P.units.find(u => u.id === id) || {}).key; let pk = null;
    const t1 = e.target.closest('.trk.thumbs .blk[data-i]'), t2 = e.target.closest('.trk.gen .blk.gv[data-u]'), t3 = e.target.closest('.trk.units .blk.un[data-u]'), t4 = e.target.closest('.blk.dl[data-dk]'), t5 = e.target.closest('.blk.au[data-ak]'), t6 = e.target.closest('.blk.a1[data-u]');
    if (t1) pk = ['cut', C()[+t1.dataset.i].id]; else if (t2) pk = ['gen', ukeyOf(t2.dataset.u)]; else if (t3) pk = ['unit', ukeyOf(t3.dataset.u)]; else if (t4) pk = ['dlg', t4.dataset.dk]; else if (t5) pk = ['aud', t5.dataset.ak]; else if (t6) pk = ['a1', ukeyOf(t6.dataset.u)];
    if (pk && pk[1] && !MS[msOf[pk[0]]].has(pk[1])) msOnly(pk[0], pk[1]); }
  // 삭제 메뉴: 우클릭한 것이 여러 개 선택 안에 있으면 선택 전체, 아니면 그것 하나
  const delIt = (kind, key, one) => { const inSel = MS[msOf[kind]].has(key) && msSize() > 1; if (inSel) return [{ label: `🗑 선택한 ${msSize()}개 삭제 (Delete)`, fn: deleteSelection }, { sep: 1 }]; if (!one) return []; return [{ label: `🗑 ${one} (Delete)`, fn: () => { msOnly(kind, key); deleteSelection(); } }, { sep: 1 }]; };
  if (e.target.closest('.lbl')) { if (lockIt) openMenu(X, Y, TRNAME[tk] + ' 줄', [lockIt]); return; }
  const sbu = e.target.closest('.trk.stl .blk[data-su]'); if (sbu) { const u = P.units.find(x => x.id === sbu.dataset.su); if (u) openUnitSt(X, Y, u); return; }
  const sb = e.target.closest('.trk.stl .blk[data-i]');
  if (sb) {
    const i = +sb.dataset.i, c = C()[i], many = MS.cuts.has(c.id) && MS.cuts.size > 1, list = many ? C().filter(x => MS.cuts.has(x.id)) : [c];
    openStMenu(X, Y, c.status || '대기', many ? `컷 ${list.length}개 상태` : `${c.id} 상태`, st => { histBefore(`${many ? list.length + '컷' : c.id} 상태 → ${st}`); for (const x of list) x.status = st; touch(); re(); if (tab === 'cut') renderCutPane(); toast(`${many ? list.length + '컷' : c.id} 상태: ${st} (Ctrl+Z로 되돌리기)`); });
    return;
  }
  const th = e.target.closest('.trk.thumbs .blk[data-i]');
  if (th) { const c = C()[+th.dataset.i], i = +th.dataset.i, sel = MS.cuts.has(c.id) && MS.cuts.size > 1 ? C().filter(x => MS.cuts.has(x.id)) : [c]; const lk = sel.map(x => ({ c: x.id })).filter(l => linkSpan({ link: l }) && !hasLinked(l)); return openMenu(X, Y, `${c.id} (프리비즈)`, [...delIt('cut', c.id, '컷 삭제 — 뒤가 당겨짐'), ...(lk.length ? [{ label: `🔊 ${sel.length > 1 ? `고른 컷 ${lk.length}개의 ` : ''}영상 소리를 오디오 줄에 넣기`, fn: () => linkAudioFor(lk) }] : []), renIt(c, c.id, '3D 프리비즈 클립'), ...(sel.some(x => canAutoSplit(C().indexOf(x))) ? [{ label: `✂ 장면이 바뀌는 곳마다 컷 자동 나누기${sel.length > 1 ? ` (고른 컷 ${sel.length}개)` : ''}`, fn: () => autoSplitCuts(sel.map(x => C().indexOf(x))) }] : []), ...((hasSrc(i) && srcUrl(i)) || c.still ? fitMenu(c, c.id) : []), ...(hasSrc(i) ? [{ label: '3D 프리비즈만 빼기 (컷은 남기고 검은 화면)', fn: () => deleteReel(i) }] : []), ...(c.still ? [{ label: '넣은 이미지 빼기', fn: () => { if (lockGuard('previs')) return; histBefore(`${c.id} 이미지 빼기`); delete c.still; touch(); re(); applyVideo(true); } }] : []), { sep: 1 }, ...pal(labelCut(c), 'cut', c), { sep: 1 }, lockIt]); }
  const gb = e.target.closest('.trk.gen .blk[data-u]');
  if (gb) { const u = P.units.find(x => x.id === gb.dataset.u); if (!u) return; return openMenu(X, Y, `${u.id} AI 생성 최종 영상`, [...(u.pick ? delIt('gen', u.key, 'AI 생성 최종 영상 빼기 (파일은 남음)') : []), ...(u.pick ? (() => { const tk = (u.takes || []).find(t => t.file === u.pick); return tk ? [renIt(tk, u.id + ' · ' + tk.name, 'AI 생성 최종 영상'), ...(tk.sp || tk.gaps ? [{ label: '↺ 생성 영상 자른 곳·지운 조각 모두 되돌리기', fn: () => { if (lockGuard('gen')) return; histBefore(`${u.id} 생성 영상 자르기 되돌리기`); delete tk.sp; delete tk.gaps; GP = null; touch(); re(); applyVideo(true); } }] : []), ...(u.noAudio && !isImgF(tk.file) ? [{ label: '🔈 소리 다시 넣기 (A1)', fn: () => { if (lockGuard('a1')) return; histBefore(`${u.id} 소리 다시 넣기`); delete u.noAudio; touch(); re(); applyVideo(true); } }] : [])] : []; })() : []), ...(u.pick ? fitMenu(u, u.id + ' 생성 영상') : []), ...pal(labelGen(u), 'gen', u), { sep: 1 }, lockIt]); }
  const ub = e.target.closest('.trk.units .blk[data-u]');
  if (ub) {
    const u = P.units.find(x => x.id === ub.dataset.u); if (!u) return; const cur0 = u.status || '대기';
    return openMenu(X, Y, `${u.id}`, [{ label: u.lock ? '이 생성 단위 잠금 풀기' : '이 생성 단위만 묶음 잠그기', fn: () => toggleULock(u) }, ...(u.lock ? [] : delIt('unit', u.key, '생성 단위 삭제')), { sec: '상태' }, ...STATUS.map(st => ({ label: st, on: st === cur0, dot: STC[st], fn: () => { if (st === cur0 || lockGuard('units')) return; histBefore(`${u.id} 상태 → ${st}`); setUnitSt(u, st); touch(); re(); if (tab === 'unit') renderUnitPane(); } })), { sep: 1 }, ...pal(labelUnit(u), 'unit', u), { sep: 1 }, lockIt]);
  }
  if (e.target.closest('.trk.units')) {
    const t = laneX(e) / pps, sp = msSpan();
    return openMenu(X, Y, '생성 단위', [{ label: `＋ 여기에 생성 단위 추가 (${limOf(curTool()).pr.name})`, fn: () => addUnitAt(t) }, { label: sp ? `＋ 선택한 구간으로 생성 단위 만들기 (${fs2(sp[1] - sp[0])}초)` : '＋ 선택한 구간으로 만들기 — 먼저 끌어서 고르기', dis: !sp, fn: addUnitFromSel }, { sep: 1 }, lockIt]);
  }
  const vb = e.target.closest('.trk.vref .blk.au[data-ak]');
  if (vb) { const x = (P.audio || []).find(y => y.key === vb.dataset.ak); if (!x) return; return openMenu(X, Y, x.name, [...delIt('aud', x.key, '연출 레퍼런스 삭제'), ...(!isImgF(x.file) && !hasLinked({ v: x.key }) ? [{ label: '🔊 이 영상 소리를 오디오 줄에 넣기', fn: () => linkAudioFor([{ v: x.key }]) }] : []), renIt(x, x.name, '연출 레퍼런스'), ...fitMenu(x, x.name), { sep: 1 }, ...pal(labelAud(x), 'aud', x), { sep: 1 }, lockIt]); }
  if (e.target.closest('.trk.vref')) return openMenu(X, Y, '연출 레퍼런스 줄', [lockIt, { sep: 1 }, { label: '참고 영상은 왼쪽 파일 패널이나 탐색기에서 여기로 끌어다 놓으세요', dis: true }]);
  const mbtn = e.target.closest('.trk.aud');
  if (mbtn) {
    const tk = TRK_OF[[...mbtn.classList].find(c => /^aud\d$/.test(c))], mu = !!(P.amute && P.amute[tk]);
    const muteIt = { label: mu ? `🔈 ${TRNAME[tk]} 소리 켜기` : `🔇 ${TRNAME[tk]} 음소거`, fn: () => { histBefore(`${TRNAME[tk]} ${mu ? '소리 켜기' : '음소거'}`); P.amute = { ...(P.amute || {}), [tk]: !mu }; touch(); re(); applyVideo(true); } };
    const a1b = e.target.closest('.blk.a1[data-u]'), ab = e.target.closest('.blk.au[data-ak]');
    if (a1b) { const u = P.units.find(x => x.id === a1b.dataset.u); if (!u) return; return openMenu(X, Y, `${u.id} 생성 영상 소리`, [...(MS.a1.has(u.key) && msSize() > 1 ? delIt('a1', u.key, '') : []), ...(() => { const tk = (u.takes || []).find(t => t.file === u.pick); return tk ? [renIt(tk, u.id + ' · ' + tk.name, 'AI 생성 최종 영상')] : []; })(), ...(u.noAudio ? [{ label: '🔈 소리 다시 넣기', fn: () => { if (lockGuard('a1')) return; histBefore(`${u.id} 소리 다시 넣기`); delete u.noAudio; touch(); re(); applyVideo(true); } }] : [{ label: '소리 빼기', fn: () => { if (lockGuard('a1')) return; histBefore(`${u.id} 소리 빼기`); u.noAudio = true; touch(); re(); applyVideo(true); } }]), { sep: 1 }, ...pal(labelA1(u), 'a1', u), { sep: 1 }, muteIt, lockIt]); }
    if (ab) { const x = (P.audio || []).find(y => y.key === ab.dataset.ak); if (!x) return; return openMenu(X, Y, x.cname || x.name, [...delIt('aud', x.key, '오디오 삭제'), renIt(x, x.name, '오디오'), { label: '내려받기', fn: () => api.mbReveal(INFO.dir + (mbSep ? mbSep() : '\\') + x.file.split('/').join(mbSep ? mbSep() : '\\')) }, { sep: 1 }, ...pal(labelAud(x), 'aud', x), { sep: 1 }, muteIt, lockIt]); }
    const allL = allVideoLinks().filter(l => !hasLinked(l));
    return openMenu(X, Y, TRNAME[tk], [muteIt, lockIt, { sep: 1 }, { label: allL.length ? `🔊 3D 프리비즈 · 연출 레퍼런스 영상 소리 모두 넣기 (${allL.length}개)` : '🔊 영상 소리는 모두 들어가 있습니다', dis: !allL.length, fn: () => linkAudioFor(allL) }, ...(tk !== 'a1' ? [{ label: '오디오는 왼쪽 파일 패널이나 탐색기에서 여기로 끌어다 놓으세요', dis: true }] : [])]);
  }
  const db = e.target.closest('.blk.dl[data-dk]');
  if (db) { const d = (P.dlg || []).find(x => x.key === db.dataset.dk); if (!d) return; const items = pal(labelDlg(d), 'dlg', d); items[1].palette.resetLabel = '인물 색으로'; return openMenu(X, Y, `${d.who} 대사`, [...delIt('dlg', d.key, '대사 삭제'), ...items, { sep: 1 }, lockIt]); }
  if (lockIt) openMenu(X, Y, TRNAME[tk] + ' 줄', [lockIt]);
});

/* scrubbing + trimming + unit drawing */
const tlEl = $('tl');
let tlMode = null, tlWas = false, tlMoved = false, udraw = null, ddrag = null, adrag = null, cdup = null, mcopy = null, gdrag = null, cmove = null, lastTrk = null;
// 대사 끝을 컷 경계·다른 대사 끝·재생 위치에 붙임 (Alt는 안 붙임)
// 스냅: 컷 경계·끝·재생 선·생성 단위 끝·대사 끝 (12px 안이면 붙음, 붙은 곳에 세로선 표시)
let snapHitT = null; const SNAPPX = 12;
function snapPts(selfD, selfU) { const pts = [...ES, EDUR, et]; for (const u of P.units || []) if (u !== selfU) pts.push(...unitRange(u)); for (const d of P.dlg || []) if (d !== selfD) pts.push(...dlgRange(d)); for (const x of P.audio || []) if (x !== selfD) pts.push(x.t0, x.t1); return pts; }
function snapAt(t, free, selfD, selfU) { if (free || !SNAP) return { t: snapF(t), hit: null }; let best = null, bd = SNAPPX / pps; for (const q of snapPts(selfD, selfU)) { const x = Math.abs(q - t); if (x < bd) { bd = x; best = q; } } return best == null ? { t: snapF(t), hit: null } : { t: best, hit: best }; }
function showSnap(h) { snapHitT = h; const el = $('snapline'); if (h == null) { if (el) el.remove(); return; } if (el) el.style.left = (h * pps) + 'px'; }
function snapDlg(t, free, self) { const r = snapAt(t, free, self, null); showSnap(r.hit); return r.t; }
function snapMove(na, L, free, selfD, selfU) { const A = snapAt(na, free, selfD, selfU), B = snapAt(na + L, free, selfD, selfU); let r;
  if (A.hit != null && (B.hit == null || Math.abs(A.hit - na) <= Math.abs(B.hit - (na + L)))) r = { t: A.t, hit: A.hit }; else if (B.hit != null) r = { t: B.t - L, hit: B.hit }; else r = { t: snapF(na), hit: null };
  showSnap(r.hit); return r.t; }
// 재생 선을 끌다가 타임라인 왼쪽·오른쪽 끝으로 가면 그 방향으로 계속 스크롤 (프리미어처럼)
let scrubX = 0, scrubRAF = 0;
function scrubAuto() {
  cancelAnimationFrame(scrubRAF);
  const step = () => {
    if (tlMode !== 'scrub') { scrubRAF = 0; return; }
    const r = tlEl.getBoundingClientRect(), L = r.left + 104, R = r.right - (tlEl.offsetWidth - tlEl.clientWidth) - 2, Z = 40;
    let v = 0;
    if (scrubX > R - Z) v = Math.min(60, (scrubX - (R - Z)) * 0.6);
    else if (scrubX < L + Z) v = -Math.min(60, ((L + Z) - scrubX) * 0.6);
    if (v) {
      const before = tlEl.scrollLeft; tlEl.scrollLeft = before + v;
      if (tlEl.scrollLeft !== before) { const lr = $('tlInner').querySelector('.ruler .lane').getBoundingClientRect(); seekE(Math.max(0, Math.min(PEND, (Math.max(L, Math.min(R, scrubX)) - lr.left) / pps))); }
    }
    scrubRAF = requestAnimationFrame(step);
  };
  scrubRAF = requestAnimationFrame(step);
}
/* 여러 개 선택한 상태에서 그중 하나를 끌면 함께 이동 (생성 단위·생성 영상·A1·대사·오디오 — 프리비즈 컷은 순서로 정해지므로 제외) */
const msUnitSel = u => MS.units.has(u.key) || MS.gens.has(u.key) || MS.a1.has(u.key);
function grpStart(obj) {
  const sel = (P.units.includes(obj) && msUnitSel(obj)) || ((P.dlg || []).includes(obj) && MS.dlgs.has(obj.key)) || ((P.audio || []).includes(obj) && MS.auds.has(obj.key));
  if (!sel) return null; const items = [];
  if (!isLocked('units')) for (const u of P.units) if (u !== obj && MS.units.has(u.key)) { const [a, b] = unitRange(u); items.push({ k: 'unit', o: u, a, b }); }
  // 생성 영상(또는 그 소리 A1)만 고른 것: 생성 단위는 두고 영상 위치(goff)만 함께 옮김
  if (!isLocked('gen')) for (const u of P.units) if (u !== obj && !MS.units.has(u.key) && (MS.gens.has(u.key) || MS.a1.has(u.key)) && u.pick) { const [a, b] = takeRange(u); items.push({ k: 'take', o: u, a, b, g0: u.goff || 0 }); }
  if (!isLocked('dlg')) for (const d of P.dlg || []) if (d !== obj && MS.dlgs.has(d.key)) { const [a, b] = dlgRange(d); items.push({ k: 'dlg', o: d, a, b }); }
  for (const x of P.audio || []) if (x !== obj && MS.auds.has(x.key) && !isLocked('a' + x.tr)) items.push({ k: 'aud', o: x, a: x.t0, b: x.t1 });
  return items.length ? items : null;
}
// 끄는 것(a0~b0)과 함께 움직이는 것들이 타임라인 밖으로 나가지 않게 이동량을 제한
function grpClamp(items, a0, b0, isUnit, d) { let lo = -a0, hi = isUnit ? EDUR - b0 : Infinity; for (const it of items) { lo = Math.max(lo, -it.a); if (it.k === 'unit') hi = Math.min(hi, EDUR - it.b); } return Math.max(lo, Math.min(hi, d)); }
function grpApply(items, d) { for (const it of items) { if (it.o && it.o.link && Math.abs(d) > 1e-4 && !(it.o.link.v && items.some(j => j.o && j.o.key === it.o.link.v))) { delete it.o.link; delete it.o.rate; } if (it.k === 'take') { it.o.goff = r4(it.g0 + d); if (Math.abs(it.o.goff) < 1e-4) delete it.o.goff; continue; } if (it.k === 'unit') { it.o.a = posToAnchor(it.a + d); it.o.b = posToAnchor(it.b + d); } else { it.o.t0 = r4(it.a + d); it.o.t1 = r4(it.b + d); if (it.k === 'dlg') { delete it.o.a; delete it.o.b; } } } }
// 생성 단위 묶음 잠금: 단위 안의 클립을 잡아도 그 단위 묶음째 끌기 시작 (안 움직이고 놓으면 그냥 클릭)
function startBundle(e, u) {
  if (!u || !uLocked(u) || isLocked('previs') || e.altKey || e.ctrlKey || e.shiftKey || e.metaKey) return false;
  const cs = unitCuts(u); if (!cs.length) return false; const [a, b] = unitRange(u);
  udraw = { u, copy: false, lazy: true, pid: e.pointerId, grp: null, t0: laneX(e) / pps, a, b, pre: snapState(), ev: {}, locked: false, blk: true, i0: cs[0], i1: cs[cs.length - 1] }; tlMode = 'umove'; return true;
}
const unitOfCut = i => P.units.find(v => unitCuts(v).includes(i)) || null;
function laneX(e) { const r = $('tlInner').querySelector('.ruler .lane').getBoundingClientRect(); return e.clientX - r.left; }
function snapEdge(t, free, selfU) { const r = snapAt(t, free, null, selfU || null); showSnap(r.hit); return r.t; }
tlEl.addEventListener('pointerdown', e => {
  { const tk = e.target.closest('.trk'); if (tk) lastTrk = [...tk.classList].find(c => TRK_OF[c]) || lastTrk; }
  if (e.button > 0) return; tlMoved = false;
  if (e.target.closest('[data-ulock]')) return;
  if (e.altKey && msSize() > 1) { const sb = e.target.closest('.blk.msel'); if (sb && !sb.closest('.trk.units') && !sb.closest('.blk.dl')) {
    const keepCB = TLCB, it = tlCopy(true); TLCB = keepCB; if (it && it.length) {
      const ghosts = [...$('tlInner').querySelectorAll('.blk.msel')].filter(b => !b.closest('.trk.units') && !b.classList.contains('dl')).map(b => { const g = b.cloneNode(true); g.classList.add('mcghost'); g.classList.remove('msel'); b.parentElement.appendChild(g); return { g, l: b.offsetLeft }; });
      mcopy = { x0: laneX(e), it, ghosts, t0: Math.min(...it.map(x => x.t0)), dt: 0, pre: snapState() }; tlMode = 'mcopy'; try { tlEl.setPointerCapture(e.pointerId); } catch {} e.preventDefault(); return; } } }
  const h = e.target.closest('.handle');
  if (h && isLocked('previs')) { lockGuard('previs'); e.preventDefault(); return; }
  if (h) { const i = +h.dataset.h; const now = performance.now();
    if (lastHandleDown && lastHandleDown.i === i && now - lastHandleDown.t < 400) { lastHandleDown = null; if (C()[i].len != null && hasSrc(i)) { lenBefore(); setLen(i, null); touch(); relayout(); if (tab === 'cut') renderCutPane(); toast(`${C()[i].id} 원래 길이로 (Ctrl+Z로 취소)`); } e.preventDefault(); return; }
    lastHandleDown = { i, t: now }; tlWas = playing; if (playing) setPlaying(false); trim = { i, len: len(i), x0: laneX(e), l0: len(i) }; tlMode = 'trim'; tlEl.setPointerCapture(e.pointerId); document.body.classList.add('dragging'); e.preventDefault(); return; }
  const dk = e.target.closest('[data-dk]');
  if (dk && !e.target.closest('.dh')) { const d0 = (P.dlg || []).find(x => x.key === dk.dataset.dk); if (d0 && startBundle(e, unitAt(dlgRange(d0)[0] + 1e-3))) return; }
  if (dk) { let d = (P.dlg || []).find(x => x.key === dk.dataset.dk); if (d) { const dh = e.target.closest('.dh'); const [a, b] = dlgRange(d); const pre = snapState(), copy = e.altKey && !dh && !isLocked('dlg'), orig = d; if (copy) { const nd = clone(d); nd.key = 'd' + ukey(); nd.t0 = r4(a); nd.t1 = r4(b); delete nd.a; delete nd.b; P.dlg.push(nd); d = nd; } ddrag = { d, copy, orig, edge: dh ? dh.dataset.dh : null, grp: !dh && !copy ? grpStart(d) : null, t0: laneX(e) / pps, a, b, pre, ev: { ctrlKey: e.ctrlKey, shiftKey: e.shiftKey, metaKey: e.metaKey }, locked: isLocked('dlg') }; tlMode = 'dlg'; tlEl.setPointerCapture(e.pointerId); e.preventDefault(); return; } }
  const ak = e.target.closest('.blk.au[data-ak]');
  if (ak) { let x = (P.audio || []).find(y => y.key === ak.dataset.ak); if (x && !e.target.closest('[data-ah]') && startBundle(e, unitAt(x.t0 + 1e-3))) return; if (x) { const eh = e.target.closest('[data-ah]'); const pre0 = snapState(), copy = e.altKey && !eh && !isLocked('a' + x.tr); if (copy) { const nx = clone(x); nx.key = 'a' + ukey(); delete nx.link; delete nx.rate; P.audio.push(nx); x = nx; } adrag = { x, copy, pre0, room: edgeRoom(x), edge: eh ? eh.dataset.ah : null, grp: !eh && !copy ? grpStart(x) : null, t0: laneX(e) / pps, a: x.t0, b: x.t1, in0: x.in || 0, tr0: x.tr, pre: pre0, ev: { ctrlKey: e.ctrlKey, shiftKey: e.shiftKey, metaKey: e.metaKey }, locked: isLocked('a' + x.tr) }; tlMode = 'aud'; tlEl.setPointerCapture(e.pointerId); e.preventDefault(); return; } }
  const uh = e.target.closest('.uh');
  if (uh && uLocked(P.units.find(x => x.id === uh.closest('[data-u]').dataset.u))) { uGuard(P.units.find(x => x.id === uh.closest('[data-u]').dataset.u)); e.preventDefault(); return; }
  if (uh) { const u = P.units.find(x => x.id === uh.closest('[data-u]').dataset.u); udraw = { u, edge: uh.dataset.uh, pre: snapState() }; tlMode = 'uedge'; tlEl.setPointerCapture(e.pointerId); document.body.classList.add('dragging'); e.preventDefault(); return; }
  if (e.altKey && !isLocked('previs')) { const thb = e.target.closest('.trk.thumbs .blk[data-i]'); if (thb) { cdup = { i: +thb.dataset.i, pre: snapState(), k: null }; tlMode = 'cdup'; tlEl.setPointerCapture(e.pointerId); e.preventDefault(); return; } }
  const plain = !e.altKey && !e.ctrlKey && !e.shiftKey && !e.metaKey;
  // 3D 프리비즈 클립 끌기: 그 컷 하나를 다른 컷 경계로 옮김 (대사는 함께, 생성 단위·오디오는 제자리)
  { const thb = plain && e.target.closest('.trk.thumbs .blk[data-i]'); if (thb && startBundle(e, unitOfCut(+thb.dataset.i))) return; if (thb) { cmove = { i0: +thb.dataset.i, i1: +thb.dataset.i, t0: laneX(e) / pps, pid: e.pointerId, pre: snapState(), locked: isLocked('previs') }; tlMode = 'cmove'; return; } }
  // 생성 영상 · A1의 생성 영상 소리 끌기: 생성 단위는 두고 생성 영상만 옮김
  { const gb = plain && e.target.closest('.trk.gen .blk.gv[data-u], .trk.aud1 .blk.a1[data-u]'), gu = gb && P.units.find(x => x.id === gb.dataset.u);
    if (gu && startBundle(e, gu)) return;
    if (gu && !(msSize() > 1 && MS.units.has(gu.key))) { const [a, b] = takeRange(gu); gdrag = { u: gu, a, b, o0: gu.goff || 0, t0: laneX(e) / pps, pid: e.pointerId, pre: snapState(), locked: isLocked('gen'), grp: msSize() > 1 && msUnitSel(gu) ? grpStart(gu) : null }; tlMode = 'gmove'; return; } }
  let ub = e.target.closest('.trk.units [data-u]') || (e.altKey ? e.target.closest('.trk.gen [data-u], .trk.aud1 [data-u]') : null);
  // 생성 영상·A1 줄: 여러 개 선택된 것 중 하나를 잡으면 함께 이동
  let lazy = false;
  if (!ub && !e.altKey && msSize() > 1) { const gb = e.target.closest('.trk.gen .blk.gv[data-u], .blk.a1[data-u]'); const gu = gb && P.units.find(x => x.id === gb.dataset.u); if (gu && MS.units.has(gu.key)) { ub = gb; lazy = true; } }
  if (ub) { let u = P.units.find(x => x.id === ub.dataset.u); if (u) { const [a, b] = unitRange(u); const pre = snapState(), copy = e.altKey && !isLocked('units'); if (copy) { const nu = clone(u); nu.key = ukey(); nu.id = u.id + '+'; delete nu.lock; P.units.push(nu); u = nu; } udraw = { u, copy, lazy, pid: e.pointerId, grp: copy ? null : grpStart(u), t0: laneX(e) / pps, a, b, pre, ev: { ctrlKey: e.ctrlKey, shiftKey: e.shiftKey, metaKey: e.metaKey }, locked: copy ? isLocked('units') : uLocked(u) }; tlMode = 'umove';
    // 생성 단위 줄을 잠그면(묶음): 단위를 끌 때 그 단위가 덮는 컷 묶음째(프리비즈 · 연출 레퍼런스 · 생성 영상 · 대사 · 오디오) 다른 컷 경계로 옮김. 풀려 있으면 단위만 옮김
    if (udraw.locked && !copy && !lazy && !isLocked('previs') && ub.closest('.trk.units')) { const cs = unitCuts(u); if (cs.length) { udraw.blk = true; udraw.i0 = cs[0]; udraw.i1 = cs[cs.length - 1]; udraw.locked = false; udraw.grp = null; } } if (!lazy) tlEl.setPointerCapture(e.pointerId); return; } }
  if (e.target.closest('.ruler .lane') || e.target.closest('#ph')) { tlMode = 'scrub'; scrubX = e.clientX; scrubAuto(); tlWas = playing; if (playing) setPlaying(false); tlEl.setPointerCapture(e.pointerId); seekE(laneX(e) / pps); e.preventDefault(); }
});
// 드래그 박스로 여러 개 고르기: 빈 곳·프리비즈·생성 영상·상태·씬 줄에서 끌기 시작
tlEl.addEventListener('pointerdown', e => {
  if (e.button > 0 || tlMode) return;
  const inTl = e.target === $('tlInner') || e.target === tlEl; // 줄 아래 · 끝난 뒤의 빈 곳에서도 시작
  if ((!e.target.closest('.trk') && !inTl) || e.target.closest('.ruler') || e.target.closest('.lbl')) return;
  const ib = $('tlInner').getBoundingClientRect();
  mq = { x0: e.clientX - ib.left, y0: e.clientY - ib.top, add: e.ctrlKey || e.shiftKey || e.metaKey, base: e.ctrlKey || e.shiftKey || e.metaKey ? Object.fromEntries(Object.entries(MS).map(([k, v]) => [k, new Set(v)])) : null, pid: e.pointerId, on: false };
  tlMode = 'mq';
});
let mq = null;
function mqUpdate(e) {
  const inner = $('tlInner'), ib = inner.getBoundingClientRect(), x1 = e.clientX - ib.left, y1 = e.clientY - ib.top;
  const L = Math.min(mq.x0, x1), T = Math.min(mq.y0, y1), R = Math.max(mq.x0, x1), B = Math.max(mq.y0, y1);
  let box = $('mqbox'); if (!box) { inner.insertAdjacentHTML('beforeend', '<div id="mqbox"></div>'); box = $('mqbox'); }
  Object.assign(box.style, { left: L + 'px', top: T + 'px', width: (R - L) + 'px', height: (B - T) + 'px' });
  for (const k in MS) { MS[k].clear(); if (mq.base) for (const v of mq.base[k]) MS[k].add(v); }
  const hit = el => { const r = el.getBoundingClientRect(), l = r.left - ib.left, t = r.top - ib.top; return l < R && l + r.width > L && t < B && t + r.height > T; };
  const ukey = id => (P.units.find(u => u.id === id) || {}).key;
  inner.querySelectorAll('.trk.thumbs .blk[data-i]').forEach(b => { if (hit(b)) MS.cuts.add(C()[+b.dataset.i].id); });
  inner.querySelectorAll('.trk.gen .blk.gv[data-u]').forEach(b => { if (hit(b)) MS.gens.add(ukey(b.dataset.u)); });
  inner.querySelectorAll('.trk.units .blk.un[data-u]').forEach(b => { if (hit(b)) MS.units.add(ukey(b.dataset.u)); });
  inner.querySelectorAll('.blk.dl[data-dk]').forEach(b => { if (hit(b)) MS.dlgs.add(b.dataset.dk); });
  inner.querySelectorAll('.blk.au[data-ak]').forEach(b => { if (hit(b)) MS.auds.add(b.dataset.ak); });
  inner.querySelectorAll('.blk.a1[data-u]').forEach(b => { if (hit(b)) MS.a1.add(ukey(b.dataset.u)); });
  markMS();
}
tlEl.addEventListener('pointermove', e => {
  if (tlMode === 'mq' && mq) {
    const ib = $('tlInner').getBoundingClientRect();
    if (!mq.on) { if (Math.hypot(e.clientX - ib.left - mq.x0, e.clientY - ib.top - mq.y0) < 5) return; mq.on = true; tlMoved = true; try { tlEl.setPointerCapture(mq.pid); } catch {} document.body.classList.add('dragging'); }
    mqUpdate(e); return;
  }
  if (!tlMode) return; tlMoved = true;
  if (tlMode === 'scrub') { scrubX = e.clientX; seekE(Math.max(0, Math.min(PEND, laneX(e) / pps))); }
  else if (tlMode === 'dlg') {
    const g = ddrag, t = laneX(e) / pps, MIN = .2;
    if (g.locked) { if (!g.warned && Math.abs(t - g.t0) * pps > 4) { g.warned = true; lockGuard('dlg'); } tlMoved = false; return; }
    if (!g.moved && Math.abs(t - g.t0) * pps < 3) { tlMoved = false; return; }
    g.moved = true; document.body.classList.add('dragging');
    let a = g.a, b = g.b;
    if (g.edge === 'a') a = Math.max(0, Math.min(b - MIN, snapDlg(t, false, g.d)));
    else if (g.edge === 'b') b = Math.min(Math.max(EDUR, g.b), Math.max(a + MIN, snapDlg(t, false, g.d)));
    else { const L = g.b - g.a; let na = g.a + (t - g.t0); na = snapMove(na, L, false, g.d, null); na = Math.max(0, Math.min(Math.max(EDUR, g.b) - L, na)); if (g.grp) { na = g.a + grpClamp(g.grp, g.a, g.b, false, na - g.a); grpApply(g.grp, na - g.a); } a = na; b = na + L; }
    g.d.t0 = r4(a); g.d.t1 = r4(b); delete g.d.a; delete g.d.b;
    const keep = tlEl.scrollLeft; renderTimeline(); tlEl.scrollLeft = keep;
  }
  else if (tlMode === 'mcopy' && mcopy) {
    const dt = Math.max(-mcopy.t0, (laneX(e) - mcopy.x0) / pps); mcopy.dt = dt; document.body.classList.add('dragging');
    for (const { g, l } of mcopy.ghosts) g.style.left = (l + dt * pps) + 'px';
    let el = $('insln'); if (!el) { $('tlInner').insertAdjacentHTML('beforeend', '<div id="insln"></div>'); el = $('insln'); } el.style.left = ((mcopy.t0 + dt) * pps) + 'px'; el.dataset.t = `클립 ${mcopy.it.length}개 복사 → ${fs2(mcopy.t0 + dt)}초`;
  }
  else if (tlMode === 'cdup') {
    const t = laneX(e) / pps; if (!cdup.moved && Math.abs(t * pps - (ES[cdup.i] + len(cdup.i) / 2) * pps) < 3 && cdup.k == null) { cdup.k = null; }
    cdup.moved = true; document.body.classList.add('dragging'); const pts = [...ES, EDUR]; let k = 0; for (let j = 1; j < pts.length; j++) if (Math.abs(pts[j] - t) < Math.abs(pts[k] - t)) k = j; cdup.k = k;
    let el = $('insln'); if (!el) { $('tlInner').insertAdjacentHTML('beforeend', '<div id="insln"></div>'); el = $('insln'); } el.style.left = (pts[k] * pps) + 'px'; el.dataset.t = `${C()[cdup.i].id} 복사 → 여기에 끼워 넣기`;
  }
  else if (tlMode === 'aud') {
    const g = adrag, x = g.x, t = laneX(e) / pps, MIN = .1;
    if (g.locked) { if (!g.warned && Math.abs(t - g.t0) * pps > 4) { g.warned = true; lockGuard('a' + g.tr0); } tlMoved = false; return; }
    if (!g.moved && Math.abs(t - g.t0) * pps < 3) { tlMoved = false; return; }
    if (!g.moved && x.link) { g.link = x.link; delete x.link; } // 끄는 동안은 따로 (위아래 줄만 바꾸면 놓을 때 다시 연결)
    g.moved = true; document.body.classList.add('dragging');
    const srcD = x.dur || Infinity;
    if (g.edge === 'a') { let na = snapDlg(t, false, x); na = Math.max(g.room.lo, g.a - g.in0, Math.max(0, Math.min(g.b - MIN, na))); x.t0 = r4(na); x.in = r4(g.in0 + (na - g.a)); }
    else if (g.edge === 'b') { let nb = snapDlg(t, false, x); nb = Math.min(g.room.hi, g.a + (srcD - g.in0), Math.max(g.a + MIN, nb)); x.t1 = r4(nb); }
    else { const L = g.b - g.a; let na = snapMove(g.a + (t - g.t0), L, false, x, null); na = Math.max(0, na);
      const tr = trOfEl(document.elementFromPoint(e.clientX, e.clientY)), want = x.tr ? (tr && !isLocked('a' + tr) ? tr : g.tr0) : 0;
      if (g.grp) { na = g.a + grpClamp(g.grp, g.a, g.b, false, na - g.a); grpApply(g.grp, na - g.a); if (want) x.tr = want; } else { const pl = placeAud(want, na, L, new Set([x])); x.tr = pl.tr; na = pl.t; } // 같은 줄 다른 클립과 겹치면 아래 줄로 (A8까지)
      x.t0 = r4(na); x.t1 = r4(na + L); }
    const keep = tlEl.scrollLeft; renderTimeline(); tlEl.scrollLeft = keep;
  }
  else if (tlMode === 'trim') {
    let nl = Math.max(.5, snapF(trim.l0 + (laneX(e) - trim.x0) / pps));
    if (SNAP) { const end = ES[trim.i] + nl, pts = [et, ...P.units.flatMap(u => unitRange(u))]; for (const d of P.dlg || []) pts.push(...dlgRange(d)); let best = null, bd = SNAPPX / pps; for (const q of pts) { const x = Math.abs(q - end); if (x < bd && q - ES[trim.i] >= .5) { bd = x; best = q; } } if (best != null) nl = best - ES[trim.i]; showSnap(best); } else showSnap(null);
    if (nl !== trim.len) { trim.len = nl; const keep = tlEl.scrollLeft; renderTimeline(); tlEl.scrollLeft = keep; seekE(ES[trim.i] + nl - FR * .5, true); }
  } else if (tlMode === 'ucreate') {
    udraw.raw = snapEdge(laneX(e) / pps, false);
    const fwd = udraw.raw >= udraw.a, far = Math.abs(udraw.raw - udraw.a) >= .2;
    const [a, b] = far ? fitRange(fwd ? udraw.a : udraw.raw, fwd ? udraw.raw : udraw.a, curTool(), fwd ? 'a' : 'b') : [Math.min(udraw.a, udraw.raw), Math.max(udraw.a, udraw.raw)];
    udraw.fa = a; udraw.fb = b; udraw.far = far;
    let g = $('ughost'); if (!g) { tlEl.querySelector('.trk.units .lane').insertAdjacentHTML('beforeend', '<div class="ghost" id="ughost"></div>'); g = $('ughost'); }
    g.style.left = a * pps + 'px'; g.style.width = (b - a) * pps + 'px'; { const { mn, mx, pr } = limOf(curTool()); g.textContent = fs2(b - a) + '초' + (far && b - a <= mn + 1e-3 ? ' · 최소' : far && b - a >= mx - FR ? ' · 최대' : '') + ' (' + pr.name + ')'; }
  } else if (tlMode === 'gmove') {
    const g = gdrag, t = laneX(e) / pps;
    if (!g.moved && Math.abs(t - g.t0) * pps < 4) { tlMoved = false; return; }
    if (g.locked) { if (!g.warned) { g.warned = true; lockGuard('gen'); } tlMoved = false; return; }
    if (!g.moved) { g.moved = true; document.body.classList.add('dragging'); try { tlEl.setPointerCapture(g.pid); } catch {} }
    const L = g.b - g.a; let na = snapMove(g.a + (t - g.t0), L, false, null, null); na = Math.max(0, snapF(na));
    if (g.grp) { na = g.a + grpClamp(g.grp, g.a, g.b, true, na - g.a); grpApply(g.grp, na - g.a); }
    g.u.goff = r4(g.o0 + (na - g.a)); if (Math.abs(g.u.goff) < 1e-4) delete g.u.goff;
    const keep = tlEl.scrollLeft; renderTimeline(); tlEl.scrollLeft = keep;
  } else if (tlMode === 'cmove') {
    const g = cmove, t = laneX(e) / pps;
    if (!g.moved && Math.abs(t - g.t0) * pps < 5) { tlMoved = false; return; }
    if (g.locked) { if (!g.warned) { g.warned = true; lockGuard('previs'); } tlMoved = false; return; }
    if (!g.moved) { g.moved = true; document.body.classList.add('dragging'); try { tlEl.setPointerCapture(g.pid); } catch {} g.els = blkEls(g, null); }
    blkDrag(g, t, `${C()[g.i0].id} 옮기기 → 여기`);
  } else if (tlMode === 'umove') {
    const g = udraw, t = laneX(e) / pps;
    if (g.locked) { if (!g.warned && Math.abs(t - g.t0) * pps > 4) { g.warned = true; lockGuard('units'); } tlMoved = false; return; }
    if (!g.moved && Math.abs(t - g.t0) * pps < 4) { tlMoved = false; return; }
    if (!g.moved) { g.moved = true; document.body.classList.add('dragging'); selUnit = g.u.id; if (g.lazy) try { tlEl.setPointerCapture(g.pid); } catch {} if (g.blk) g.els = blkEls(g, g.u); }
    if (g.blk) { blkDrag(g, t, `${g.u.id} 묶음(컷 ${g.i1 - g.i0 + 1}개) → 여기`); return; }
    const L = g.b - g.a; let na = g.a + (t - g.t0);
    na = snapMove(na, L, false, null, g.u);
    na = Math.max(0, snapF(na));
    if (isLocked('previs')) na = Math.min(EDUR - L, na);
    else { const xi = g.ext ? C().indexOf(g.ext) : -1, base = xi >= 0 ? ES[xi] : EDUR; // 끝에 붙인 빈 컷(있으면)을 뺀 원래 끝
      if (na + L > base + 1e-3) { if (xi >= 0) { g.ext.len = r4(na + L - base); layout(); } else g.ext = appendCutCore(na + L - base); }
      else if (xi >= 0) { C().splice(xi, 1); g.ext = null; layout(); } }
    if (g.grp) { na = g.a + grpClamp(g.grp, g.a, g.b, true, na - g.a); grpApply(g.grp, na - g.a); }
    g.u.a = posToAnchor(na); g.u.b = posToAnchor(na + L);
    const keep = tlEl.scrollLeft; renderTimeline(); tlEl.scrollLeft = keep;
  } else if (tlMode === 'uedge') {
    const t = snapEdge(laneX(e) / pps, false, udraw.u); const [a, b] = unitRange(udraw.u), { mn, mx } = limOf(udraw.u.tool);
    if (udraw.edge === 'a') { udraw.u.a = posToAnchor(snapF(Math.max(0, b - mx, Math.min(b - mn, t)))); fitUnit(udraw.u, 'b'); }
    if (udraw.edge === 'b') { udraw.u.b = posToAnchor(snapF(Math.min(EDUR, a + mx, Math.max(a + mn, t)))); fitUnit(udraw.u, 'a'); }
    const keep = tlEl.scrollLeft; renderTimeline(); tlEl.scrollLeft = keep;
  }
});
function tlEnd() {
  showSnap(null);
  if (tlMode === 'aud' && adrag) { const g = adrag; adrag = null; tlMode = null; document.body.classList.remove('dragging');
    if (g.link) { if (!g.edge && Math.abs(g.x.t0 - g.a) < 1e-3) g.x.link = g.link; else { delete g.x.rate; setTimeout(() => toast(`${g.x.name} 소리를 영상과 떼어 따로 옮겼습니다 — 이제 영상을 옮겨도 이 소리는 그대로 있습니다 (Ctrl+Z로 되돌리기)`, 3500), 60); } }
    if (g.copy && !g.moved) { P.audio = P.audio.filter(y => y !== g.x); const keep = tlEl.scrollLeft; renderTimeline(); tlEl.scrollLeft = keep; setTimeout(() => { tlMoved = false; }, 0); return; }
    if (!g.moved) msPick('aud', g.x.key, g.ev);
    else if (!g.grp) msOnly('aud', g.x.key); else markMS();
    if (g.moved && !g.locked) if (!sameState(g.pre, snapState())) { histBefore(g.grp ? `${g.grp.length + 1}개 함께 옮기기` : g.edge ? `${g.x.tr ? '오디오' : '연출 레퍼런스'} 길이 (${g.x.name})` : g.copy ? `${g.x.tr ? '오디오' : '연출 레퍼런스'} 복사 (${g.x.name})` : `${g.x.tr ? '오디오' : '연출 레퍼런스'} 옮기기 (${g.x.name})`, g.pre); if (g.grp) renumberUnits(); touch(); toast(`${g.x.name} ${fs2(g.x.t0)}–${fs2(g.x.t1)}초 · ${TRNAME['a' + g.x.tr]} (Ctrl+Z로 되돌리기)`); }
    const keep = tlEl.scrollLeft; renderTimeline(); tlEl.scrollLeft = keep; setTimeout(() => { tlMoved = false; }, 0); return; }
  if (tlMode === 'mq') { const m = mq; mq = null; tlMode = null; const box = $('mqbox'); if (box) box.remove(); document.body.classList.remove('dragging');
    if (m && m.on) { selDlg = selReel = selTake = null; markSel(); markDlg(); const n = msSize(); toast(n ? `${n}개 선택 — Delete 지우기 · 우클릭 레이블 색 (생성 단위 줄 우클릭: 선택 구간으로 만들기)` : '선택 없음', 3000); }
    setTimeout(() => { tlMoved = false; }, 0); return; }
  if (tlMode === 'dlg' && ddrag) {
    const g = ddrag; ddrag = null; document.body.classList.remove('dragging');
    if (g.copy && !g.moved) { P.dlg = P.dlg.filter(x => x !== g.d); g.d = g.orig; }
    selDlg = g.d.key; selUnit = null; mapSel = null; syncToolSel(); if (!g.moved) msPick('dlg', g.d.key, g.ev); else if (!g.grp) msOnly('dlg', g.d.key); else markMS();
    if (g.moved && !sameState(g.pre, snapState())) { if (g.grp) renumberUnits(); histBefore(g.grp ? `${g.grp.length + 1}개 함께 옮기기` : g.edge ? `대사 길이 (${g.d.who})` : g.copy ? `대사 복사 (${g.d.who})` : `대사 옮기기 (${g.d.who})`, g.pre); touch(); const [a, b] = dlgRange(g.d); toast(`${g.d.who} 대사 ${fs2(a)}–${fs2(b)}초 · ${fs2(b - a)}초 (Ctrl+Z로 되돌리기)`); }
    else { const [a] = dlgRange(g.d); const i = cutAtE(a + 1e-3); if (i !== cur) setCut(i, { scroll: false }); }
    const keep = tlEl.scrollLeft; renderTimeline(); tlEl.scrollLeft = keep; if (tab === 'cut') renderCutPane(); else setTab('cut');
    tlMode = null; setTimeout(() => { tlMoved = false; }, 0); return;
  }
  if (tlMode === 'trim' && trim) {
    const { i, len: nl } = trim; trim = null; const S = srcLen(i);
    const nv = S != null && Math.abs(nl - S) < FR / 2 ? null : +nl.toFixed(4);
    if ((C()[i].len ?? null) !== nv) { lenBefore(); setLen(i, nv); }
    touch(); relayout(); if (tab === 'cut') renderCutPane(); if (tab === 'unit') renderUnitPane();
    document.body.classList.remove('dragging'); toast(`${C()[i].id} 길이 ${fs2(nl)}초 (Ctrl+Z로 되돌리기)`);
  }
  if (tlMode === 'ucreate' && udraw) { const d = udraw; udraw = null; const g = $('ughost'); if (g) g.remove(); if (d.far) createUnit(d.fa, d.fb, d.raw >= d.a ? 'a' : 'b'); }
  if (tlMode === 'mcopy' && mcopy) { const m = mcopy; mcopy = null; tlMode = null; document.body.classList.remove('dragging'); m.ghosts.forEach(x => x.g.remove()); const el = $('insln'); if (el) el.remove();
    if (Math.abs(m.dt * pps) >= 4) { const keepCB = TLCB; TLCB = m.it; tlPaste({ T: m.t0 + m.dt, keep: true, pre: m.pre }); TLCB = keepCB; }
    setTimeout(() => { tlMoved = false; }, 0); return; }
  if (tlMode === 'cdup' && cdup) { const g = cdup; cdup = null; tlMode = null; document.body.classList.remove('dragging'); const el = $('insln'); if (el) el.remove(); if (g.moved && g.k != null) dupCutAt(g.i, g.k, g.pre); setTimeout(() => { tlMoved = false; }, 0); return; }
  if (tlMode === 'gmove' && gdrag) { const g = gdrag; gdrag = null; tlMode = null; document.body.classList.remove('dragging');
    if (g.moved && !g.locked && g.grp && !sameState(g.pre, snapState())) { histBefore(`${g.grp.length + 1}개 함께 옮기기`, g.pre); touch(); toast(`고른 ${g.grp.length + 1}개를 함께 옮겼습니다 (Ctrl+Z로 되돌리기)`, 2500); }
    else if (g.moved && !g.locked && !sameState(g.pre, snapState())) { histBefore(`${g.u.id} 생성 영상 옮기기`, g.pre); touch(); msOnly('gen', g.u.key); selTake = g.u.id; const [a, b] = takeRange(g.u); toast(`${g.u.id} AI 생성 최종 영상 ${fs2(a)}–${fs2(b)}초${g.u.goff ? ` (생성 단위보다 ${g.u.goff > 0 ? '+' : ''}${fs2(g.u.goff)}초)` : ' — 생성 단위 자리로 돌아옴'} (Ctrl+Z로 되돌리기)`, 3000); gvUnit = undefined; const keep = tlEl.scrollLeft; renderTimeline(); tlEl.scrollLeft = keep; applyVideo(true); }
    setTimeout(() => { tlMoved = false; }, 0); return; }
  if (tlMode === 'cmove' && cmove) { const g = cmove; cmove = null; tlMode = null; document.body.classList.remove('dragging'); blkReset(g);
    if (g.moved && !g.locked && g.k != null && g.k !== g.i0 && g.k !== g.i1 + 1) { const id = C()[g.i0].id; moveCutBlock(g.i0, g.i1, g.k, 'cut'); renumberUnits(); histBefore(`${id} 컷 옮기기`, g.pre); touch(); msClear(); MS.cuts.add(id); selReel = null; relayout(); if (tab === 'cut') renderCutPane(); toast(`${id} 컷을 ${fs2(ES[cutIdx(id)])}초로 옮겼습니다 — 대사는 함께, 생성 단위 · 오디오는 제자리 (Ctrl+Z로 되돌리기)`, 3500); }
    else if (g.moved) { const keep = tlEl.scrollLeft; renderTimeline(); tlEl.scrollLeft = keep; }
    setTimeout(() => { tlMoved = false; }, 0); return; }
  if (tlMode === 'umove' && udraw && udraw.blk && udraw.moved) {
    const g = udraw; udraw = null; tlMode = null; document.body.classList.remove('dragging'); blkReset(g);
    if (g.k != null && g.k !== g.i0 && g.k !== g.i1 + 1) { moveCutBlock(g.i0, g.i1, g.k, 'all'); renumberUnits(); histBefore(`${g.u.id} 묶음 옮기기`, g.pre); touch(); const [a, b] = unitRange(g.u); toast(`${g.u.id} 묶음을 ${fs2(a)}–${fs2(b)}초로 옮겼습니다 — 프리비즈 · 연출 레퍼런스 · 생성 영상 · 대사 · 오디오 함께 (Ctrl+Z로 되돌리기)`, 4000); }
    selUnit = g.u.id; msOnly('unit', g.u.key); syncToolSel(); relayout(); if (tab === 'unit') renderUnitPane(); else setTab('unit'); if (tab === 'cut') renderCutPane(); applyVideo(true);
    setTimeout(() => { tlMoved = false; }, 0); return;
  }
  if (tlMode === 'umove' && udraw) {
    const g = udraw; udraw = null; document.body.classList.remove('dragging');
    if (g.lazy && !g.moved) { tlMode = null; setTimeout(() => { tlMoved = false; }, 0); return; } // 생성 영상·A1 그냥 클릭은 원래 동작 그대로
    if (g.copy && !g.moved) { P.units = P.units.filter(x => x !== g.u); g.u = P.units.find(x => x.id === g.u.id.replace(/\+$/, '')) || P.units[0]; }
    if (g.moved) {
      selUnit = g.u.id; if (!g.grp) msOnly('unit', g.u.key); else markMS();
      if (!sameState(g.pre, snapState())) { renumberUnits(); histBefore(g.grp ? `${g.grp.length + 1}개 함께 옮기기` : g.copy ? `${g.u.id} 복사` : `${g.u.id} 옮기기`, g.pre); if (!g.grp) msOnly('unit', g.u.key); else markMS(); selUnit = g.u.id; touch(); const [a, b] = unitRange(g.u); toast(`${g.u.id} 옮김 — ${fs2(a)}–${fs2(b)}초 (Ctrl+Z로 되돌리기)`); }
      syncToolSel(); layout(); renderTimeline(); setTab('unit'); applyVideo(true);
    } else { // 그냥 클릭: 선택 (포인터 캡처 때문에 click 이벤트가 단위 막대에 닿지 않으므로 여기서 처리)
      if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
      selUnit = g.u.id; msPick('unit', g.u.key, g.ev); syncToolSel(); const keep = tlEl.scrollLeft; renderTimeline(); tlEl.scrollLeft = keep; setTab('unit');
    }
  }
  if (tlMode === 'uedge' && udraw) { const pre = udraw.pre, nm = udraw.u.id; selUnit = udraw.u.id; msOnly('unit', udraw.u.key); udraw = null; if (!sameState(pre, snapState())) histBefore(`${nm} 구간 바꾸기`, pre); renumberUnits(); touch(); document.body.classList.remove('dragging'); layout(); renderTimeline(); if (tab === 'unit') renderUnitPane(); }
  if ((tlMode === 'scrub' || tlMode === 'trim') && tlWas) setPlaying(true);
  tlMode = null; setTimeout(() => { tlMoved = false; }, 0);
}
tlEl.addEventListener('pointerup', tlEnd); tlEl.addEventListener('pointercancel', tlEnd);
tlEl.addEventListener('wheel', e => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); return; } if (e.altKey) { e.preventDefault(); const dy = e.deltaY || e.deltaX; if (!dy) return; const x = laneX(e) / pps; pps = Math.max(2, Math.min(PPSMAX, pps * (dy < 0 ? 1.2 : 1 / 1.2))); renderTimeline(); tlEl.scrollLeft = x * pps + 84 - (e.clientX - tlEl.getBoundingClientRect().left); } }, { passive: false });
tlEl.addEventListener('scroll', () => { saveView(); hbUpdate(); }, { passive: true });
// 휠: 타임라인 좌우 이동 (프리미어처럼) · Alt+휠: 확대/축소 · 위아래는 스크롤바
tlEl.addEventListener('wheel', e => { if (e.ctrlKey || e.metaKey || e.altKey) return; const dx = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY; if (!dx) return; e.preventDefault(); tlEl.scrollLeft += dx * (e.deltaMode === 1 ? 40 : 1); }, { passive: false }); // 휠 = 좌우 이동 (프리미어처럼) · 위아래는 오른쪽 스크롤바로
/* 타임라인 아래 가로 바 — 프리미어처럼 가운데 끌기 = 이동, 양 끝 끌기 = 확대/축소 */
const hbLbl = () => { const r = tlEl.querySelector('.ruler .lane'); return r ? r.getBoundingClientRect().left - $('tlInner').getBoundingClientRect().left : 104; };
const hbTotal = () => Math.max(1e-3, (tlEl.scrollWidth - hbLbl()) / pps);
function hbUpdate() {
  const tr = $('hbTrack'), th = $('hbThumb'); if (!tr || !th) return; const L = hbLbl(); $('hbar').style.setProperty('--hbl', (L + 2) + 'px');
  const W = tr.clientWidth, D = hbTotal(), vis = (tlEl.clientWidth - L) / pps, t0 = tlEl.scrollLeft / pps;
  const a = Math.max(0, t0 / D), b = Math.min(1, (t0 + vis) / D);
  th.style.left = (a * W) + 'px'; th.style.width = Math.max(24, (b - a) * W) + 'px';
}
let hb = null;
$('hbTrack').addEventListener('pointerdown', e => {
  if (e.button !== 0) return; e.preventDefault(); const tr = $('hbTrack'), W = tr.clientWidth, L = hbLbl(), D = hbTotal(), vis = (tlEl.clientWidth - L) / pps, t0 = tlEl.scrollLeft / pps;
  const hd = e.target.closest('.hb-h'), onTh = e.target.closest('.hb-thumb');
  if (!onTh) { tlEl.scrollLeft = Math.max(0, ((e.clientX - tr.getBoundingClientRect().left) / W * D - vis / 2) * pps); hbUpdate(); }
  hb = { mode: hd ? (hd.classList.contains('l') ? 'l' : 'r') : 'm', x0: e.clientX, W, D, t0, t1: t0 + vis, L, sl: tlEl.scrollLeft };
  tr.setPointerCapture(e.pointerId); $('hbThumb').classList.add('drag');
});
$('hbTrack').addEventListener('pointermove', e => {
  if (!hb) return; const dt = (e.clientX - hb.x0) / hb.W * hb.D, laneW = tlEl.clientWidth - hb.L;
  if (hb.mode === 'm') { tlEl.scrollLeft = hb.sl + dt * pps; hbUpdate(); return; }
  let a = hb.t0, b = hb.t1, minSpan = laneW / PPSMAX, maxSpan = laneW / 2;
  if (hb.mode === 'l') a = Math.max(0, Math.min(b - minSpan, hb.t0 + dt)); else b = Math.min(hb.D, Math.max(a + minSpan, hb.t1 + dt));
  const span = Math.min(maxSpan, Math.max(minSpan, b - a)); if (hb.mode === 'l') a = b - span; else b = a + span;
  pps = laneW / span; renderTimeline(); tlEl.scrollLeft = Math.max(0, a * pps); hbUpdate();
});
const hbEnd = () => { if (!hb) return; hb = null; $('hbThumb').classList.remove('drag'); saveView(); };
$('hbTrack').addEventListener('pointerup', hbEnd); $('hbTrack').addEventListener('pointercancel', hbEnd);
$('hbTrack').addEventListener('dblclick', () => $('zFit').click());
new ResizeObserver(() => hbUpdate()).observe(tlEl);
tlEl.addEventListener('pointerdown', e => { if (TOOL !== 'c' || e.button !== 0) return; if (!e.target.closest('.trk .lane') || e.target.closest('.ruler') || e.target.closest('[data-lock],[data-mute]')) return; e.preventDefault(); e.stopImmediatePropagation(); razorAt(e); }, true);
tlEl.addEventListener('pointermove', e => { if (TOOL !== 'c') return; if (!e.target.closest('.trk .lane') || e.target.closest('.ruler')) { razorLine(null); showSnap(null); return; } const r = snapAt(laneX(e) / pps, false, null, null); razorLine(r.t); showSnap(r.hit); });
tlEl.addEventListener('pointerdown', e => { const g = e.target.closest('.trk.gen .blk.gv'); GP = g && g.dataset.gp != null ? { k: (P.units.find(x => x.id === g.dataset.u) || {}).key, i: +g.dataset.gp } : null; tlEl.querySelectorAll('.gpsel').forEach(b => b.classList.remove('gpsel')); if (GP) g.classList.add('gpsel'); }, true);
tlEl.addEventListener('pointerleave', () => { razorLine(null); if (!tlMode) showSnap(null); });
document.querySelectorAll('[data-tool]').forEach(b => b.onclick = () => setTool(b.dataset.tool));

{ const rt0 = renderTimeline; renderTimeline = function () { const r = rt0.apply(this, arguments); hbUpdate(); return r; }; }

/* 모니터 보기: 세로(stack) / 플로팅(pip) / 양옆(side) + 위치 바꾸기 — 이 PC에 기억 */
const MON = (() => { let o = {}; try { o = JSON.parse(localStorage.getItem('jb-mon2') || '{}') || {}; } catch {} return { mode: ['stack', 'pip', 'side'].includes(o.mode) ? o.mode : 'side', swap: !!o.swap, fx: o.fx ?? 1, fy: o.fy ?? 1, w: o.w ?? .34 }; })();
const saveMon = () => { try { localStorage.setItem('jb-mon2', JSON.stringify(MON)); } catch {} };
const monEls = () => { const p = $('pvScreen'), g = $('gvScreen'); return MON.swap ? { prim: g, sec: p } : { prim: p, sec: g }; };
for (const [id, t] of [['pvScreen', '3D 프리비즈'], ['gvScreen', 'AI 생성 최종 영상']]) { const sp = document.createElement('span'); sp.className = 'mlabel'; sp.textContent = t; $(id).appendChild(sp); }
function applyMon() {
  const L = $('leftMon'); L.dataset.mon = MON.mode; L.dataset.swap = MON.swap ? '1' : '0';
  const { prim, sec } = monEls(); prim.classList.add('prim'); prim.classList.remove('sec'); sec.classList.add('sec'); sec.classList.remove('prim');
  prim.style.left = prim.style.top = prim.style.width = '';
  document.querySelectorAll('.monctl [data-mon]').forEach(b => b.classList.toggle('on', b.dataset.mon === MON.mode));
  $('bMonSwap').title = MON.swap ? '위치 바꾸기 — 지금은 생성 영상이 크게(앞에)' : '위치 바꾸기 — 지금은 프리비즈가 크게(앞에)';
  placePip(); if (typeof syncMZ === 'function' && $('bMonZoom')) try { syncMZ(); } catch {}
}
function placePip() {
  const { prim, sec } = monEls();
  if (MON.mode !== 'pip') { sec.style.left = sec.style.top = sec.style.width = ''; return; }
  const m = 8, pw = prim.offsetWidth, ph = prim.offsetHeight; if (!pw) return;
  MON.w = Math.max(.18, Math.min(.6, MON.w)); const w = Math.round(pw * MON.w), h = w * arOf()[2] / arOf()[1];
  sec.style.width = w + 'px';
  sec.style.left = (prim.offsetLeft + m + (pw - w - 2 * m) * Math.max(0, Math.min(1, MON.fx))) + 'px';
  sec.style.top = (prim.offsetTop + m + (ph - h - 2 * m) * Math.max(0, Math.min(1, MON.fy))) + 'px';
  const rs = sec.querySelector('.pip-rs'); if (rs) rs.className = 'pip-rs ' + (MON.fy > .5 ? 't' : 'b') + (MON.fx > .5 ? 'l' : 'r');
}
// 화면 배치·작은 화면 위치/크기·확대 배율도 Ctrl+Z로 되돌리기 (프로젝트 데이터와 따로, 기록에만 남김)
const monSnap = () => JSON.stringify({ M: MON, Z: typeof MZ !== 'undefined' ? MZ : null });
function monSet(j) { const o = JSON.parse(j); Object.assign(MON, o.M); saveMon(); applyMon(); if (o.Z) for (const id of Object.keys(MZ)) { MZ[id] = { ...o.Z[id] }; applyMZ(id); } }
function monHist(label, before) { const after = monSnap(); if (after === before) return; histBefore(label, null, { undo: () => monSet(before), redo: () => monSet(after) }); }
const monDo = (label, fn) => { const b = monSnap(); fn(); monHist(label, b); };
document.querySelectorAll('.monctl [data-mon]').forEach(b => b.onclick = () => monDo('보기 방식 바꾸기', () => { MON.mode = b.dataset.mon; saveMon(); applyMon(); }));
$('bMonSwap').onclick = () => monDo('화면 위치 바꾸기', () => { MON.swap = !MON.swap; saveMon(); applyMon(); });
new ResizeObserver(() => placePip()).observe($('leftMon'));
let pipD = null;
$('leftMon').addEventListener('pointerdown', e => {
  if (MON.mode !== 'pip' || e.button !== 0) return; const { prim, sec } = monEls(); if (!sec.contains(e.target)) return;
  e.preventDefault(); e.stopPropagation(); const rs = e.target.closest('.pip-rs');
  pipD = { b0: monSnap(), rs: rs ? rs.className : null, x0: e.clientX, y0: e.clientY, l: sec.offsetLeft, t: sec.offsetTop, w: sec.offsetWidth, pw: prim.offsetWidth, ph: prim.offsetHeight, pl: prim.offsetLeft, pt: prim.offsetTop, moved: false };
  sec.setPointerCapture(e.pointerId); sec.classList.add('dragging');
}, true);
$('leftMon').addEventListener('pointermove', e => {
  if (!pipD) return; const { sec } = monEls(), m = 8, dx = e.clientX - pipD.x0, dy = e.clientY - pipD.y0; if (Math.abs(dx) + Math.abs(dy) > 3) pipD.moved = true;
  if (pipD.rs) { const left = /l\b|tl|bl/.test(pipD.rs.replace('pip-rs', '')), sgn = left ? -1 : 1; MON.w = (pipD.w + sgn * dx) / pipD.pw; placePip(); return; }
  const w = pipD.w, h = w * arOf()[2] / arOf()[1], ax = pipD.pw - w - 2 * m, ay = pipD.ph - h - 2 * m;
  MON.fx = ax > 0 ? (pipD.l + dx - pipD.pl - m) / ax : 1; MON.fy = ay > 0 ? (pipD.t + dy - pipD.pt - m) / ay : 1; MON.fx = Math.max(0, Math.min(1, MON.fx)); MON.fy = Math.max(0, Math.min(1, MON.fy)); placePip();
});
const pipEnd = () => { if (!pipD) return; const { sec } = monEls(); sec.classList.remove('dragging'); const d = pipD; pipD = null; saveMon(); if (d.moved) monHist(d.rs ? '작은 화면 크기 조절' : '작은 화면 옮기기', d.b0); };
$('leftMon').addEventListener('pointerup', pipEnd); $('leftMon').addEventListener('pointercancel', pipEnd);
$('leftMon').addEventListener('dblclick', e => { if (MON.mode === 'pip' && monEls().sec.contains(e.target)) monDo('화면 위치 바꾸기', () => { MON.swap = !MON.swap; saveMon(); applyMon(); }); });
applyMon();
/* 모니터 확대/축소: 화면 위에서 휠 · 확대한 화면은 끌어서 이동 · 100% 버튼으로 원래대로 */
const MZ = { pvScreen: { s: 1, x: 0, y: 0 }, gvScreen: { s: 1, x: 0, y: 0 } };
let wzB = null, wzT = null;
function applyMZ(id) { const z = MZ[id], el = $(id); for (const v of el.querySelectorAll('video,.slate')) { v.style.transformOrigin = '0 0'; v.style.transform = z.s === 1 && !z.x && !z.y ? '' : `translate(${z.x}px,${z.y}px) scale(${z.s})`; } el.classList.toggle('zoomed', z.s !== 1 || !!z.x || !!z.y); syncMZ(); }
function syncMZ() { const id = monEls().prim.id, z = MZ[id], b = $('bMonZoom'); if (!b) return; const any = Object.values(MZ).some(q => q.s !== 1 || q.x || q.y); b.textContent = Math.round(z.s * 100) + '%'; b.classList.toggle('on', any); b.title = any ? '눌러서 두 화면 모두 원래 배율(100%)로' : '모니터 위에서 휠: 확대/축소 · 확대한 화면은 끌어서 이동'; }
for (const id of Object.keys(MZ)) {
  const el = $(id);
  el.addEventListener('wheel', e => { e.preventDefault(); if (!wzB) wzB = monSnap(); clearTimeout(wzT); wzT = setTimeout(() => { const b = wzB; wzB = null; monHist('화면 확대/축소', b); }, 450); const z = MZ[id], r = el.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top, cx = (px - z.x) / z.s, cy = (py - z.y) / z.s;
    let ns = Math.max(.25, Math.min(8, z.s * (e.deltaY < 0 ? 1.15 : 1 / 1.15))); if (Math.abs(ns - 1) < .04) ns = 1; z.s = ns;
    if (ns === 1 && Math.abs(z.x) < 1 && Math.abs(z.y) < 1) { z.x = 0; z.y = 0; } else { z.x = px - cx * ns; z.y = py - cy * ns; } applyMZ(id); }, { passive: false });
  let pan = null;
  el.addEventListener('mousedown', e => { if (e.button === 1) e.preventDefault(); }); // 휠 버튼 자동 스크롤 막기
  el.addEventListener('auxclick', e => { if (e.button === 1) e.preventDefault(); });
  el.addEventListener('pointerdown', e => { const z = MZ[id]; const mid = e.button === 1; if (!mid && (e.button !== 0 || !el.classList.contains('zoomed') || (MON.mode === 'pip' && el.classList.contains('sec')) || e.target.closest('.pip-rs'))) return; e.preventDefault(); e.stopPropagation(); pan = { x0: e.clientX, y0: e.clientY, x: z.x, y: z.y }; el.setPointerCapture(e.pointerId); el.classList.add('panning'); });
  el.addEventListener('pointermove', e => { if (!pan) return; const z = MZ[id]; z.x = pan.x + e.clientX - pan.x0; z.y = pan.y + e.clientY - pan.y0; applyMZ(id); });
  el.addEventListener('pointerdown', () => { if (pan && !pan.b0) pan.b0 = monSnap(); });
  const pe = () => { const b = pan && pan.b0; pan = null; el.classList.remove('panning'); if (b) monHist('확대 화면 옮기기', b); }; el.addEventListener('pointerup', pe); el.addEventListener('pointercancel', pe);
}
$('bMonZoom').onclick = () => monDo('배율 원래대로', () => { for (const id of Object.keys(MZ)) { MZ[id] = { s: 1, x: 0, y: 0 }; applyMZ(id); } });
syncMZ();
const syncSnapBtn = () => { const b = $('bSnap'); if (!b) return; b.classList.toggle('on', SNAP); b.setAttribute('aria-pressed', SNAP ? 'true' : 'false'); b.title = SNAP ? '스냅 켜짐 — 옮기거나 길이를 바꿀 때 컷 경계·재생 선·다른 막대 끝에 착 붙습니다 (누르면 끄기)' : '스냅 꺼짐 — 누르면 켜기'; };
$('bSnap').onclick = () => { SNAP = !SNAP; try { localStorage.setItem('jb-snap', SNAP ? '1' : '0'); } catch {} syncSnapBtn(); toast(SNAP ? '스냅 켬' : '스냅 끔', 1200); };
syncSnapBtn();
$('zIn').onclick = () => { pps = Math.min(PPSMAX, pps * 1.35); renderTimeline(); scrollTo(et); };
$('zOut').onclick = () => { pps = Math.max(2, pps / 1.35); renderTimeline(); scrollTo(et); };
$('bResetAll').onclick = e => {
  if (lockGuard('previs')) return;
  const b = e.currentTarget, n = C().filter((c, i) => c.len != null && hasSrc(i)).length;
  if (!n) return toast('길이를 바꾼 컷이 없습니다');
  const cancelB = $('bResetCancel'), off = () => { clearTimeout(b._t); delete b.dataset.c; b.textContent = '전체 원래 길이로'; b.classList.remove('danger'); cancelB.hidden = true; };
  if (!b.dataset.c) { b.dataset.c = 1; b.textContent = `정말 ${n}컷 모두 되돌리기`; b.classList.add('danger'); cancelB.hidden = false; cancelB.onclick = off; b._t = setTimeout(() => { if (b.isConnected) off(); }, 6000); return; }
  off();
  lenBefore(); C().forEach((c, i) => { if (c.len != null && hasSrc(i)) setLen(i, null); });
  touch(); relayout(); if (tab === 'cut') renderCutPane(); toast(`${n}컷의 길이를 원래대로 돌렸습니다 (Ctrl+Z로 취소)`);
};
let lastHandleDown = null;
$('zFit').onclick = () => { pps = Math.max(2, (tlEl.clientWidth - 110) / PEND); renderTimeline(); tlEl.scrollLeft = 0; };

/* previs scrub bar */
(function () {
  const el = $('scrub'); let was = false, active = false;
  const toT = e => { const r = el.getBoundingClientRect(); return (e.clientX - r.left) / r.width * PEND; };
  el.addEventListener('pointerdown', e => { if (e.button > 0) return; active = true; was = playing; if (was) setPlaying(false); el.setPointerCapture(e.pointerId); seekE(toT(e)); scrollTo(et); e.preventDefault(); });
  el.addEventListener('pointermove', e => { if (active) seekE(toT(e)); });
  const end = () => { if (!active) return; active = false; scrollTo(et); if (was) setPlaying(true); };
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
  el.addEventListener('keydown', e => { const st = e.shiftKey ? 1 : FR; let k = true; if (e.key === 'ArrowRight') seekE(et + st); else if (e.key === 'ArrowLeft') seekE(et - st); else if (e.key === 'Home') seekE(0); else if (e.key === 'End') seekE(PEND); else k = false; if (k) { e.preventDefault(); e.stopPropagation(); } });
})();

/* ---------- generated take filmstrips ---------- */
const strips = {}, stripPending = new Set();
function ensureStrip(file) {
  if (isImgF(file)) { if (!strips[file]) strips[file] = { img: true, duration: null, step: 1e9, frames: [urlOf(file)] }; return; } // 이미지: 그 그림 하나를 썸네일로
  if (strips[file] || stripPending.has(file)) return;
  stripPending.add(file);
  api.takeStrip(file).then(r => { strips[file] = r || { duration: null, step: 1, frames: [] }; }).catch(() => { strips[file] = { duration: null, step: 1, frames: [] }; })
    .finally(() => { stripPending.delete(file); clearTimeout(thumbRT); thumbRT = setTimeout(() => { const keep = tlEl.scrollLeft; renderTimeline(); tlEl.scrollLeft = keep; }, 100); });
}

/* ---------- thumbnails ---------- */
const thumbKey = i => hasSrc(i) && srcRel(i) ? (srcRel(i) || '').split('/').pop().replace(/\.[^.]+$/, '').replace(/[^\w가-힣-]/g, '') + '_' + C()[i].id + '_' + C()[i].srcIn.toFixed(3) : null;
let thumbBusy = false;
const thumbTried = new Set(); let thumbAgain = false, thumbAskT = 0;
const thumbAsk = () => { clearTimeout(thumbAskT); thumbAskT = setTimeout(requestThumbs, 80); }; // 그릴 때 썸네일이 없는 조각이 보이면 (컷을 자른 뒤 등)
async function requestThumbs() {
  if (!anyReel()) return; if (thumbBusy) { thumbAgain = true; return; } thumbBusy = true;
  const list = C().map((c, i) => hasSrc(i) && srcUrl(i) && !thumbs[thumbKey(i)] && !thumbTried.has(thumbKey(i) + srcRel(i)) ? { key: thumbKey(i), t: c.srcIn + srcLen(i) / 2, rel: srcRel(i) } : null).filter(Boolean);
  for (const x of list) thumbTried.add(x.key + x.rel);
  const byRel = {}; for (const x of list) (byRel[x.rel] = byRel[x.rel] || []).push(x); // 영상 파일마다 한 번씩 열어서
  for (const [rel, xs] of Object.entries(byRel)) { try { const got = await api.makeThumbs(xs, rel); Object.assign(thumbs, got); } catch {} }
  thumbBusy = false; const keep = tlEl.scrollLeft; renderTimeline(); tlEl.scrollLeft = keep;
  if (thumbAgain) { thumbAgain = false; thumbAsk(); }
}
let thumbRT = null;
api.on('thumbs:progress', d => { thumbs[d.key] = d.url; clearTimeout(thumbRT); thumbRT = setTimeout(() => { const keep = tlEl.scrollLeft; renderTimeline(); tlEl.scrollLeft = keep; }, 250); });

/* ---------- 시댄스 2.0 / 2.5 생성 프롬프트 (renderer/gen_v1.js 데이터) ---------- */
// 웹: 준비된 Seedance 프롬프트는 프로젝트 데이터(P.gen)에 들어 있음 (샘플 등)
const GEN = { get units() { return (P && P.gen && P.gen.units) || {}; }, get cuts() { return (P && P.gen && P.gen.cuts) || {}; } };
const genOf = (kind, o) => kind === 'u' ? GEN.units[o.key] : GEN.cuts[o.id];
const genModel = (o, g) => (o.gm && g[o.gm]) ? o.gm : (g[g.rec] ? g.rec : (g['2.5'] ? '2.5' : '2.0'));
const genParts = (g, m) => (g[m] && g[m].parts) || null;
const genSlot = (g, m, part) => { const ps = genParts(g, m); return ps ? ps[Math.min(part || 0, ps.length - 1)] : g[m]; };
const genKey = (g, m, part) => genParts(g, m) ? m + '#' + (part || 0) : m;
const genText = (o, g, m, part) => { const k = genKey(g, m, part); return o.gp && o.gp[k] != null ? o.gp[k] : refTxt(genSlot(g, m, part).prompt); };
function genRange(kind, o) { if (kind === 'u') return unitRange(o); const i = C().indexOf(o); return [ES[i], ES[i] + len(i)]; }
function genStale(kind, o, g) {
  const [a, b] = genRange(kind, o);
  if (kind === 'u') { const d0 = g.range[1] - g.range[0]; return Math.abs((b - a) - d0) > 0.05 ? `이 프롬프트는 ${d0.toFixed(2)}초 구간 기준으로 만들었는데, 지금 단위는 ${(b - a).toFixed(2)}초입니다 — 컷 시간·대사 타이밍이 어긋날 수 있으니 확인하세요.` : ''; }
  return g.dur != null && Math.abs((b - a) - g.dur) > 0.05 ? `이 프롬프트는 컷 길이 ${g.dur.toFixed(2)}초 기준인데, 지금은 ${(b - a).toFixed(2)}초입니다 — 확인하세요.` : '';
}
// 한국어 해석: 이 구간에 들어가는 컷의 장면 설명과 대사 (프롬프트 영어 내용과 같은 순서)
function genKo(A, B) {
  const out = [];
  C().forEach((c, i) => {
    const s = ES[i], e = s + len(i); if (e <= A + 0.05 || s >= B - 0.05) return;
    out.push(`<div class="gko-row"><b class="mono">${fs2(Math.max(s, A) - A)}–${fs2(Math.min(e, B) - A)}초 · ${esc(c.id)}</b> <span class="note">${esc(c.shot || '')}</span><div>${esc(stripSubs(c.desc)).replace(/\n+/g, '<br>')}</div>${dlgStartIn(i, A, B, out.length === 0).map(d => `<div class="gko-d">${esc(dlgLine(d, A, B, '입 안 움직임'))}</div>`).join('')}</div>`);
  });
  return out.join('') || '<p class="note">이 구간에 컷이 없습니다.</p>';
}
// 생성 패키지 안 폴더 이름 (프롬프트 하나 = 폴더 하나)
const genModelDir = (g, m) => `${genML(m)}${m === g.rec ? ' ★추천' : ''}`;
const genPartDir = (p, n) => `파트${n + 1}`;
function genSlotRel(kind, o, g, m, part) { const ps = genParts(g, m); return (kind === 'u' ? '' : `컷별\\${o.id}\\`) + genModelDir(g, m) + (kind === 'u' && ps ? '\\' + genPartDir(ps[part], part) : ''); }
function genWhere(kind, o, g, m, part) {
  const rel = genSlotRel(kind, o, g, m, part);
  if (kind === 'u') return [`생성단위\\${unitFolder(o)}\\${rel}`];
  return P.units.filter(u => unitCuts(u).includes(C().indexOf(o))).map(u => `생성단위\\${unitFolder(u)}\\${rel}`);
}
// 설정값 맨 위 두 줄: 참조 영상 · 참조 이미지 (패키지 폴더 위치)
function genVideoRow(kind, o, g, m, part) {
  const w = genWhere(kind, o, g, m, part), what = kind === 'u' ? (genParts(g, m) ? '이 파트 구간' : '이 생성 단위 구간') : '이 컷 하나';
  if (!w.length) return ['참조 영상', `‘참조 영상’ 칸에 ${what}만의 프리비즈 넣기 · 이 컷은 생성 단위에 들어 있지 않아 패키지가 만들어지지 않습니다 — 컷을 생성 단위에 넣고 패키지를 만들어 주세요`];
  return ['참조 영상', `‘참조 영상’ 칸에 프리비즈.mp4 넣기 (${what}만의 3D 프리비즈) · 위치: ${w.map(x => x + '\\참조 영상').join(' 또는 ')}`];
}
function genImgRow(kind, o, g, m, part) {
  const sl = genSlot(g, m, part), w = genWhere(kind, o, g, m, part);
  return ['참조 이미지', sl.refs.length ? `‘참조 이미지’ 칸에 파일 이름 앞 번호 순서대로 ${sl.refs.length}장 넣기${w.length ? ' · 위치: ' + w.map(x => x + '\\참조 이미지').join(' 또는 ') : ''}` : '넣을 이미지 없음 (프리비즈 영상만)'];
}
const genRows = (kind, o, g, m, part) => [genVideoRow(kind, o, g, m, part), genImgRow(kind, o, g, m, part), ...genSlot(g, m, part).settings];
// 프롬프트 칸: 모델마다 형식이 달라 정해진 형식 없음 — 각자 쓰는 모델에 맞게 다듬은 프롬프트를 붙여 넣고 고치는 곳
const pKind = (kind, o) => { if (kind !== 'u') return `<div class="pkind">개별 컷 · ${esc(o.id)} 하나로 만듭니다</div>`; const n = unitCuts(o).length; return `<div class="pkind u">생성 단위 · ${esc(o.id)} — 컷 ${n}개를 한 번에 만듭니다</div>`; };
// 메모: 생성 단위 탭 메모와 같은 칸 (컷이 생성 단위에 들어 있으면 그 단위의 메모, 아니면 컷 메모)
const notesBox = (kind, o) => `<label class="f full pnotes">메모 (시드, 설정값, 수정할 점)${kind === 'u' ? ` <span class="note">— ${esc(o.id)} 생성 단위 탭의 메모와 같은 칸</span>` : ''}<textarea class="short" data-notes="${kind}" data-nk="${esc(o.id)}" placeholder="시드 · 설정값 · 다음에 고칠 점">${esc(o.notes || '')}</textarea></label>`;
function promptBox(kind, o) {
  const ttl = `프롬프트`;
  return `${pKind(kind, o)}<h3>${ttl}<span class="spacer"></span>${promptLocked() ? '' : '<button class="btn sm" type="button" data-pload title="텍스트 파일(.txt · .md)에서 프롬프트 불러오기">파일에서 불러오기</button>'}<button class="btn sm" type="button" data-pcopy>복사</button>${lockBtnHtml(promptLocked(), 'data-plock', '프롬프트')}</h3>
    ${psub('쓰는 모델에 맞게 붙여 넣거나 고치세요. 고치면 바로 저장되고 생성 패키지의 설정값_프롬프트.txt 아래쪽에 들어갑니다.')}
    <textarea class="gtext ptext" spellcheck="false"${promptLocked() ? ' readonly title="프롬프트가 잠겨 있습니다"' : ''} placeholder="여기에 프롬프트를 붙여 넣거나 직접 쓰세요">${esc(o.prompt || '')}</textarea>`;
}
function bindPLock(box) { box.querySelectorAll('[data-plock]').forEach(b => b.onclick = () => toggleLockP('lockPrompt', '프롬프트')); }
function bindPromptBox(box, kind, o) {
  const ta = box.querySelector('.ptext'); if (!ta) return; bindPLock(box);
  ta.oninput = () => { if (promptLocked()) { ta.value = o.prompt || ''; return; } o.prompt = ta.value; touch(); };
  box.querySelector('[data-pcopy]').onclick = () => copy(o.prompt || '');
  if (box.querySelector('[data-pload]')) box.querySelector('[data-pload]').onclick = () => {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.txt,.md,text/plain';
    inp.onchange = async () => { const f = inp.files && inp.files[0]; if (!f) return; if (f.size > 1024 * 1024) return toast('1MB보다 큰 텍스트 파일은 불러올 수 없습니다', 4000);
      const t = (await f.text()).replace(/\r\n/g, '\n').trim(); histBefore(`${o.id} 프롬프트 불러오기`); o.prompt = t; ta.value = t; touch(); toast(`${f.name}에서 불러왔습니다`); };
    inp.click();
  };
}
function genBox(kind, o) {
  const g = genOf(kind, o);
  const ttl = `프롬프트`;
  if (!g) return promptBox(kind, o);
  const m = genModel(o, g), ps = genParts(g, m), part = Math.min(o.gpart || 0, ps ? ps.length - 1 : 0), sl = genSlot(g, m, part);
  const k = genKey(g, m, part), edited = o.gp && o.gp[k] != null, stale = genStale(kind, o, g);
  const tog = ['2.0', '2.5'].filter(x => g[x]).map(x => `<button type="button" class="gtb${x === m ? ' on' : ''}" data-gm="${x}">${esc(genML(x))}${x === g.rec ? ' <i>★추천</i>' : ''}</button>`).join('');
  const [A0] = genRange(kind, o), r = ps ? ps[part].range : [0, genRange(kind, o)[1] - A0];
  const refRows = sl.refs.map(x => { const R = P.refs[x.key]; return `<div class="grf">${R ? `<img src="${urlOf(R.file)}" alt="" loading="lazy">` : '<span class="gmiss">없음</span>'}<b class="mono">${esc(refTxt(x.tag))}</b><span>${esc(x.name)}<br><span class="note">${esc(x.role)}${R ? ' · ' + esc(R.file.split('/').pop()) : ' · 이 프로젝트 레퍼런스에 없음'}</span></span></div>`; }).join('') || '<p class="note">올릴 이미지가 없습니다 (프리비즈 영상만).</p>';
  return `${pKind(kind, o)}<h3>${ttl} <span class="gtog">${tog}</span><span class="spacer"></span><button class="btn sm" type="button" data-gcopy>${kind === 'u' ? esc(o.id) + ' 생성 단위' : '컷'} 프롬프트 복사</button>${edited && !promptLocked() ? '<button class="btn sm" type="button" data-greset>원래 프롬프트로</button>' : ''}${lockBtnHtml(promptLocked(), 'data-plock', '프롬프트')}</h3>
    <div class="gwhy">★ ${esc(genML(g.rec))} 추천 — ${esc(genTxt(g.why))}</div>
    ${stale ? `<div class="m-warn">! ${esc(stale)}</div>` : ''}
    ${ps ? `<div class="gparts"><span class="note">${esc(genML(m))} — 최대 ${(P.presets[m === '2.0' ? 'seedance2' : 'seedance25'] || {}).maxSec || 15}초라 ${ps.length}번 나눠 만듭니다:</span>${ps.map((p, n) => `<button type="button" class="gtb${n === part ? ' on' : ''}" data-gpart="${n}" title="${fs2(p.range[0])}–${fs2(p.range[1])}초">파트 ${n + 1}</button>`).join('')}</div>` : ''}
    <div class="gcols">
      <div class="gmain"><textarea class="gtext" spellcheck="false"${promptLocked() ? ' readonly title="프롬프트가 잠겨 있습니다"' : ''}>${esc(genText(o, g, m, part))}</textarea><div class="note">${sl.meta ? `${sl.meta.shots}샷 · 대사 ${sl.meta.lines}줄 · 영어 ${sl.meta.words}단어` : ''}${edited ? ' · <span class="warn">고쳐 쓴 프롬프트</span>' : ''} — 고치면 이 모델${ps ? '·파트' : ''}의 프롬프트로 저장됩니다.</div></div>
      <div class="gside">
        <div class="gsub">올릴 사진 (이 순서대로 올리면 번호가 맞습니다)</div>${refRows}
        <div class="note">※ 첫·끝 프레임 칸을 함께 쓰면 그 사진이 이미지 1·2번이 되어 번호가 밀립니다 — 이 프롬프트는 첫·끝 프레임 없이 쓰는 기준입니다.</div>
      </div>
    </div>
    <div class="gsetwrap"><div class="gsub">설정값</div><div class="gsetgrid">${genRows(kind, o, g, m, part).map(([a, b], n) => `<div class="gsc${n < 2 ? ' wide' : ''}"><span>${esc(a)}</span><b>${esc(b)}</b></div>`).join('')}</div></div>
    <details class="gko"><summary>한국어 해석 — 이 프롬프트에 들어간 컷과 대사</summary>${genKo(A0 + r[0], A0 + r[1])}</details>`;
}
function bindGenBox(box, kind, o, rerender) {
  if (!box) return; const g = genOf(kind, o); if (!g) return bindPromptBox(box, kind, o); bindPLock(box);
  box.querySelectorAll('[data-gm]').forEach(b => b.onclick = () => { o.gm = b.dataset.gm; o.gpart = 0; touch(); rerender(); });
  box.querySelectorAll('[data-gpart]').forEach(b => b.onclick = () => { o.gpart = +b.dataset.gpart; touch(); rerender(); });
  const cur = () => { const m = genModel(o, g), ps = genParts(g, m); return [m, Math.min(o.gpart || 0, ps ? ps.length - 1 : 0)]; };
  const ta = box.querySelector('.gtext');
  ta.oninput = () => { if (promptLocked()) return; const [m, p] = cur(), k = genKey(g, m, p); o.gp = o.gp || {}; if (ta.value === genSlot(g, m, p).prompt) delete o.gp[k]; else o.gp[k] = ta.value; touch(); };
  box.querySelector('[data-gcopy]').onclick = () => { const [m, p] = cur(); copy(genText(o, g, m, p)); };
  const rs = box.querySelector('[data-greset]'); if (rs) rs.onclick = () => { if (!rs.dataset.c) { rs.dataset.c = 1; rs.textContent = '고친 내용 버리기 확인'; return; } const [m, p] = cur(); delete o.gp[genKey(g, m, p)]; touch(); rerender(); };
}
// 내보내기용 설정값_프롬프트.txt의 위쪽 설정값 부분 (프롬프트 하나 기준) — 아래에 프롬프트가 붙음
function genSettingsDoc(kind, o, g, m, part) {
  const ps = genParts(g, m), sl = genSlot(g, m, part);
  return [
    `[${kind === 'u' ? '생성 단위' : '컷'}] ${o.id} · ${genML(m)}${ps ? ` · 파트 ${part + 1}/${ps.length} (${fs2(ps[part].range[0])}–${fs2(ps[part].range[1])}초)` : ''}`,
    m === g.rec ? '★ 추천 모델 — ' + genTxt(g.why) : `(추천은 ${genML(g.rec)} — ${genTxt(g.why)})`, '',
    '[넣을 파일] — 이 폴더 안에 있습니다',
    `  참조 영상: 참조 영상\\프리비즈.mp4  (${refTag('vid', 1)})`,
    ...(sl.refs.length ? ['  참조 이미지: 참조 이미지 폴더의 파일을 이름 앞 번호 순서대로 (번호 = 프롬프트 속 이미지 번호)', ...sl.refs.map((r, n) => `    ${refTxt(r.tag)}  ${r.name} — ${r.role}`)] : ['  참조 이미지: 없음']),
    '  ※ 첫·끝 장면 칸은 쓰지 마세요 — 같이 쓰면 그 사진이 이미지 1·2번이 되어 번호가 밀립니다.', '',
    '[설정값]', ...sl.settings.map(([a, b]) => `  ${a}: ${b}`), '',
  ].join('\n');
}

/* ---------- 정리 (export) ---------- */
function piecesRange(A, B) {
  const out = [];
  for (let i = 0; i < C().length; i++) { if (ES[i] + len(i) <= A + 1e-4 || ES[i] >= B - 1e-4) continue;
    const c = C()[i], u0 = Math.max(A, ES[i]) - ES[i], u1 = Math.min(B, ES[i] + len(i)) - ES[i], dur = u1 - u0;
    if (c.still) { out.push({ type: 'img', file: c.still, fm: c.fm, dur }); continue; }
    if (!hasSrc(i) || !srcUrl(i)) { out.push({ type: 'black', dur }); continue; }
    const S = srcLen(i), file = srcRel(i), fm = c.fm;
    if (fit(i) === 'speed') { const r = S / len(i); out.push({ type: 'src', file, fm, a: c.srcIn + u0 * r, b: c.srcIn + u1 * r, speed: r, hold: 0, dur }); }
    else if (u0 >= S - FR) out.push({ type: 'src', file, fm, a: c.srcOut - FR, b: c.srcOut, speed: 1, hold: dur, dur });
    else { const b = Math.min(u1, S); out.push({ type: 'src', file, fm, a: c.srcIn + u0, b: c.srcIn + b, speed: 1, hold: Math.max(0, u1 - S), dur }); }
  }
  return out;
}
async function buildExport(u) {
  const [A, B] = unitRange(u), cs = unitCuts(u), refs = unitRefs(u), pr = preset(u), iss = unitIssues(u);
  const refNames = refs.map((k, n) => `${String(n + 1).padStart(2, '0')}_${P.refs[k].name.replace(/\s*·\s*/g, '_').replace(/\s+/g, '')}`);
  const ext = k => (P.refs[k].file.match(/\.[^.]+$/) || ['.png'])[0];
  const head = [
    `[생성 단위] ${u.id}`,
    '폴더 안내: 모델 이름 폴더 하나 = 프롬프트 하나 (설정값_프롬프트.txt · 참조 이미지 · 참조 영상). ★추천 폴더부터 쓰세요. 컷 하나씩 만들 때는 컷별 폴더.',
    `씬: ${[...new Set(cs.map(i => C()[i].scene))].map(s => s + ' ' + (P.scenes.find(x => x.id === s)?.title || '')).join(' / ')}`,
    `모델: ${pr ? pr.name : '미정'}`,
    `구간: 편집 ${fmt(A)} – ${fmt(B)} (${fs2(A)}초 – ${fs2(B)}초), 길이 ${fs2(B - A)}초`,
    `컷: ${cs.map(i => C()[i].id).join(', ')}`,
    ...(iss.length ? ['점검:', ...iss.map(([k, m]) => `  ${k === 'bad' ? '✕' : '!'} ${m}`)] : []),
    '',
    '[컷 구성] (단위 안 시간)',
  ];
  for (const i of cs) {
    const c = C()[i], s = Math.max(ES[i], A) - A, e = Math.min(ES[i] + len(i), B) - A;
    head.push(`${fs2(s).padStart(6)}–${fs2(e).padEnd(6)} ${c.id}  ${c.shot || ''}  [${c.loc || ''}]`);
    head.push('   ' + stripSubs(c.desc).replace(/\n+/g, '\n   '));
    for (const d of dlgStartIn(i, A, B, i === cs[0])) head.push('   ' + dlgLine(d, A, B, '입 안 움직임'));
    if (subsOf(c.desc).length) head.push('   [편집용 자막 — 생성 시 무시] ' + subsOf(c.desc).join(', '));
    if (c.prompt) head.push('   컷 프롬프트: ' + c.prompt.replace(/\n+/g, ' '));
    if (c.notes) head.push('   메모: ' + c.notes.replace(/\n+/g, ' '));
    head.push('');
  }
  if (u.notes) head.push('[메모]', u.notes);
  const rows = [['컷 ID', '씬', '단위 안 시작(초)', '단위 안 끝(초)', '길이(초)', '3D 프리비즈 시작(초)', '3D 프리비즈 끝(초)', '재생 방식', '카메라', '장소', '등장', '장면 설명', '대사', '노래/효과음', '컷 프롬프트', '메모', '레퍼런스', '편집용 자막']];
  const md = [`# ${u.id} 컷 정보`, '', `모델 ${pr ? pr.name : '미정'} · 길이 ${fs2(B - A)}초 · 편집 ${fs2(A)}–${fs2(B)}초`, '', '| 시간 | 컷 | 카메라 | 내용 | 대사 |', '|---|---|---|---|---|'];
  for (const i of cs) {
    const c = C()[i], s = Math.max(ES[i], A) - A, e = Math.min(ES[i] + len(i), B) - A;
    rows.push([c.id, c.scene, fs2(s), fs2(e), fs2(e - s), c.srcIn != null ? c.srcIn.toFixed(3) : '', c.srcOut != null ? c.srcOut.toFixed(3) : '', !hasSrc(i) ? '프리비즈 없음' : fit(i) === 'speed' ? '속도 ×' + rate(i).toFixed(3) : '원래 속도', c.shot, c.loc, c.cast.join(' '), stripSubs(c.desc), dlgOfCut(i).map(d => (isInner(d[1]) ? '속마음 ' + d[0] + ': ' + innerText(d[1]) : d[0] + ': ' + d[1])).join(' / '), c.snd, c.prompt, c.notes, (c.refs || []).filter(k => P.refs[k]).map(k => P.refs[k].name).join(' / '), subsOf(c.desc).join(', ')]);
    md.push(`| ${fs2(s)}–${fs2(e)} | ${c.id} | ${(c.shot || '').replace(/\|/g, '/')} | ${stripSubs(c.desc).replace(/\n+/g, ' ').replace(/\|/g, '/')} | ${dlgOfCut(i).map(d => d[0] + ': ' + d[1]).join('<br>').replace(/\|/g, '/')} |`);
  }
  return {
    folder: unitFolder(u), prefix: u.id,
    info: { summary: head.join('\n'), cutsCsv: await api.csv(rows), cutsMd: md.join('\n') + '\n', json: { id: u.id, tool: pr ? pr.name : null, start: +A.toFixed(4), end: +B.toFixed(4), length: +(B - A).toFixed(4), cuts: cs.map(i => C()[i].id), refs: refs.map((k, n) => ({ tag: refTag('img', n + 1), name: P.refs[k].name, file: refNames[n] + ext(k) })), issues: iss.map(x => x[1]), exportedAt: new Date().toISOString() } },
    ...genExport(u, A, B, cs),
  };
}
// 시댄스 프롬프트 파일·모델별 레퍼런스 폴더·파트/컷별 프리비즈
function genExport(u, A, B, cs) {
  const slots = [], videos = { unit: piecesRange(A, B) };
  const rname = (r, n) => refFile(n + 1, P.refs[r.key] ? P.refs[r.key].name : r.name);
  const refsOf = sl => sl.refs.filter(r => P.refs[r.key]).map((r, k) => ({ src: P.refs[r.key].file, name: rname(r, k) }));
  const add = (cutSlot, kind, o, g, m, part, video) => slots.push({ cut: cutSlot, dir: genSlotRel(kind, o, g, m, part).replace(/\\/g, '/'), prompt: genText(o, g, m, part), settings: genSettingsDoc(kind, o, g, m, part), refs: refsOf(genSlot(g, m, part)), video });
  const g = isImg(preset(u)) ? null : genOf('u', u);
  if (g) for (const m of ['2.0', '2.5']) {
    if (!g[m]) continue; const ps = genParts(g, m);
    if (ps) ps.forEach((p, n) => { videos['p' + n] = piecesRange(A + p.range[0], A + p.range[1]); add(false, 'u', u, g, m, n, 'p' + n); });
    else add(false, 'u', u, g, m, 0, 'unit');
  } else {
    const rs = unitRefs(u);
    const pr = preset(u), img = isImg(pr);
    slots.push({ cut: false, dir: pr ? pr.name.replace(/[\\/:*?"<>|]/g, '_') : '직접 작성 프롬프트', prompt: u.prompt && u.prompt.trim() ? u.prompt.trim() : draftPrompt(u), settings: `[생성 단위] ${u.id} · ${pr ? pr.name : '모델 미정'}${img ? ' (이미지)' : ''}\n\n[넣을 파일]\n${img ? '  참조 이미지: 참조 이미지 폴더의 파일을 번호 순서대로\n  (‘참고’ 폴더의 첫 프레임 이미지를 구도 참고로 함께 넣어도 됩니다)\n' : '  참조 영상: 참조 영상\\프리비즈.mp4\n  참조 이미지: 참조 이미지 폴더의 파일을 번호 순서대로\n'}`, refs: rs.map((k, n) => ({ src: P.refs[k].file, name: refFile(n + 1, P.refs[k].name) })), video: img ? null : 'unit' });
  }
  for (const i of cs) {
    const c = C()[i], gc = genOf('c', c); if (!gc) continue;
    videos['c:' + c.id] = piecesRange(ES[i], ES[i] + len(i));
    for (const m of ['2.0', '2.5']) if (gc[m]) add(true, 'c', c, gc, m, 0, 'c:' + c.id);
  }
  return { slots, videos };
}
async function sheetCsv() {
  const rows = [['컷 ID', '씬', '편집 시작(초)', '편집 끝(초)', '길이(초)', '3D 프리비즈 시작(초)', '3D 프리비즈 끝(초)', '상태', '생성 단위', '카메라', '장소', '등장', '장면 설명', '대사', '컷 프롬프트', '메모']];
  C().forEach((c, i) => rows.push([c.id, c.scene, fs2(ES[i]), fs2(ES[i] + len(i)), fs2(len(i)), c.srcIn ?? '', c.srcOut ?? '', c.status || '대기', P.units.filter(u => unitCuts(u).includes(i)).map(u => u.id).join(' '), c.shot, c.loc, c.cast.join(' '), c.desc, dlgOfCut(i).map(d => d[0] + ': ' + d[1]).join(' / '), c.prompt, c.notes]));
  return api.csv(rows);
}
async function summaryCsv() {
  const rows = [['ID', '폴더', '도구', '시작(초)', '끝(초)', '길이(초)', '컷', '레퍼런스 수', '상태', '점검']];
  for (const u of P.units) { const [a, b] = unitRange(u); rows.push([u.id, unitFolder(u), preset(u)?.name || '', fs2(a), fs2(b), fs2(b - a), unitCuts(u).map(i => C()[i].id).join(' '), unitRefs(u).length, u.status || '대기', unitIssues(u).map(x => x[1]).join(' / ')]); }
  return api.csv(rows);
}
let exIds = [];
// 패키지 항목 (고른 것만 만들기) — 마지막 선택을 기억
const EX_ITEMS = [
  ['prompt', '설정값 · 프롬프트', '각 폴더의 설정값_프롬프트.txt 하나 — 위: 넣을 파일 순서 · 길이·화질 등, 아래: 그대로 붙여 넣는 프롬프트'],
  ['refs', '참조 이미지', '각 폴더의 참조 이미지 — 파일 이름 앞 번호 = 프롬프트 속 이미지 번호'],
  ['previs', '참조 영상 (프리비즈)', '각 폴더의 참조 영상\\프리비즈.mp4 — 그 구간만의 3D 프리비즈'],
  ['plan', '배치도 영상', '배치도\\배치도.mp4 — 평면도·인물 위치·동선·카메라 (확인용, 생성 도구에는 넣지 않음) · 컷별 폴더를 고르면 배치도\\컷별\\컷ID.mp4도'],
  ['cuts', '컷별 폴더', '컷별\\컷ID\\모델 이름… — 컷 하나씩 만들 때'],
  ['info', '참고 자료', '참고 — 단위 요약 · 컷 정보 · 첫/마지막 프레임'],
]
/* 작업 중에는 ‘닫기’ 버튼이 ‘취소’가 됨 */
let jobBusy = false, jobCancelReq = false;
async function runJob(btnId, fn) {
  const b = $(btnId), label = b.textContent; jobBusy = true; jobCancelReq = false;
  b.textContent = '취소'; b.classList.add('danger'); b.title = '지금 하는 작업을 멈춥니다';
  await api.jobStart();
  try { return await fn(); }
  finally { await api.jobEnd().catch(() => {}); jobBusy = false; b.textContent = label; b.classList.remove('danger'); b.title = ''; b.disabled = false; }
}
function requestCancel(btnId, statusId) {
  if (!jobBusy || jobCancelReq) return; jobCancelReq = true;
  $(btnId).textContent = '취소하는 중…'; $(btnId).disabled = true; if (statusId) $(statusId).textContent = '취소하는 중… (지금 쓰던 파일을 정리하고 멈춥니다)';
  api.jobCancel();
}
const exItemsGet = () => { try { const v = JSON.parse(localStorage.getItem('jb-exItems2')); if (Array.isArray(v)) return v.filter(k => EX_ITEMS.some(x => x[0] === k)); } catch {} return EX_ITEMS.map(x => x[0]); };
const exItemsSet = v => { try { localStorage.setItem('jb-exItems2', JSON.stringify(v)); } catch {} };
function openExport(ids) {
  if (!P.units.length) { toast('생성 단위가 없습니다. 타임라인의 ‘생성 단위’ 줄에서 구간을 끌어 만드세요.', 4000); return; }
  exIds = P.units.map(u => u.id); const pickIds = new Set(ids || exIds);
  $('exDir').textContent = '이 브라우저 안 ‘생성단위’ — 다 만든 뒤 ZIP으로 받기';
  const it = exItemsGet();
  $('exItems').innerHTML = EX_ITEMS.map(([k, n, sub]) => `<label class="ck exit"><input type="checkbox" data-exi="${k}"${it.includes(k) ? ' checked' : ''}><span><b>${n}</b><span class="sub">${sub}</span></span></label>`).join('');
  $('exList').innerHTML = `<table class="ul"><thead><tr><th><input type="checkbox" id="exAllU" title="모두 고르기"></th><th>ID</th><th>폴더</th><th>길이</th><th>점검</th><th>결과</th></tr></thead><tbody>${exIds.map(id => { const u = P.units.find(x => x.id === id); const iss = unitIssues(u); const [a, b] = unitRange(u); return `<tr><td><input type="checkbox" data-exu="${id}"${pickIds.has(id) ? ' checked' : ''}></td><td class="mono">${id}</td><td class="mono" style="white-space:normal">${esc(unitFolder(u))}</td><td class="mono">${fs2(b - a)}s</td><td>${iss.length ? iss.map(([k, m]) => `<div class="${k === 'bad' ? 'bad' : 'warn'}">${esc(m)}</div>`).join('') : '<span style="color:var(--ok)">OK</span>'}</td><td id="ex-${id}"></td></tr>`; }).join('')}</tbody></table>`;
  const sync = () => { const us = [...document.querySelectorAll('[data-exu]')], n = us.filter(b => b.checked).length, its = [...document.querySelectorAll('[data-exi]:checked')].map(b => b.value === 'on' ? b.dataset.exi : b.dataset.exi);
    $('exAllU').checked = n === us.length; $('exAllU').indeterminate = n > 0 && n < us.length;
    exItemsSet(its); $('exStatus').textContent = `${n}개 단위 · ${its.length === EX_ITEMS.length ? '전부 (단위 폴더를 통째로 새로 만듦)' : its.length ? EX_ITEMS.filter(x => its.includes(x[0])).map(x => x[1]).join(', ') + '만 (그 항목만 지우고 새로 씀, 나머지는 그대로)' : '고른 항목 없음'}`;
    $('exGo').disabled = !n || !its.length; };
  $('exAllU').onchange = e => { document.querySelectorAll('[data-exu]').forEach(b => { b.checked = e.target.checked; }); sync(); };
  document.querySelectorAll('[data-exu],[data-exi]').forEach(b => b.onchange = sync);
  $('exItemsAll').onclick = () => { const bs = [...document.querySelectorAll('[data-exi]')], on = !bs.every(b => b.checked); bs.forEach(b => { b.checked = on; }); sync(); };
  sync(); $('exportModal').hidden = false;
}
$('bExportAll').onclick = () => openExport();
$('exCancel').onclick = () => { if (jobBusy) requestCancel('exCancel', 'exStatus'); else $('exportModal').hidden = true; };
api.on('export:progress', d => { const c = $('ex-' + d.folder.split('_')[0]); if (c) c.textContent = d.msg; $('exStatus').textContent = `${d.k + 1}/${d.total} ${d.folder.split('_')[0]} — ${d.msg}`; });
$('exGo').onclick = async () => {
  $('exGo').disabled = true; touch(true); $('exStatus').textContent = '준비하는 중…';
  await runJob('exCancel', async () => {
  try {
    const ids = [...document.querySelectorAll('[data-exu]:checked')].map(b => b.dataset.exu), items = [...document.querySelectorAll('[data-exi]:checked')].map(b => b.dataset.exi);
    for (const id of exIds) { const c = $('ex-' + id); if (c) c.textContent = ids.includes(id) ? '대기' : ''; }
    const units = []; for (const id of ids) units.push(await buildExport(P.units.find(x => x.id === id)));
    if (items.includes('previs') && !anyReel()) toast('3D 프리비즈(프리비즈) 영상이 연결되어 있지 않아 프리비즈 영상은 만들지 못합니다 — 설정 탭에서 3D 프리비즈를 연결하세요', 5000);
    const res = await api.exportUnits({ units, items, summaryCsv: await summaryCsv(), sheetCsv: await sheetCsv(), previs: P.previs, ar: arOf().slice(1, 3), renderPrevis: items.includes('previs') && (anyReel() || C().some(c => c.still)) });
    // 배치도 영상: 단위마다 배치도\배치도.mp4 (+ 컷별 폴더를 고르면 배치도\컷별\컷ID.mp4)
    if (items.includes('plan')) for (let k = 0; k < res.length; k++) {
      const r = res[k], u = P.units.find(x => x.id === ids[k]); if (!r.ok || !u) continue;
      if (jobCancelReq) { r.planCancelled = true; continue; }
      const cs = unitCuts(u), cell = $('ex-' + u.id);
      if (!cs.some(i => C()[i].plan)) { r.planNote = '배치도 없음'; continue; }
      const [A, B] = unitRange(u), out = r.rel + '/배치도/배치도.mp4';
      try {
        await renderPlanRange(A, B, u.id, out, f => { const m = `배치도 영상 만드는 중 ${Math.round(f * 100)}%`; if (cell) cell.textContent = m; $('exStatus').textContent = `${k + 1}/${res.length} ${u.id} — ${m}`; });
        if (items.includes('cuts')) for (const i of cs) {
          const a = Math.max(ES[i], A), b = Math.min(ES[i] + len(i), B);
          if (cell) cell.textContent = `컷별 배치도 ${C()[i].id}`;
          await api.planTrim(out, r.rel + '/배치도/컷별/' + C()[i].id + '.mp4', a - A, b - A);
        }
        r.planOk = true;
      } catch (e) { if (jobCancelReq) r.planCancelled = true; else r.planErr = e.message; }
    }
    for (const r of res) { const c = $('ex-' + r.folder.split('_')[0]); if (!c) continue;
      if (r.cancelled) { c.innerHTML = `<span class="warn">취소 — ${r.untouched ? '손대지 않음' : '만들다 멈춤 (다시 만들어 주세요)'}</span>`; continue; }
      c.innerHTML = r.ok ? `<span style="color:var(--ok)">완료</span>${r.missing.length ? `<div class="warn">이미지 없음 ${r.missing.length}</div>` : ''}${r.previsErr ? `<div class="bad">프리비즈 실패: ${esc(r.previsErr)}</div>` : ''}${r.planNote ? `<div class="note">${esc(r.planNote)}</div>` : ''}${r.planCancelled ? '<div class="warn">배치도 영상 취소</div>' : ''}${r.planErr ? `<div class="bad">배치도 영상 실패: ${esc(r.planErr)}</div>` : ''}` : `<span class="bad">실패: ${esc(r.error)}</span>`; }
    await afterExport('생성단위', $('exStatus'), '생성 패키지 ZIP으로 받기', jobCancelReq ? '취소했습니다. ‘완료’인 단위는 그대로 쓸 수 있고, ‘만들다 멈춤’인 단위는 다시 만들어 주세요.' : '생성 패키지를 만들었습니다.');
  } catch (e) { $('exStatus').textContent = jobCancelReq ? '취소했습니다.' : '실패: ' + e.message; }
  });
  $('exGo').disabled = false;
};
/* 배치도 영상 (정리할 때 생성 단위마다 배치도.mp4) */
const imgCache = {};
const loadImg = src => imgCache[src] || (imgCache[src] = new Promise(res => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = src; }));
const svgImg = svg => new Promise(res => { const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' })); const im = new Image(); im.onload = () => { URL.revokeObjectURL(url); res(im); }; im.onerror = () => { URL.revokeObjectURL(url); res(null); }; im.src = url; });
async function renderPlanVideo(u, rel, prog) { const [A, B] = unitRange(u); return renderPlanRange(A, B, u.id, rel, prog); }
async function renderPlanRange(A, B, tag, rel, prog, fps) {
  const FPS = fps || 24, CW = 1280, CH = 720, HB = 52, font = "'Malgun Gothic','Apple SD Gothic Neo','Noto Sans KR',sans-serif";
  const n = Math.max(1, Math.round((B - A) * FPS));
  const cv = document.createElement('canvas'); cv.width = CW; cv.height = CH; const g = cv.getContext('2d');
  const job = await api.planOpen(rel, FPS); let err = null, lastSvg = '', lastOv = null, pending = null;
  try {
    for (let f = 0; f < n; f++) {
      if (jobCancelReq) throw new Error('취소했습니다');
      const t = Math.min(A + (f + .5) / FPS, EDUR - 1e-4), i = cutAtE(t), c = C()[i], L = len(i), uu = L > 0 ? Math.max(0, Math.min(1, (t - ES[i]) / L)) : 0;
      g.fillStyle = '#0b0f12'; g.fillRect(0, 0, CW, CH);
      const ref = c.plan && P.refs[c.plan], im = ref ? await loadImg(urlOf(ref.file)) : null;
      if (im || ref) {
        const W = im ? im.naturalWidth : 1600, H = im ? im.naturalHeight : 900, sc = Math.min(CW / W, (CH - HB) / H), dw = W * sc, dh = H * sc, dx = (CW - dw) / 2, dy = HB + (CH - HB - dh) / 2;
        if (im) { g.globalAlpha = .6; g.drawImage(im, dx, dy, dw, dh); g.globalAlpha = 1; } else { g.fillStyle = '#1b2228'; g.fillRect(dx, dy, dw, dh); g.fillStyle = '#5f6b75'; g.font = `500 18px ${font}`; g.fillText('평면도 이미지 파일을 찾을 수 없음', dx + 12, dy + 26); }
        const svg = mapSvg(c.marks || {}, W, H, uu, { export: true, w: Math.round(dw), h: Math.round(dh), font });
        const ov = svg === lastSvg ? lastOv : await svgImg(svg); lastSvg = svg; lastOv = ov; // 움직임이 없는 구간은 다시 그리지 않음
        if (ov) g.drawImage(ov, dx, dy, dw, dh);
      } else { g.fillStyle = '#5f6b75'; g.font = `600 28px ${font}`; g.textAlign = 'center'; g.fillText('이 컷은 배치도 없음', CW / 2, CH / 2 + 10); g.textAlign = 'left'; }
      g.fillStyle = '#11161b'; g.fillRect(0, 0, CW, HB);
      g.fillStyle = '#e8913a'; g.font = `700 24px ${font}`; g.fillText(tag, 18, 34);
      g.fillStyle = '#ebe5da'; g.font = `600 22px ${font}`; g.fillText(c.id + (ref ? '  ·  ' + ref.name : ''), 96, 34);
      const tc = `${fmt(t - A)} / ${fmt(B - A)}`; g.fillStyle = '#8e99a3'; g.font = '500 20px Consolas,ui-monospace,monospace'; g.fillText(tc, CW - 18 - g.measureText(tc).width, 34);
      const blob = await new Promise(r => cv.toBlob(r, 'image/jpeg', .9));
      if (pending) await pending; // 앞 프레임을 보내는 동안 다음 프레임을 그림
      pending = blob.arrayBuffer().then(b => api.planFrame(job, new Uint8Array(b)));
      if (prog && f % 12 === 0) prog(f / n);
    }
    if (pending) await pending;
  } catch (e) { err = e; }
  if (jobCancelReq) { await api.planAbort(job); throw Object.assign(new Error('취소했습니다'), { cancelled: true }); }
  await api.planClose(job);
  if (err) throw err;
}
/* ---------- 팀원 공유: 내보내기 / 가져오기 ---------- */
// 처음 나눠 준 프로젝트에 이미 있는 레퍼런스 — 이 밖의 이미지만 공유 파일에 넣음
const BASE_REFS = new Set();
// 항목별로 옮기는 필드 (컷 / 생성 단위)
const SH_ITEMS = [
  { k: 'len', name: '타임라인 길이', sub: '컷 길이 · 길이를 바꿨을 때 맞춤 방식 · 3D 프리비즈 구간 · 컷마다 넣은 프리비즈 영상 · 이미지 · 화면 맞춤', cut: ['len', 'fit', 'srcIn', 'srcOut', 'src', 'still', 'fm'], unit: [] },
  { k: 'plan', name: '배치도', sub: '평면도 · 인물 위치 · 정면 방향 · 동선 · 카메라', cut: ['plan', 'marks'], unit: [] },
  { k: 'prompt', name: '프롬프트', sub: '컷 프롬프트 · 생성 단위 프롬프트', cut: ['prompt'], unit: ['prompt'] },
  { k: 'refs', name: '레퍼런스', sub: '컷·생성 단위의 레퍼런스 선택 · 새로 추가한 레퍼런스 이미지', cut: ['refs'], unit: ['extraRefs', 'excludeRefs'] },
  { k: 'status', name: '상태 · 메모', sub: '컷·생성 단위의 상태(대기·생성 중 …) · 메모', cut: ['status', 'notes'], unit: ['status', 'notes'] },
  { k: 'units', name: '생성 단위 구성', sub: '단위 만들기·지우기 · 구간 · 생성 도구 (받는 쪽 그 범위의 단위 목록이 이것으로 바뀜)', cut: [], unit: ['a', 'b', 'tool'] },
  { k: 'dlg', name: '대사 타이밍', sub: '타임라인 대사 줄의 위치 · 길이 · 지운 대사', cut: [], unit: [] },
  { k: 'takes', name: 'AI 생성 최종 영상', sub: '생성 단위에 가져온 영상 · 이미지 파일, 고른 테이크와 놓인 위치 · 화면 맞춤 (파일이 커질 수 있음)', cut: [], unit: ['takes', 'pick', 'goff', 'tin', 'fm'] },
];
const allScenes = () => [...new Set(C().map(c => c.scene))];
const unitScene = u => { const cs = unitCuts(u); return cs.length ? C()[cs[0]].scene : null; };
const clone = v => v == null ? null : JSON.parse(JSON.stringify(v));
const fmtSize = n => n > 1048576 ? (n / 1048576).toFixed(1) + 'MB' : Math.max(1, Math.round(n / 1024)) + 'KB';
// ‘전체’ 라디오 ↔ 체크 상자 연동 (전체=모두 체크, 하나라도 빼면 ‘고른 것만’, 모두 체크하면 ‘전체’)
function linkAll(radioName, boxSel, pickVal, fallback) {
  let saved = null;
  document.querySelectorAll(`input[name=${radioName}]`).forEach(r => r.onchange = () => {
    const boxes = [...document.querySelectorAll(boxSel)];
    if (r.value === 'all' && r.checked) { saved = boxes.filter(b => b.checked).map(b => b.value); boxes.forEach(b => { b.checked = true; }); }
    if (r.value === pickVal && r.checked && boxes.every(b => b.checked)) { const keep = saved && saved.length && saved.length < boxes.length ? saved : fallback(); boxes.forEach(b => { b.checked = keep.includes(b.value); }); }
  });
  return () => { const boxes = [...document.querySelectorAll(boxSel)]; document.querySelector(`input[name=${radioName}][value=${boxes.every(b => b.checked) ? 'all' : pickVal}]`).checked = true; };
}
const syncScenes = linkAll('shScope', '[data-shsc]', 'scenes', () => [C()[cur].scene]);
const syncItems = linkAll('shItemScope', '[data-shit]', 'pick', () => ['prompt']);
$('shScenes').addEventListener('change', syncScenes);
$('shItems').addEventListener('change', syncItems);
if ($('bShareOut')) $('bShareOut').onclick = () => {
  const sAll = document.querySelector('input[name=shScope]:checked').value === 'all', iAll = document.querySelector('input[name=shItemScope]:checked').value === 'all';
  const keepItems = new Set([...document.querySelectorAll('[data-shit]:checked')].map(b => b.value));
  $('shScenes').innerHTML = allScenes().map(s => `<label class="ck"><input type="checkbox" data-shsc value="${s}"${sAll || s === C()[cur].scene ? ' checked' : ''}> ${s}</label>`).join('');
  $('shItems').innerHTML = SH_ITEMS.map(it => `<label class="ck"><input type="checkbox" data-shit value="${it.k}"${iAll || keepItems.has(it.k) ? ' checked' : ''}><span><b>${it.name}</b><span class="sub">${it.sub}</span></span></label>`).join('');
  $('shOutStatus').textContent = ''; $('shOutGo').disabled = false; $('shareOutModal').hidden = false;
};
$('shOutCancel').onclick = () => { if (jobBusy) requestCancel('shOutCancel', 'shOutStatus'); else $('shareOutModal').hidden = true; };
try { $('shPlanVid').checked = localStorage.getItem('jb-shPlanVid') === '1'; } catch {}
$('shPlanVid').onchange = e => { try { localStorage.setItem('jb-shPlanVid', e.target.checked ? '1' : '0'); } catch {} };
api.on('share:progress', d => { const el = d.apply ? $('shInStatus') : $('shOutStatus'); if (el) el.textContent = `${d.apply ? '파일 푸는 중' : '파일 묶는 중'} ${d.k}/${d.n}`; });
$('shOutGo').onclick = async () => {
  const sAll = document.querySelector('input[name=shScope]:checked').value === 'all';
  const scenes = [...document.querySelectorAll('[data-shsc]:checked')].map(x => x.value);
  const items = SH_ITEMS.filter(it => document.querySelector(`[data-shit][value=${it.k}]`).checked);
  if (!scenes.length) { $('shOutStatus').textContent = '씬을 하나 이상 고르세요'; return; }
  if (!items.length) { $('shOutStatus').textContent = '항목을 하나 이상 고르세요'; return; }
  touch(true);
  const cutF = items.flatMap(it => it.cut), unitF = items.flatMap(it => it.unit);
  const cuts = cutF.length ? C().filter(c => scenes.includes(c.scene)).map(c => { const o = { id: c.id }; for (const f of cutF) o[f] = clone(c[f]); return o; }) : [];
  const units = unitF.length ? P.units.filter(u => scenes.includes(unitScene(u))).map(u => { const o = { id: u.id, key: u.key, a: clone(u.a), b: clone(u.b) }; for (const f of unitF) o[f] = clone(u[f]); return o; }) : [];
  const used = new Set();
  for (const c of cuts) { for (const k of c.refs || []) used.add(k); if (c.plan) used.add(c.plan); }
  for (const u of units) for (const k of u.extraRefs || []) used.add(k);
  const refs = {}; for (const k of used) if (P.refs[k]) refs[k] = P.refs[k];
  const files = Object.entries(refs).filter(([k]) => !BASE_REFS.has(k)).map(([, r]) => r.file);
  if (items.some(it => it.k === 'takes')) for (const u of units) for (const t of u.takes || []) files.push(t.file);
  if (items.some(it => it.k === 'len')) for (const c of cuts) for (const f of [c.src, c.still]) if (f && !files.includes(f)) files.push(f); // 컷마다 넣은 프리비즈 영상 · 이미지
  const d = new Date(), p2 = v => String(v).padStart(2, '0'), stamp = `${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}`;
  const allItems = items.length === SH_ITEMS.length;
  const withVid = $('shPlanVid').checked;
  const name = `제작보드공유_${sAll ? '전체씬' : scenes.join('-')}_${allItems ? '전체항목' : items.map(it => it.name.replace(/\s|·/g, '')).join('+')}${withVid ? '+배치도영상' : ''}_${stamp}.zip`;
  const sceneOfCutId = id => (C().find(c => c.id === id) || {}).scene;
  const dlg = items.some(it => it.k === 'dlg') ? (P.dlg || []).filter(x => scenes.includes(sceneAt(dlgRange(x)[0]))).map(x => { const [a, b] = dlgRange(x); return { key: x.key, who: x.who, text: x.text, t0: r4(a), t1: r4(b) }; }) : undefined;
  const data = { kind: 'jejak-board-share', format: 2, dlg, version: INFO.version, created: d.toISOString(), title: P.title || '', scopeAll: sAll, scenes, items: items.map(it => it.k), cuts, units, refs };
  $('shOutGo').disabled = true; $('shOutStatus').textContent = '준비하는 중…';
  await runJob('shOutCancel', async () => {
  try {
    let filePath = null; const planVideos = [];
    if (withVid) {
      // 저장 위치를 먼저 고르고 (오래 걸리는 영상 만들기 뒤에 창이 뜨지 않게), 씬마다 배치도 영상을 만들어 넣음
      filePath = await api.sharePick(name); if (!filePath) { $('shOutStatus').textContent = ''; return; }
      const vs = scenes.map(sc => ({ sc, idx: C().map((c, i) => c.scene === sc ? i : -1).filter(i => i >= 0) })).filter(x => x.idx.some(i => C()[i].plan));
      if (!vs.length) toast('고른 씬에 배치도가 있는 컷이 없어 배치도 영상은 넣지 않습니다', 4000);
      for (let k = 0; k < vs.length; k++) {
        const { sc, idx } = vs[k], last = idx[idx.length - 1], A = ES[idx[0]], B = ES[last] + len(last), rel = `공유/배치도 영상/${stamp}/${sc}_배치도.mp4`;
        await renderPlanRange(A, B, sc, rel, f => { $('shOutStatus').textContent = `배치도 영상 만드는 중 — ${sc} (${k + 1}/${vs.length}) ${Math.round(f * 100)}%`; }, 12); // 확인용이라 초당 12장 (만드는 시간 절반)
        planVideos.push(rel); files.push(rel);
      }
    }
    data.planVideos = planVideos;
    $('shOutStatus').textContent = '저장하는 중…';
    const r = await api.shareExport({ name, data, files, filePath });
    if (r && r.cancelled && planVideos.length) await api.shareDropPlan(stamp);
    $('shOutStatus').textContent = !r ? '' : r.cancelled ? '취소했습니다 — 공유 파일은 만들지 않았습니다.' : `${r.outName ? `PC 폴더 ‘${r.outName}/공유’에 ` : ''}저장했습니다 — ${fmtSize(r.size)}${r.files ? `, 파일 ${r.files}개 포함` : ''}${planVideos.length ? ` (배치도 영상 ${planVideos.length}개)` : ''}${r.missing.length ? ` (찾지 못한 파일 ${r.missing.length}개는 뺌)` : ''}. 이 파일을 팀원에게 보내세요.`;
  } catch (e) { if (jobCancelReq && withVid) await api.shareDropPlan(stamp); $('shOutStatus').textContent = jobCancelReq ? '취소했습니다 — 공유 파일은 만들지 않았습니다.' : '실패: ' + e.message; }
  });
  $('shOutGo').disabled = false;
};
let shareData = null;
// 같은 생성 단위 찾기: 고유 키가 같거나, 구간(시작·끝 컷과 위치)이 같으면 같은 단위로 봄
const anchorKey = u => u.a && u.b ? `${u.a.cut}@${(+u.a.off).toFixed(3)}~${u.b.cut}@${(+u.b.off).toFixed(3)}` : '';
function unitMatcher() { const byKey = new Map(P.units.map(u => [u.key, u])), byRange = new Map(P.units.map(u => [anchorKey(u), u])); return su => byKey.get(su.key) || byRange.get(anchorKey(su)) || null; }
// 받은 파일의 항목별로 내 프로젝트와 다른 곳이 몇 개인지
function shareDiff(d) {
  const byId = new Map(C().map(c => [c.id, c])), match = unitMatcher(), out = {};
  const items = d.format === 2 ? d.items : ['len', 'plan', 'prompt', 'refs', 'status', 'units'];
  for (const k of items) {
    const it = SH_ITEMS.find(x => x.k === k); if (!it) continue;
    let nc = 0, nu = 0;
    for (const c of d.cuts || []) { const m = byId.get(c.id); if (m && it.cut.some(f => f in c && JSON.stringify(m[f] ?? null) !== JSON.stringify(c[f] ?? null))) nc++; }
    if (k === 'units') { const mine = P.units.filter(u => d.scenes.includes(unitScene(u))); nu = Math.max(mine.length, (d.units || []).length); }
    else for (const u of d.units || []) { const m = match(u); if (!m || it.unit.some(f => f in u && JSON.stringify(m[f] ?? null) !== JSON.stringify(u[f] ?? null))) if (it.unit.length) nu++; }
    out[k] = { nc, nu };
  }
  if (out.dlg) { const key = x => { const [a, b] = dlgRange(x); return JSON.stringify([x.who, x.text, r4(a), r4(b)]); }; const mine = (P.dlg || []).filter(x => d.scenes.includes(sceneAt(dlgRange(x)[0]))).map(key), theirs = (d.dlg || []).map(key); out.dlg = { same: mine.length === theirs.length && mine.every(x => theirs.includes(x)), n: theirs.length }; }
  return out;
}
if ($('bShareIn')) $('bShareIn').onclick = async () => {
  let d; try { d = await api.shareOpen(); } catch (e) { toast('가져오지 못했습니다: ' + e.message, 5000); return; } if (!d) return;
  if (d.format !== 2) { // 예전 공유 파일(.json): 컷 전체 필드 + 생성 단위 구성
    d.items = ['len', 'plan', 'prompt', 'refs', 'status'].concat(d.units ? ['units', 'status', 'prompt', 'refs'] : []);
    d.items = [...new Set(d.items)]; d.cuts = d.cuts || []; d.units = (d.units || []).map(u => ({ ...u, key: u.key || ukey() })); d.format = 2;
  }
  shareData = d;
  const ids = new Set(C().map(c => c.id)), unknown = d.cuts.filter(c => !ids.has(c.id)).map(c => c.id);
  const diff = shareDiff(d), scope = d.scopeAll ? '전체 씬' : d.scenes.join(', ');
  const fNew = Object.values(d.fileStatus || {}).filter(v => v !== 'same').length;
  $('shInInfo').innerHTML = `<b>${esc(d.source.split(/[\\/]/).pop())}</b><br>보낸 앱 버전 ${esc(d.version || '?')} · 만든 시각 ${new Date(d.created).toLocaleString('ko-KR')}<br>범위: ${esc(scope)}`
    + (unknown.length ? `<br><span class="warn">내 프로젝트에 없는 컷 ${unknown.length}개는 건너뜁니다: ${esc(unknown.slice(0, 6).join(', '))}${unknown.length > 6 ? ' …' : ''}</span>` : '')
    + (fNew ? `<br>내 폴더에 없는 파일 ${fNew}개(레퍼런스 이미지·생성 영상)를 함께 풀어 넣습니다.` : '')
    + ((d.planVideos || []).length ? `<br>배치도 영상 ${d.planVideos.length}개가 들어 있습니다 — 덮어쓰기를 누르면 프로젝트의 <span class="mono">공유\\배치도 영상</span> 폴더에 풀어 넣습니다 (확인용).` : '');
  const cnt = k => { const x = diff[k]; if (!x) return ''; if (k === 'units') return `<span class="cnt">내 단위 → 파일의 단위 ${d.units.length}개로 교체</span>`;
 if (k === 'dlg') return `<span class="cnt">${x.same ? '내 것과 같음' : `그 씬의 내 대사 → 파일의 대사 ${x.n}개로 교체`}</span>`; const parts = []; if (x.nc) parts.push(`컷 ${x.nc}개`); if (x.nu) parts.push(`단위 ${x.nu}개`); return `<span class="cnt">${parts.length ? '다른 곳: ' + parts.join(' · ') : '내 것과 같음'}</span>`; };
  $('shInItems').innerHTML = SH_ITEMS.filter(it => d.items.includes(it.k)).map(it => `<label class="ck"><input type="checkbox" data-shin value="${it.k}" checked><span><b>${it.name}</b>${cnt(it.k)}<span class="sub">${it.sub}</span></span></label>`).join('') || '<p class="note">덮어쓸 항목이 없습니다.</p>';
  $('shInAll').checked = true;
  $('shInStatus').textContent = ''; $('shInGo').disabled = false; $('shareInModal').hidden = false;
};
$('shInAll').onchange = e => { document.querySelectorAll('[data-shin]').forEach(b => { b.checked = e.target.checked; }); };
$('shInItems').addEventListener('change', () => { $('shInAll').checked = [...document.querySelectorAll('[data-shin]')].every(b => b.checked); });
$('shInCancel').onclick = () => { $('shareInModal').hidden = true; };
$('shInGo').onclick = async () => {
  const d = shareData; if (!d) return;
  const pick = new Set([...document.querySelectorAll('[data-shin]:checked')].map(b => b.value));
  if (!pick.size) { $('shInStatus').textContent = '덮어쓸 항목을 고르세요'; return; }
  const items = SH_ITEMS.filter(it => pick.has(it.k)), cutF = items.flatMap(it => it.cut), unitF = items.flatMap(it => it.unit).filter(f => !['a', 'b', 'tool'].includes(f));
  // 풀어 넣을 파일: 고른 항목에 쓰이는 것만
  const need = new Set();
  if (pick.has('refs') || pick.has('plan')) for (const r of Object.values(d.refs || {})) need.add(r.file);
  if (pick.has('takes')) for (const u of d.units || []) for (const t of u.takes || []) need.add(t.file);
  if (pick.has('len')) for (const c of d.cuts || []) for (const f of [c.src, c.still]) if (f) need.add(f);
  for (const f of d.planVideos || []) need.add(f);
  const rels = Object.keys(d.fileStatus || {}).filter(r => need.has(r) && d.fileStatus[r] !== 'same');
  $('shInGo').disabled = true;
  try {
    const res = await api.shareApply(rels);
    const rp = f => res.remap[f] || f;
    histBefore('가져오기 (' + items.map(it => it.name).join(', ') + ')');
    if (pick.has('refs') || pick.has('plan')) for (const [k, r] of Object.entries(d.refs || {})) if (!P.refs[k]) P.refs[k] = { ...r, file: rp(r.file) };
    let nc = 0;
    if (cutF.length) for (const sc of d.cuts) { const c = C().find(x => x.id === sc.id); if (!c) continue; let hit = false; for (const f of cutF) if (f in sc) { if (JSON.stringify(c[f] ?? null) !== JSON.stringify(sc[f] ?? null)) hit = true; c[f] = f === 'marks' ? (clone(sc[f]) || {}) : f === 'refs' ? (clone(sc[f]) || []) : clone(sc[f]); } if (hit) nc++; }
    layout();
    const takeFix = u => { if (u.takes) u.takes = u.takes.map(t => ({ ...t, file: rp(t.file) })); if (u.pick) u.pick = rp(u.pick); };
    let nu = 0, skipped = 0;
    const exists = su => C().some(c => c.id === su.a?.cut) && C().some(c => c.id === su.b?.cut);
    if (pick.has('units')) {
      const match = unitMatcher();
      const keep = P.units.filter(u => !d.scenes.includes(unitScene(u)));
      const next = [];
      for (const su of d.units) {
        if (!exists(su)) { skipped++; continue; }
        const base = match(su) || { key: su.key || ukey(), prompt: '', notes: '', extraRefs: [], excludeRefs: [], takes: [], pick: null, status: '대기' };
        const u = { ...base, id: su.id, a: clone(su.a), b: clone(su.b), tool: su.tool || base.tool || 'seedance25' };
        for (const f of unitF) if (f in su) u[f] = clone(su[f]);
        takeFix(u); next.push(u); nu++;
      }
      P.units = keep.concat(next); selUnit = null; renumberUnits();
    } else if (unitF.length) {
      const match = unitMatcher();
      for (const su of d.units) { const u = match(su); if (!u) { skipped++; continue; } for (const f of unitF) if (f in su) u[f] = clone(su[f]); takeFix(u); nu++; }
    }
    if (pick.has('dlg') && Array.isArray(d.dlg)) { const inc = d.dlg.filter(x => x.t0 != null || (C().some(c => c.id === x.a?.cut) && C().some(c => c.id === x.b?.cut))).map(clone); dlgAbs(inc); P.dlg = (P.dlg || []).filter(x => !d.scenes.includes(sceneAt(dlgRange(x)[0]))).concat(inc); selDlg = null; }
    mapSel = null; gvUnit = undefined; thumbs = {}; thumbTried.clear();
    touch(true); relayout(); renderPane(); requestThumbs(); applyVideo(true);
    $('shInStatus').innerHTML = `덮어썼습니다 — ${items.map(it => it.name).join(', ')} · 바뀐 컷 ${nc}개${unitF.length || pick.has('units') ? ` · 생성 단위 ${nu}개` : ''}${res.wrote ? ` · 파일 ${res.wrote}개 풀어 넣음` : ''}${(d.planVideos || []).length ? ` · 배치도 영상은 공유\\배치도 영상 폴더에 <button class="btn sm" type="button" id="shInPlanOpen">열기</button>` : ''}${skipped ? ` · <span class="warn">내 프로젝트에 맞는 단위가 없어 건너뜀 ${skipped}개 (‘생성 단위 구성’도 함께 가져오면 들어옵니다)</span>` : ''}<br>이전 상태: Ctrl+Z 또는 ${esc(res.backup)}`;
    if ($('shInPlanOpen')) $('shInPlanOpen').onclick = () => api.open('공유/배치도 영상');
    toast('가져오기를 마쳤습니다', 3000);
  } catch (e) { $('shInStatus').textContent = '실패: ' + e.message; $('shInGo').disabled = false; }
};
if ($('bOpenDir')) $('bOpenDir').onclick = () => api.open('');
$('bSave').onclick = () => saveNow('manual');
$('bUndo').onclick = () => undo();
$('bRedo').onclick = () => redo();

/* ---------- Premiere Pro XML ---------- */
const F24 = t => Math.round(t * 24);
function premiereJob(scope) {
  const sc = C()[cur].scene;
  const idx = C().map((c, i) => i).filter(i => scope === 'all' || C()[i].scene === sc);
  const T0 = ES[idx[0]], T1 = scope === 'all' ? PEND : ES[idx[idx.length - 1]] + len(idx[idx.length - 1]); // 전체: 컷 뒤에 놓은 생성 영상 · 레퍼런스 · 오디오까지
  const v1 = [], v2 = [], v3 = [], aud = Array.from({ length: AMAX }, () => []), markers = [];
  // 생성 영상은 생성 단위 이름 폴더로 묶어 넣음 (ZIP 안: 생성영상/U01/…)
  const unitAs = (u, take) => '생성영상/' + u.id + '/' + take.name;
  for (const i of idx) {
    const c = C()[i], s = F24(ES[i] - T0), e = F24(ES[i] + len(i) - T0);
    markers.push({ f: s, name: c.id + (c.shot ? ' · ' + c.shot.split(' · ')[0] : '') + (subsOf(c.desc).length ? ' · 자막: ' + subsOf(c.desc).join(', ') : ''), comment: (subsOf(c.desc).length ? '[자막] ' + subsOf(c.desc).join(', ') + ' / ' : '') + stripSubs(c.desc).replace(/\s+/g, ' ').slice(0, 300) });
    if (c.still && e > s) { v1.push({ name: c.cname || c.id + ' 이미지', rel: c.still, start: s, end: e, inF: 0, outF: e - s, speed: 100, fm: c.fm }); continue; } // 프리비즈 줄에 넣은 이미지
    if (!hasSrc(i) || !srcUrl(i) || e <= s) continue;
    const rel = srcRel(i), inF = F24(c.srcIn), outF = F24(c.srcOut), srcF = Math.max(1, outF - inF), tl = e - s;
    if (fit(i) === 'speed' || tl === srcF) v1.push({ fm: c.fm, name: c.cname || c.id, rel, start: s, end: e, inF, outF, speed: srcF / tl * 100 });
    else if (tl < srcF) v1.push({ fm: c.fm, name: c.cname || c.id, rel, start: s, end: e, inF, outF: inF + tl, speed: 100 });
    else { v1.push({ fm: c.fm, name: c.cname || c.id, rel, start: s, end: s + srcF, inF, outF, speed: 100 }); v1.push({ fm: c.fm, name: (c.cname || c.id) + ' 정지', rel, start: s + srcF, end: e, inF: outF - 1, outF, speed: 100 / (tl - srcF) }); }
  }
  for (const u of P.units) {
    const take = u.pick && (u.takes || []).find(t => t.file === u.pick); if (!take) continue;
    for (const p of gVis(u)) { const a = Math.max(p.a, T0), b = Math.min(p.b, T1); if (b <= a) continue; // 생성 영상 안에서 지운 조각은 빼고
    const s = F24(a - T0), uLen = F24(b - T0) - s, sd = strips[take.file];
    const im = isImgF(take.file), skip = im ? 0 : F24(a - takeRange(u)[0] + (u.tin || 0)), tf = !im && sd && sd.duration ? Math.floor(sd.duration * 24) - skip : uLen;
    const n = Math.min(uLen, tf); if (n <= 0) continue;
    v2.push({ fm: u.fm, name: take.cname || u.id + ' · ' + take.name, rel: take.file, as: unitAs(u, take), start: s, end: s + n, inF: skip, outF: skip + n, speed: 100, gen: true }); }
  }
  // V3 연출 레퍼런스 (프리미어에서는 꺼진 줄로 · 참고용) · A1~A3 오디오 파일
  for (const x of P.audio || []) {
    const a = Math.max(x.t0, T0), b = Math.min(x.t1, T1); if (b <= a) continue;
    const s = F24(a - T0), n = F24(b - T0) - s; if (n <= 0) continue;
    const rt = x.rate || 1, skip = isImgF(x.file) ? 0 : F24((x.in || 0) + (a - x.t0) * rt), c = { fm: x.fm, name: x.cname || x.name, rel: x.file, start: s, end: s + n, inF: skip, outF: skip + Math.max(1, Math.round(n * rt)), speed: rt * 100 }; // 속도를 맞춘 프리비즈 컷의 소리는 같은 속도로
    if (x.tr === 0) v3.push(c); else if (!(P.amute && P.amute['a' + x.tr])) aud[x.tr - 1].push(c);
  }
  const scName = scope === 'all' ? '전체' : sc + ' ' + (P.scenes.find(x => x.id === sc)?.title || '');
  const stamp = new Date(); const ds = `${stamp.getFullYear()}${String(stamp.getMonth() + 1).padStart(2, '0')}${String(stamp.getDate()).padStart(2, '0')}-${String(stamp.getHours()).padStart(2, '0')}${String(stamp.getMinutes()).padStart(2, '0')}`;
  return { seqName: `${P.title || '제작보드'} — ${scName}`, fileBase: `${scope === 'all' ? '전체' : sc}_${ds}`, W: arPx()[0], H: arPx()[1], v1, v2, v3, aud, a1Gen: !(P.amute && P.amute.a1), markers, durationF: F24(T1 - T0) };
}
$('bPremiere').onclick = () => { const sc = C()[cur].scene; $('premSceneName').textContent = '(' + sc + ' ' + (P.scenes.find(x => x.id === sc)?.title || '') + ')'; $('premStatus').textContent = ''; try { $('premBase').value = localStorage.getItem('jb-premBase:' + (P.title || '')) || ''; } catch {} $('premModal').hidden = false; };
$('premCancel').onclick = () => { $('premModal').hidden = true; };
$('premGo').onclick = async () => {
  const scope = document.querySelector('input[name="premScope"]:checked').value;
  $('premGo').disabled = true; $('premStatus').textContent = '만드는 중…';
  const offP = api.on ? api.on('premiere:progress', d => { $('premStatus').textContent = d.msg; }) : null;
  // make sure take durations are known before building
  const files = [...new Set(P.units.map(u => u.pick).filter(Boolean))];
  await Promise.all(files.map(f => strips[f] ? null : api.takeStrip(f).then(r => { strips[f] = r || { duration: null, step: 1, frames: [] }; }).catch(() => {})));
  const job = premiereJob(scope);
  job.base = $('premBase').value.trim(); try { localStorage.setItem('jb-premBase:' + (P.title || ''), job.base); } catch {}
  if (!$('premV1').checked) job.v1 = []; if (!$('premV2').checked) job.v2 = []; if ($('premV3') && !$('premV3').checked) job.v3 = []; if ($('premAu') && !$('premAu').checked) job.aud = Array.from({ length: AMAX }, () => []); if (!$('premMk').checked) job.markers = [];
  try {
    const r = await api.exportPremiere(job);
    await afterExport('편집_프리미어', $('premStatus'), 'XML + 영상 ZIP으로 받기 (풀면 ‘편집_프리미어’ 폴더 안에 XML)', `프리미어에서 여는 파일 <b class="mono">${esc(r.rel.split('/').pop())}</b>을 만들었습니다 <button class="btn sm primary" type="button" id="premXml">XML 파일 받기</button> (클립 ${r.clips}개, V2 테이크 ${job.v2.length}개${r.filled ? `, 늘린 클립 ${r.filled}개는 시퀀스 크기로 늘린 사본` : ''})${r.missing.length ? ` <span class="warn">없는 파일 ${r.missing.length}개는 빠졌습니다.</span>` : ''}${r.fillFail && r.fillFail.length ? ` <span class="warn">${r.fillFail.join(', ')}은(는) 늘린 사본을 만들지 못해 잘라 채우기로 들어갑니다.</span>` : ''}.`);
    if ($('premXml')) $('premXml').onclick = () => api.mbSaveDoc ? api.mbSaveDoc(r.path) : api.open(r.rel);
  } catch (e) { $('premStatus').textContent = '실패: ' + e.message; }
  if (typeof offP === 'function') offP();
  $('premGo').disabled = false;
};

/* ---------- boot ---------- */
// 타임라인 위 도구 칸: 선택한 생성 단위가 있으면 그 단위의 도구, 없으면 새로 만들 단위의 도구
function syncToolSel() {
  const sel = $('newTool'); if (!sel) return;
  const u = P.units.find(x => x.id === selUnit);
  if (u && P.presets[u.tool]) P.lastTool = u.tool;
  const en = Object.entries(P.presets).filter(([k, p]) => !p.off || k === curTool()), opt = ([k, p]) => `<option value="${k}"${k === curTool() ? ' selected' : ''}>${esc(p.name)} (${lenTxt(p)})</option>`;
  sel.innerHTML = [['video', '영상 모델']].map(([kind, lab]) => { const xs = en.filter(([, p]) => kindOf(p) === kind); return xs.length ? `<optgroup label="${lab}">${xs.map(opt).join('')}</optgroup>` : ''; }).join('');
  $('newToolLbl').textContent = u ? `${u.id} 모델` : '새 생성 단위 모델';
}
$('newTool').onchange = e => {
  P.lastTool = e.target.value;
  const u = P.units.find(x => x.id === selUnit);
  if (u) {
    histBefore(`${u.id} 모델 바꾸기`); u.tool = e.target.value; const ch = fitUnit(u, 'a'); touch(); layout(); renderTimeline(); if (tab === 'unit') renderUnitPane();
    const { mn, mx, pr } = limOf(u.tool), [a, b] = unitRange(u);
    toast(`${u.id}를 ${pr.name}(으)로 바꿨습니다` + (ch ? ` — 제한 ${mn}~${mx}초에 맞춰 ${fs2(b - a)}초로 조정` : ''), 3500);
  } else touch();
  syncToolSel();
};
/* ---------- 패널 크기 조절 (왼쪽 영상 | 오른쪽 설정, 위 | 아래 타임라인) ---------- */
const LW0 = 48;
// 타임라인 기본 높이: 화면 세로의 약 46% (최소 300px, 위 모니터 자리 최소 380px 남김)
const tlh0 = () => Math.round(Math.max(300, Math.min(innerHeight * 0.40, innerHeight - 380)));
function applyLayout() {
  const app = document.querySelector('.app'), th = P.tlh || tlh0();
  app.style.setProperty('--lw', Math.min(60, P.lw || LW0) + '%');
  app.style.setProperty('--tlh', th + 'px');
  app.style.setProperty('--vuw', (P.vuw || 58) + 'px');
  app.style.setProperty('--bw', (P.bw || Math.round(Math.max(220, Math.min(460, innerWidth * 0.205)))) + 'px');
}
addEventListener('resize', () => { if (P && !P.tlh) applyLayout(); });
function splitter(el, axis) {
  let drag = null;
  el.addEventListener('pointerdown', e => {
    if (e.button > 0) return; e.preventDefault(); el.setPointerCapture(e.pointerId);
    drag = { box: document.querySelector(axis === 'x' || axis === 'b' ? '.main' : axis === 'u' ? '#bottomRow' : '.app').getBoundingClientRect() };
    document.body.classList.add(axis === 'y' ? 'row-resize' : 'col-resize'); el.classList.add('on');
  });
  el.addEventListener('pointermove', e => {
    if (!drag) return; const b = drag.box;
    if (axis === 'u') { P.vuw = Math.round(Math.max(44, Math.min(240, b.right - e.clientX - 3))); }
    else if (axis === 'b') { P.bw = Math.round(Math.max(180, Math.min(b.width * .4, e.clientX - b.left))); }
    else if (axis === 'x') { const minL = 320, minR = 360, l0 = $('mb').getBoundingClientRect().right + 6; const x = Math.max(minL, Math.min(b.right - l0 - minR, e.clientX - l0)); P.lw = +(x / b.width * 100).toFixed(2); }
    else { const head = document.querySelector('header.top').getBoundingClientRect().height; const foot = (document.querySelector('footer.status') || { getBoundingClientRect: () => ({ height: 0 }) }).getBoundingClientRect().height; const h = Math.max(150, Math.min(b.height - head - foot - 220, b.bottom - foot - e.clientY - 3)); P.tlh = Math.round(h); }
    applyLayout();
  });
  const end = () => { if (!drag) return; drag = null; document.body.classList.remove('col-resize', 'row-resize'); el.classList.remove('on'); touch(); if (tab === 'set') renderSetPane(); };
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
  el.addEventListener('dblclick', () => { if (axis === 'x') P.lw = LW0; else if (axis === 'b') P.bw = null; else if (axis === 'u') P.vuw = null; else P.tlh = null; applyLayout(); touch(); if (tab === 'set') renderSetPane(); toast('기본 크기로 되돌렸습니다'); });
}
splitter($('splitV'), 'x'); splitter($('splitH'), 'y'); splitter($('splitB'), 'b'); splitter($('splitU'), 'u');
function boot2() {
  document.title = `${projName()} — 제작보드 v${INFO.version || ''}`;
  if (!P.presets) P.presets = {};
  if (!P.presets.seedance25 && P.presets.seedance2) { // 영상 모델 B 추가 (A 바로 뒤에)
    const ent = Object.entries(P.presets), at = ent.findIndex(([k]) => k === 'seedance2') + 1;
    ent.splice(at, 0, ['seedance25', clone(SEED25)]); P.presets = Object.fromEntries(ent); touch();
  }
  if (!P.modelsV3) { // 모델 목록을 실제 모델 이름(영상 5 · 이미지 5)으로 — 직접 만든 모델은 그대로
    const IMG_MAP = {"img_a":"gpt_image2","img_b":"nano_banana2","img_c":"flux2","gpt_image":"gpt_image2","nano_banana":"nano_banana2","seedream":"seedream5","midjourney":null}, used = k => P.units.some(u => u.tool === k);
    const auto = p => !p || /^(영상|이미지) 모델 [A-D]$|^(시댄스|미니맥스|Seedance|MiniMax|Hailuo)/i.test(p.name || '');
    for (const [o, n] of Object.entries(IMG_MAP)) if (P.presets[o] && !P.presets[o].custom) { if (!n) { if (used(o)) continue; } else for (const u of P.units) if (u.tool === o) u.tool = n; delete P.presets[o]; }
    if (P.presets.minimax_h3 && auto(P.presets.minimax_h3)) { if (used('minimax_h3')) Object.assign(P.presets.minimax_h3, { kind: 'video', name: 'MiniMax H3', off: undefined }); else delete P.presets.minimax_h3; }
    const out = {};
    for (const [k, d] of Object.entries(MODEL_DEFAULTS)) { const pr = P.presets[k]; out[k] = auto(pr) ? clone(d) : { ...pr, kind: pr.kind || d.kind }; if (used(k)) delete out[k].off; }
    for (const [k, p] of Object.entries(P.presets)) if (!out[k]) out[k] = { ...p, kind: p.kind || 'video' };
    P.presets = out; if (!P.presets[P.lastTool]) P.lastTool = 'seedance25'; P.modelsV3 = 1; touch();
  }
  if (!P.modelsV4) { // 영상 모델 5개 교체 (Seedance 2.5 · Kling 4.0 · Veo 3.1 · Wan 3.0 · MiniMax H3) — 쓰고 있던 예전 모델은 남김
    const used = k => P.units.some(u => u.tool === k);
    for (const k of ['seedance2', 'hailuo02']) { const p = P.presets[k]; if (p && !p.custom && !used(k)) delete P.presets[k]; }
    const out = {};
    for (const [k, d] of Object.entries(MODEL_DEFAULTS)) if (d.kind === 'video') { const pr = P.presets[k]; out[k] = pr && pr.custom ? pr : clone(d); if (used(k)) delete out[k].off; }
    for (const [k, p] of Object.entries(P.presets)) if (!out[k]) out[k] = p;
    P.presets = out; if (!P.presets[P.lastTool]) P.lastTool = 'seedance25'; P.modelsV4 = 1; touch();
  }
  // 이미지 모델은 이 보드에서 쓰지 않음 — 쓰고 있지 않은 이미지 모델은 목록에서 뺌
  for (const [k, p] of Object.entries(P.presets)) if (isImg(p) && !P.units.some(u => u.tool === k)) { delete P.presets[k]; if (P.lastTool === k) P.lastTool = 'seedance25'; }
  // 직접 추가해 둔 모델(이 브라우저)을 이 프로젝트에도
  if (api.myModels) api.myModels().then(m => { let ch = 0; for (const [k, p] of Object.entries(m || {})) if (!P.presets[k] && !isImg(p)) { P.presets[k] = { ...clone(p), custom: true }; ch = 1; } if (ch) { touch(); syncToolSel(); if (tab === 'set') renderSetPane(); } }).catch(() => {});
  applyLayout();
  $('projTitle').textContent = projName(); $('projTitle').title = '눌러서 프로젝트 이름 바꾸기'; $('projTitle').onclick = () => { setTab('set'); const n = $('sProjName'); if (n) { n.scrollIntoView({ block: 'center' }); n.focus(); n.select(); } };
  pvLoad(INFO.previsUrl || ''); applyAR();
  for (const c of C()) { c.refs = c.refs || []; c.marks = c.marks || {}; c.cast = c.cast || []; }
  P.units = P.units || []; let newKey = false; for (const u of P.units) if (!u.key) { u.key = ukey(); newKey = true; } if (newKey) touch();
  renderScenes(); layout();
  if (normUnitAnchors()) touch();
  if (!Array.isArray(P.dlg)) { P.dlg = buildDlg(); touch(); } else if (dlgAbs(P.dlg)) touch();
  const V = P.view || {};
  pps = V.pps > 0 ? Math.max(2, Math.min(PPSMAX, V.pps)) : Math.max(4, Math.min(40, ($('tl').clientWidth - 110) / 60));
  const c0 = Math.max(0, Math.min(C().length - 1, V.cur | 0)), t0 = Math.max(ES[c0], Math.min(ES[c0] + len(c0) - FR * .5, +V.et || 0));
  cur = c0; et = t0;
  if (V.tab && TABS.includes(V.tab)) { tab = V.tab; document.querySelectorAll('.tab').forEach(b => b.classList.toggle('on', b.dataset.tab === tabBtnOf(tab))); for (const k of TABS) $('pane-' + k).hidden = k !== tab; }
  renderTimeline(); setCut(c0, { force: true, scroll: false }); renderPane(); seekE(t0, true);
  requestAnimationFrame(() => { if (V.sl != null) $('tl').scrollLeft = V.sl; if (V.st != null) $('tl').scrollTop = V.st; });
  lenUndo = []; lenRedo = []; histSync();
  // 페이지를 다시 여는 작업(컷 나누기 등) 전 상태를 이어 받아 되돌리기에 넣음
  updHistBtns();
  requestThumbs();
}
/* ---------- 파일 패널: 이 프로젝트 + 연결한 PC 폴더 (타임라인 왼쪽) ---------- */
const MBS = (() => { let o = {}; try { o = JSON.parse(localStorage.getItem('jb-mb') || '{}') || {}; } catch {} return { tab: o.tab === 'browser' ? 'browser' : 'project', cur: o.cur || {}, exp: new Set(o.exp || []), size: o.size || 110, treeW: o.treeW || 130 }; })();
const MB = { roots: null, kids: {}, hasSub: {}, list: null, sel: new Set(), last: null, hist: {}, fut: {}, thumbs: {}, q: '' };
MB.hist.browser = MB.hist.project = []; MB.fut.browser = MB.fut.project = []; // 한 패널이라 뒤로·앞으로 기록도 하나
const mbSave = () => { try { localStorage.setItem('jb-mb', JSON.stringify({ tab: MBS.tab, cur: MBS.cur, exp: [...MBS.exp].slice(-300), size: MBS.size, treeW: MBS.treeW })); } catch {} };
const FOLD = '<svg class="fold" viewBox="0 0 16 13" aria-hidden="true"><path fill="currentColor" d="M0 1.5A1.5 1.5 0 0 1 1.5 0h4l1.6 1.6h7.4A1.5 1.5 0 0 1 16 3.1v8.4a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 0 11.5z"/></svg>';
const mbSep = () => (MB.roots && MB.roots.sep) || '\\';
const mbNorm = p => { const s = mbSep(); let x = String(p || ''); if (x.length > 3 && (x.endsWith('\\') || x.endsWith('/'))) x = x.slice(0, -1); return s === '\\' ? x.replace(/\//g, '\\') : x; };
const mbParent = p => { p = mbNorm(p); const i = Math.max(p.lastIndexOf('\\'), p.lastIndexOf('/')); if (i < 0) return null; let q = p.slice(0, i); if (/^[A-Za-z]:$/.test(q)) q += '\\'; if (q === '') q = '/'; return q === p ? null : q; };
const mbKey = p => mbSep() === '\\' ? mbNorm(p).toLowerCase() : mbNorm(p);
const mbBase = p => { const n = mbNorm(p); if (/^[A-Za-z]:\\?$/.test(n)) return n.slice(0, 2); return n.split(/[\\/]/).pop() || n; };
const mbPcOk = () => !!window.showDirectoryPicker;
const mbSmp = p => !!(MB.roots && MB.roots.sample && mbUnder(p, MB.roots.sample.path));
const mbRootList = () => { if (!MB.roots) return []; return [...(MB.roots.sample ? [{ ...MB.roots.sample, smp: true }] : []), { name: '이 프로젝트', path: MB.roots.project, proj: true }, ...(mbPcOk() ? MB.roots.quick.map(q => ({ ...q, name: q.path === '/pc/+' ? '＋ PC 폴더 연결' : q.name })) : [])]; };
const mbUnder = (p, root) => { const a = mbKey(p), b = mbKey(root); return a === b || a.startsWith(b.endsWith('\\') || b.endsWith('/') ? b : b + mbSep()); };
function mbDefaultCur() { if (MBS.tab === 'project') return MB.roots.project; return (MB.roots.quick.find(q => q.name === '바탕 화면') || MB.roots.quick[0] || MB.roots.drives[0] || MB.roots.home).path; }
function mbCur() { if (MBS.tab !== 'project' && !window.showDirectoryPicker && !mbSmp(MBS.cur[MBS.tab] || '')) MBS.tab = 'project'; const c = MBS.cur[MBS.tab]; if (MBS.tab === 'project' && (!c || !mbUnder(c, MB.roots.project))) return MB.roots.project; return c || mbDefaultCur(); }
async function mbKids(p) { const k = mbKey(p); if (MB.kids[k]) return MB.kids[k]; const r = await api.mbList(p); MB.kids[k] = r.dirs || []; if (r.dirs && r.dirs.length) api.mbHasSub(r.dirs.map(d => d.path)).then(h => { for (const [pp, v] of Object.entries(h)) MB.hasSub[mbKey(pp)] = v; mbRenderTree(); }).catch(() => {}); else MB.hasSub[k] = false; return MB.kids[k]; }
function mbExpandTo(p) { const roots = mbRootList(); const root = roots.filter(r => mbUnder(p, r.path)).sort((a, b) => b.path.length - a.path.length)[0]; if (!root) return; let q = mbParent(p); while (q && mbUnder(q, root.path)) { MBS.exp.add(mbKey(q)); if (mbKey(q) === mbKey(root.path)) break; q = mbParent(q); } MBS.exp.add(mbKey(root.path)); }
async function mbGo(p, { push = true } = {}) {
  p = mbNorm(p); const prev = mbCur(); MBS.tab = MB.roots && mbUnder(p, MB.roots.project) ? 'project' : 'browser';
  if (push && prev && mbKey(prev) !== mbKey(p)) { MB.hist[MBS.tab].push(prev); MB.fut[MBS.tab] = []; }
  MBS.cur[MBS.tab] = p; MB.sel.clear(); MB.last = null; MB.q = ''; $('mbQ').value = ''; mbExpandTo(p); mbSave();
  MB.list = null; mbRenderGrid(); mbRenderTree(); mbBar();
  if (MBS.tab === 'project' && mbKey(p) !== mbKey(MB.roots.project)) { // 기억해 둔 폴더가 이 프로젝트에 없으면(다른 프로젝트에서 열었던 폴더 등) 맨 위로
    const par = p.replace(/[\\/][^\\/]+$/, ''), pr = await api.mbList(par).catch(() => null);
    if (mbKey(mbCur()) !== mbKey(p)) return;
    if (!pr || !(pr.dirs || []).some(d => mbKey(d.path) === mbKey(p))) return mbGo(MB.roots.project, { push: false });
  }
  const r = await api.mbList(p); if (mbKey(mbCur()) !== mbKey(p)) return;
  MB.list = r; MB.kids[mbKey(p)] = r.dirs || []; mbRenderGrid(); mbRenderTree();
}
// 지금 보는 위치를 읽히는 말로: ‘이 프로젝트 › 레퍼런스 › 캐릭터’, ‘PC 폴더 › 연결한 폴더 이름 › 하위 폴더’ (웹의 가상 경로는 감춤)
function mbLabel(p) {
  const j = a => a.filter(Boolean).join(' › '), proj = MB.roots && MB.roots.project;
  if (proj && mbUnder(p, proj)) return j(['이 프로젝트', ...mbNorm(p).slice(mbNorm(proj).length).split(/[\/]/)]);
  if (mbSmp(p)) return j(['샘플 프로젝트', ...mbNorm(p).slice(mbNorm(MB.roots.sample.path).length).split('/')]);
  if (p === '/pc/+') return 'PC 폴더 연결하기';
  if (p === '/pc') return '연결한 PC 폴더';
  const m = /^\/pc\/([^/]+)(\/.*)?$/.exec(p);
  if (m) { const r = ((MB.roots && MB.roots.quick) || []).find(x => x.path === '/pc/' + m[1]); return j(['PC 폴더', r ? r.name : '연결한 폴더', ...(m[2] || '').split('/')]); }
  return p;
}
function mbBar() {
  const p = mbCur(), lb = mbLabel(p); $('mbPath').textContent = '‎' + lb; $('mbPath').title = lb;
  $('mbBack').disabled = !MB.hist[MBS.tab].length; $('mbFwd').disabled = !MB.fut[MBS.tab].length;
  const par = mbParent(p); $('mbUp').disabled = !par || !mbRootList().some(r => mbUnder(par, r.path));
  const proj = MBS.tab === 'project'; $('mbNewDir').hidden = !proj;
  $('mbImport').title = proj ? '내 PC에서 파일 골라 가져오기 — 지금 폴더로' : '고른 파일을 프로젝트로 가져오기 (프로젝트의 ‘미디어’ 폴더로)';
}
let mbTreeBusy = false;
function mbRenderTree() {
  const out = [], need = [], curK = mbKey(mbCur());
  const node = (n, d) => { const k = mbKey(n.path), open = MBS.exp.has(k), kids = MB.kids[k], none = n.path === '/pc/+' || (kids && !kids.length) || MB.hasSub[k] === false;
    out.push(`<div class="tn${k === curK ? ' on' : ''}" role="treeitem" data-p="${esc(n.path)}" style="--d:${d}" title="${esc(n.path)}"><span class="tw${open && !none ? ' open' : ''}${none ? ' none' : ''}" data-tw="1">▶</span>${FOLD}<span class="nm">${esc(n.name)}</span></div>`);
    if (open && !none) { if (kids) for (const c of kids) node(c, d + 1); else need.push(n.path); } };
  const roots = mbRootList();
  for (const r of roots.filter(x => x.smp)) node(r, 0); // 맨 위: 연습용 샘플 파일 (읽기 전용 · 끌어 쓰면 프로젝트로 복사)
  for (const r of roots.filter(x => x.proj)) node(r, 0);
  const pcs = roots.filter(x => !x.proj && !x.smp); if (pcs.length) { out.push('<div class="mb-sec" title="여기 파일을 타임라인이나 위 프로젝트 폴더로 끌어다 놓으면 프로젝트로 복사됩니다">내 PC 폴더</div>'); for (const r of pcs) node(r, 0); }
  const tr = $('mbTree'), st = tr.scrollTop, sl = tr.scrollLeft; tr.innerHTML = out.join(''); tr.scrollTop = st; tr.scrollLeft = sl;
  if (need.length && !mbTreeBusy) { mbTreeBusy = true; Promise.all(need.map(p => mbKids(p).catch(() => []))).then(() => { mbTreeBusy = false; mbRenderTree(); }); }
}
const mbFmtDur = s => s == null ? '' : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const mbItems = () => { if (!MB.list) return null; const q = MB.q.trim().toLowerCase(); const f = x => !q || x.name.toLowerCase().includes(q); return [...MB.list.dirs.filter(f).map(d => ({ ...d, dir: true })), ...MB.list.files.filter(f)]; };
let mbIO = null; const mbQueue = []; let mbRun = 0;
function mbPump() { while (mbRun < 2 && mbQueue.length) { const el = mbQueue.shift(); if (!el.isConnected) continue; const p = el.dataset.path; mbRun++; api.mbThumb(p).then(r => { MB.thumbs[mbKey(p)] = r || {}; mbFillThumb(el); }).catch(() => {}).finally(() => { mbRun--; mbPump(); }); } }
function mbFillThumb(el) { const r = MB.thumbs[mbKey(el.dataset.path)]; if (!r) return; const th = el.querySelector('.th'); if (r.url && !th.querySelector('img')) th.insertAdjacentHTML('afterbegin', `<img src="${r.url}" alt="" draggable="false">`); const k = th.querySelector('.kind'); if (k && r.url) k.remove(); if (r.dur != null && !th.querySelector('.dur')) th.insertAdjacentHTML('beforeend', `<span class="dur">${mbFmtDur(r.dur)}</span>`); }
function mbRenderGrid() {
  const g = $('mbGrid'); g.style.setProperty('--ts', MBS.size + 'px'); const items = mbItems();
  if (!items) { g.innerHTML = '<div class="mb-empty">불러오는 중…</div>'; $('mbInfo').textContent = ''; return; }
  if (MB.list.error) { g.innerHTML = `<div class="mb-empty">${esc(MB.list.error)}</div>`; $('mbInfo').textContent = ''; return; }
  g.innerHTML = items.length ? items.map(x => x.dir
    ? `<button type="button" class="mbi dir" data-path="${esc(x.path)}" data-dir="1" title="${esc(x.name)} — 두 번 눌러 열기"><span class="th">${FOLD}</span><span class="nm">${esc(x.name)}</span></button>`
    : `<button type="button" class="mbi${MB.sel.has(mbKey(x.path)) ? ' on' : ''}" draggable="${x.kind === 'doc' ? 'false' : 'true'}" data-path="${esc(x.path)}" data-kind="${x.kind}" data-url="${esc(x.url)}" title="${esc(x.name)}&#10;${(x.size / 1048576).toFixed(1)} MB&#10;두 번 누르면 미리 보기${x.kind === 'video' ? ' · 타임라인 ‘생성 영상’·‘프리비즈’ 줄로 끌어다 놓기' : ''}"><span class="th">${x.kind === 'doc' ? `<span class="kind">${esc((x.name.split('.').pop() || '').toUpperCase())} 문서</span>` : x.kind === 'image' ? `<img src="${esc(x.url)}" alt="" loading="lazy" draggable="false">` : `<span class="kind">${x.kind === 'audio' ? '♪ 오디오' : '영상'}</span>`}</span><span class="nm">${esc(x.name)}</span></button>`).join('')
    : `<div class="mb-empty">${MB.q ? '찾는 이름이 없습니다' : MBS.tab === 'project' ? '비어 있습니다 — 탐색기나 아래 PC 폴더에서 끌어다 놓거나 ＋로 가져오세요' : '영상·이미지·오디오 파일이 없습니다'}</div>`;
  const nf = MB.list.files.length, nd = MB.list.dirs.length; $('mbInfo').textContent = `폴더 ${nd} · 파일 ${nf}${MB.sel.size ? ` · ${MB.sel.size}개 고름` : ''}`;
  if (mbIO) mbIO.disconnect(); mbIO = new IntersectionObserver(es => { for (const e of es) if (e.isIntersecting) { mbIO.unobserve(e.target); if (MB.thumbs[mbKey(e.target.dataset.path)]) mbFillThumb(e.target); else { mbQueue.push(e.target); mbPump(); } } }, { root: g, rootMargin: '120px' });
  g.querySelectorAll('.mbi[data-kind="video"]').forEach(el => mbIO.observe(el));
}
function mbMarkSel() { $('mbGrid').querySelectorAll('.mbi:not(.dir)').forEach(el => el.classList.toggle('on', MB.sel.has(mbKey(el.dataset.path)))); if (MB.list) { const nf = MB.list.files.length, nd = MB.list.dirs.length; $('mbInfo').textContent = `폴더 ${nd} · 파일 ${nf}${MB.sel.size ? ` · ${MB.sel.size}개 고름` : ''}`; } }
const mbSelPaths = () => (MB.list ? MB.list.files : []).filter(f => f.kind !== 'doc' && MB.sel.has(mbKey(f.path))).map(f => f.path);
function mbPreview(el) { const k = el.dataset.kind, u = el.dataset.url; $('lbT').textContent = el.dataset.path; $('lbB').innerHTML = k === 'image' ? `<img src="${u}" alt="">` : k === 'video' ? `<video src="${u}" controls autoplay></video>` : `<audio src="${u}" controls autoplay></audio>`; $('lb').hidden = false; }
// 프로젝트 탭 파일 고치기 — 지우기 · 이름 바꾸기 · 폴더로 옮기기 · 가져오기 (모두 Ctrl+Z로 되돌리기)
function mbAfterFs() { MB.kids = {}; MB.hasSub = {}; MB.thumbs = {}; MB.sel.clear(); if (MB.roots) mbGo(mbCur(), { push: false }); }
let fsQ = Promise.resolve();
const fsRun = fn => (fsQ = fsQ.then(fn).catch(err => toast('파일을 고치지 못했습니다: ' + err.message, 5000)).then(() => { mbAfterFs(); refreshAfterFx(); }));
// 가져오기·새 폴더: 되돌리면 지우고(내용은 기억), 다시 실행하면 되살림
function fsFx(rels) { let tok = null; return { undo: () => fsRun(async () => { tok = await api.fsRemove(rels.map(r => INFO.dir + '/' + r)); }), redo: () => fsRun(async () => { if (tok) await api.fsRestore(tok); }) }; }
const fsHist = (label, pre, rels) => histBefore(label, pre, fsFx(rels));
const jsonPre = s => JSON.stringify(s).slice(0, -1); // "경로  (닫는 따옴표 뺌)
const usesOf = rel => { const j = snapState(), F = jsonPre(rel); return j.split(F + '"').length - 1 + j.split(F + '/').length - 1; };
function relRewrite(pairs) { let j = snapState(); for (const { from, to } of pairs) { const F = jsonPre(from), T = jsonPre(to); j = j.split(F + '"').join(T + '"').split(F + '/').join(T + '/'); } return j; }
const isPrevis = r => P.previs && (P.previs === r || P.previs.startsWith(r + '/'));
const prevGuard = rels => { if (rels.some(isPrevis)) { toast('3D 프리비즈로 쓰는 파일(또는 그 폴더)은 여기서 옮기거나 지울 수 없습니다 — 설정 탭에서 다른 3D 프리비즈로 바꾼 뒤 해 주세요', 5000); return true; } return false; };
async function mbMovePairs(pairs, label) {
  pairs = pairs.filter(x => x.from && x.to && x.from !== x.to); if (!pairs.length) return;
  if (prevGuard(pairs.map(x => x.from))) return;
  histFlush(); const pre = snapState();
  try { await api.fsMove(pairs); } catch (err) { return toast(err.message, 4000); }
  const nj = relRewrite(pairs); if (nj !== pre) applyState(nj);
  const back = pairs.map(x => ({ from: x.to, to: x.from }));
  histBefore(label, pre, { undo: () => fsRun(() => api.fsMove(back)), redo: () => fsRun(() => api.fsMove(pairs)) });
  mbAfterFs(); refreshAfterFx(); toast(`${label} — 끝 (Ctrl+Z로 되돌리기)`, 2500);
}
function mbMoveTarget(e) {
  if (!MB.roots) return null;
  const el = e.target.closest('.mbi.dir, .tn'); if (!el) return null;
  const dir = el.dataset.path || el.dataset.p; if (!dir || !mbUnder(dir, MB.roots.project)) return null;
  return { el, dir };
}
function mbMoveTo(paths, dir) {
  const d = api.fsRel(dir); if (d == null) return;
  const outside = paths.filter(p => api.fsRel(p) == null); if (outside.length) mbImport(outside, dir);
  paths = paths.filter(p => api.fsRel(p) != null);
  const pairs = paths.map(p => api.fsRel(p)).filter(r => r && r.split('/').slice(0, -1).join('/') !== d).map(r => ({ from: r, to: (d ? d + '/' : '') + r.split('/').pop() }));
  if (!pairs.length) return;
  mbMovePairs(pairs, `${pairs.length > 1 ? pairs.length + '개' : '‘' + pairs[0].to.split('/').pop() + '’'} ‘${d || '프로젝트'}’로 옮기기`);
}
async function mbRename(p, isDir) {
  const r = api.fsRel(p); if (!r) return; const old = r.split('/').pop(), ext = isDir ? '' : (old.match(/\.[^.]+$/) || [''])[0];
  let n = await uiPrompt('새 이름', old, { ok: '바꾸기' }); if (n == null) return; n = n.replace(/[\\/:*?"<>|]/g, '_').trim(); if (!n || n === old) return;
  if (ext && !/\.[^.]+$/.test(n)) n += ext;
  mbMovePairs([{ from: r, to: r.split('/').slice(0, -1).concat(n).join('/') }], `이름 바꾸기 → ${n}`);
}
async function mbRemove(ps, isDir, quick) {
  const rels = ps.map(p => api.fsRel(p)).filter(Boolean); if (!rels.length || prevGuard(rels)) return;
  const used = rels.reduce((s, r) => s + usesOf(r), 0);
  if (!(quick && !used && !isDir) && !(await uiConfirm(`${rels.length > 1 ? rels.length + '개 항목' : '‘' + rels[0].split('/').pop() + '’' + (isDir ? ' 폴더와 그 안 파일' : ' 파일')}을 프로젝트에서 지울까요?${used ? `\n\n타임라인·생성 단위에서 ${used}곳이 이 파일을 쓰고 있습니다. 지우면 그 자리는 ‘파일 없음’으로 보입니다.` : ''}\n\nCtrl+Z로 되돌릴 수 있습니다 (이 창을 닫기 전까지).`, { title: '지우기', ok: '지우기', danger: true }))) return;
  histFlush(); let tok = null;
  try { tok = await api.fsRemove(ps); } catch (err) { return toast(err.message, 4000); }
  histBefore(`${rels.length > 1 ? rels.length + '개' : '‘' + rels[0].split('/').pop() + '’'} 지우기`, null, { undo: () => fsRun(() => api.fsRestore(tok)), redo: () => fsRun(async () => { tok = await api.fsRemove(ps); }) });
  mbAfterFs(); refreshAfterFx(); toast('지웠습니다 (Ctrl+Z로 되돌리기)', 2500);
}
const mbEditItems = (ps, isDir) => MBS.tab !== 'project' ? [] : [{ sep: 1 }, ...(ps.length === 1 ? [{ label: '이름 바꾸기', fn: () => mbRename(ps[0], isDir) }] : []), { label: isDir ? '폴더 지우기' : `지우기${ps.length > 1 ? ` (${ps.length}개)` : ''}`, fn: () => mbRemove(ps, isDir) }, { label: '옮기기: 폴더 위로 끌어다 놓기', dis: true }];
async function mbImport(paths, to) {
  if (!paths.length) return toast('가져올 파일을 먼저 고르세요', 2000);
  const dest = to || (MBS.tab === 'project' ? mbCur() : null); toast(`${paths.length}개를 프로젝트로 복사하는 중…`, 20000);
  let r = []; try { r = await api.mbImport(paths, dest); } catch (err) { return toast('가져오지 못했습니다: ' + err.message, 5000); }
  const n = r.filter(x => !x.same).length, same = r.length - n; const where = r.find(x => x.rel) ? r.find(x => x.rel).rel.split('/').slice(0, -1).join('/') : '';
  toast(`${n}개를 프로젝트${where ? ' ‘' + where + '’' : ''} 폴더로 가져왔습니다${same ? ` (이미 프로젝트 안에 있는 ${same}개는 그대로)` : ''}`, 3500);
  const rels = r.filter(x => x.rel).map(x => x.rel); if (rels.length) fsHist(`파일 ${rels.length}개 가져오기`, null, rels);
  if (MBS.tab === 'project') { MB.kids = {}; mbGo(mbCur(), { push: false }); }
}
// 이벤트
$('mbBack').onclick = () => { const h = MB.hist[MBS.tab]; if (!h.length) return; MB.fut[MBS.tab].push(mbCur()); mbGo(h.pop(), { push: false }); };
$('mbFwd').onclick = () => { const f = MB.fut[MBS.tab]; if (!f.length) return; MB.hist[MBS.tab].push(mbCur()); mbGo(f.pop(), { push: false }); };
$('mbUp').onclick = () => { const p = mbParent(mbCur()); if (p) mbGo(p); };
$('mbRefresh').onclick = () => { MB.kids = {}; MB.hasSub = {}; MB.thumbs = {}; api.mbRoots().then(r => { MB.roots = r; mbGo(mbCur(), { push: false }); }); };
$('mbImport').onclick = async () => { if (MBS.tab === 'browser') return mbImport(mbSelPaths()); const ps = await api.mbPick(); if (ps.length) mbImport(ps); };
$('mbNewDir').onclick = () => { const box = $('mbGrid'); const old = box.querySelector('.mb-newdir'); if (old) return old.querySelector('input').focus();
  box.insertAdjacentHTML('afterbegin', '<div class="mb-newdir mb-empty" style="padding:4px"><input class="mb-q" style="width:100%" placeholder="새 폴더 이름 입력 후 Enter (Esc 취소)"></div>'); const inp = box.querySelector('.mb-newdir input'); inp.focus();
  inp.onkeydown = async e => { e.stopPropagation(); if (e.key === 'Escape') inp.parentNode.remove(); if (e.key === 'Enter' && inp.value.trim()) { try { const nr = api.fsRel(await api.mbMkdir(mbCur(), inp.value.trim())); if (nr) fsHist('새 폴더 만들기', null, [nr]); } catch (err) { toast('폴더를 만들지 못했습니다: ' + err.message, 4000); } delete MB.kids[mbKey(mbCur())]; mbGo(mbCur(), { push: false }); } }; };
$('mbQ').oninput = () => { MB.q = $('mbQ').value; mbRenderGrid(); };
$('mbQ').addEventListener('keydown', e => e.stopPropagation());
$('mbSize').value = MBS.size; $('mbSize').oninput = () => { MBS.size = +$('mbSize').value; $('mbGrid').style.setProperty('--ts', MBS.size + 'px'); mbSave(); };
$('mbTree').addEventListener('click', e => { const tn = e.target.closest('.tn'); if (!tn) return; const p = tn.dataset.p, k = mbKey(p);
  if (e.target.closest('[data-tw]')) { if (MBS.exp.has(k)) MBS.exp.delete(k); else MBS.exp.add(k); mbSave(); mbRenderTree(); return; }
  MBS.exp.add(k); mbGo(p); });
$('mbGrid').addEventListener('click', e => { const it = e.target.closest('.mbi'); if (!it) { if (!e.ctrlKey && !e.shiftKey) { MB.sel.clear(); mbMarkSel(); } return; } if (it.dataset.dir) return;
  const k = mbKey(it.dataset.path), files = (MB.list ? MB.list.files : []), ks = files.map(f => mbKey(f.path));
  if (e.shiftKey && MB.last) { const a = ks.indexOf(MB.last), b = ks.indexOf(k); if (a >= 0 && b >= 0) { if (!e.ctrlKey) MB.sel.clear(); for (let i = Math.min(a, b); i <= Math.max(a, b); i++) MB.sel.add(ks[i]); } }
  else if (e.ctrlKey || e.metaKey) { if (MB.sel.has(k)) MB.sel.delete(k); else MB.sel.add(k); MB.last = k; }
  else { MB.sel.clear(); MB.sel.add(k); MB.last = k; }
  mbMarkSel(); });
$('mbGrid').addEventListener('dblclick', e => { const it = e.target.closest('.mbi'); if (!it) return; if (it.dataset.dir) mbGo(it.dataset.path); else if (it.dataset.kind === 'doc') { if (api.mbSaveDoc) api.mbSaveDoc(it.dataset.path); } else mbPreview(it); });
$('mbGrid').addEventListener('dragstart', e => { const it = e.target.closest('.mbi:not(.dir)'); if (!it) return; const k = mbKey(it.dataset.path); if (!MB.sel.has(k)) { MB.sel.clear(); MB.sel.add(k); MB.last = k; mbMarkSel(); }
  const paths = mbSelPaths(); e.dataTransfer.setData('application/x-jb-paths', JSON.stringify(paths));
  DRAGI = { items: paths.map(p => ({ p, kind: isImgF(p) ? 'image' : AUDIO_RE.test(p) && !VIDEO_RE.test(p) ? 'audio' : VIDEO_RE.test(p) ? 'video' : 'other', dur: null })) };
  if (api.pathDur) DRAGI.items.slice(0, 12).forEach(x => { if (x.kind === 'video' || x.kind === 'audio') api.pathDur(x.p).then(v => { x.dur = v; }).catch(() => {}); }); e.dataTransfer.setData('text/plain', paths.join('\n')); e.dataTransfer.effectAllowed = 'copyMove';
  const img = it.querySelector('img'); if (img) e.dataTransfer.setDragImage(img, 20, 12); });
$('mbGrid').addEventListener('contextmenu', e => { const it = e.target.closest('.mbi'); e.preventDefault(); if (!it) return; const p = it.dataset.path;
  if (it.dataset.dir) return openMenu(e.clientX, e.clientY, mbBase(p), [{ label: '열기', fn: () => mbGo(p) }, { label: '내려받기', fn: () => api.mbReveal(p) }, ...mbEditItems([p], true)]);
  const k = mbKey(p); if (!MB.sel.has(k)) { MB.sel.clear(); MB.sel.add(k); MB.last = k; mbMarkSel(); } const ps = mbSelPaths();
  const pv = ps.length && ps.every(x => VIDEO_RE.test(x) || isImgF(x)), blkC = () => tlEl.querySelector(`.trk.thumbs .blk[data-i="${cur}"]`) || tlEl;
  openMenu(e.clientX, e.clientY, ps.length > 1 ? `${ps.length}개 고름` : mbBase(p), [{ label: '미리 보기', fn: () => mbPreview(it) },
    ...(pv ? [{ label: `3D 프리비즈 줄에 넣기 — ${C()[cur] ? C()[cur].id : '지금 컷'}부터`, fn: () => dropPrevisSeq({ target: blkC(), clientX: 0, clientY: 0 }, ps) }] : []),
    ...(MBS.tab === 'browser' ? [{ label: `프로젝트로 가져오기${ps.length > 1 ? ` (${ps.length}개)` : ''}`, fn: () => mbImport(ps) }] : []),
    { label: '내려받기', fn: () => api.mbReveal(p) }, { label: '경로 복사', fn: () => { navigator.clipboard.writeText(ps.join('\n')).then(() => toast('경로를 복사했습니다', 1500)).catch(() => {}); } }, ...mbEditItems(ps, false)]); });
$('mbTree').addEventListener('contextmenu', e => { const tn = e.target.closest('.tn'); e.preventDefault(); if (!tn) return; const p = tn.dataset.p; openMenu(e.clientX, e.clientY, mbBase(p), [{ label: '열기', fn: () => mbGo(p) }, { label: '내려받기', fn: () => api.mbReveal(p) }, ...(mbKey(p) !== mbKey(MB.roots.project) ? mbEditItems([p], true) : [])]); });
// 폴더 목록 | 미리보기 사이 넓이
{ const sp = $('mbISplit'); let d = null; const ap = () => $('mbBody').style.setProperty('--mbtw', MBS.treeW + 'px'); ap();
  sp.addEventListener('pointerdown', e => { e.preventDefault(); sp.setPointerCapture(e.pointerId); d = { x0: e.clientX, w0: MBS.treeW }; sp.classList.add('on'); document.body.classList.add('col-resize'); });
  sp.addEventListener('pointermove', e => { if (!d) return; const W = $('mbBody').clientWidth; MBS.treeW = Math.max(70, Math.min(W - 90, d.w0 + e.clientX - d.x0)); ap(); });
  const end = () => { if (!d) return; d = null; sp.classList.remove('on'); document.body.classList.remove('col-resize'); mbSave(); }; sp.addEventListener('pointerup', end); sp.addEventListener('pointercancel', end);
  sp.addEventListener('dblclick', () => { MBS.treeW = 130; ap(); mbSave(); }); }
// 바깥(탐색기)에서 이 패널로 파일을 끌어다 놓으면 프로젝트로 가져오기
function mbDrop(e) { const ps = [...(e.dataTransfer?.files || [])].map(f => api.pathOf ? api.pathOf(f) : f.path).filter(Boolean); if (ps.length) { if (MBS.tab !== 'project') { MBS.tab = 'project'; mbSave(); mbBar(); } mbImport(ps); } }
// 프로젝트를 다 연 뒤에 폴더 목록을 읽음 (먼저 읽으면 아직 열리지 않은 프로젝트라 빈 폴더로 보임)
const mbInit = () => api.mbRoots().then(r => { MB.roots = r; mbBar(); mbGo(mbCur(), { push: false }); }).catch(err => { $('mbGrid').innerHTML = `<div class="mb-empty">폴더 목록을 불러오지 못했습니다: ${esc(err.message)}</div>`; });
// 점검용 (개발자 도구에서 상태 확인)
window.__boardWeb = { snap: () => snapState(), get P() { return P; }, get INFO() { return INFO; }, renderSetPane: () => renderSetPane(), saveNow: k => saveNow(k), toast: (m, t, k) => toast(m, t, k), setTab: t => setTab(t) };
window.__board = { jn: { joinCuts, joinWhy, joinGen, joinAud, audNext, splitCutAt, splitGenAt, splitAudAt, gPieces }, aud: () => [...AUD.entries()].map(([k, el]) => [k, el.paused, +el.currentTime.toFixed(2)]), sel: () => ({ selReel, selTake, selUnit, selDlg }), C: () => C(), P: () => P, cur: () => cur, ES: () => ES, len: i => len(i), seekE: t => seekE(t), setCut: (i, o) => setCut(i, o), setTab: t => setTab(t), createUnit: (a, b) => createUnit(a, b), selUnit: () => selUnit, renderPlanVideo: (u, rel) => renderPlanVideo(u, rel), draftPrompt: id => draftPrompt(P.units.find(u => u.id === id)), buildExport: id => buildExport(P.units.find(u => u.id === id)), unitCuts: id => unitCuts(P.units.find(u => u.id === id)), MS: () => MS, markMS: () => markMS(), undo: () => undo(), redo: () => redo(), hist: () => [lenUndo.map(h => h.label), lenRedo.map(h => h.label)], tab: () => tab };
// 이미 넣어 둔 파일 형식 검사 — 열고 몇 초 뒤 뒤에서 조용히 (처음 한 번만 오래 걸리고, 그다음부터는 새 파일만 봄)
async function scanOldMedia() {
  if (!api.scanMedia) return;
  let bad; try { bad = await api.scanMedia(k => { if (k === 1) toast('이미 넣어 둔 파일의 형식을 확인하는 중… (뒤에서 진행)', 3500); }); } catch { return; }
  if (!bad || !bad.length) return;
  const used = JSON.stringify(P), seen = new Set((() => { try { return JSON.parse(sessionStorage.getItem('jb-fmt-seen') || '[]'); } catch { return []; } })());
  const show = bad.filter(b => !seen.has(PID_KEY() + b.rel)); if (!show.length) return;
  show.forEach(b => seen.add(PID_KEY() + b.rel)); try { sessionStorage.setItem('jb-fmt-seen', JSON.stringify([...seen])); } catch {}
  const line = b => `· ${b.rel}${used.includes(JSON.stringify(b.rel).slice(1, -1)) ? '  ← 지금 프로젝트에서 쓰는 중' : ''}\n   ${b.why}`;
  uiAlert(`이 프로젝트에 이미 들어 있는 파일 중 ${show.length}개가 지원하지 않는 형식입니다\n\n${show.map(line).join('\n')}\n\n이 파일들은 생성 패키지 · 프리미어 내보내기에서 빠지거나 화면에 보이지 않습니다.\n영상은 mp4(H.264), 이미지는 png·jpg·webp, 소리는 mp3·wav·m4a로 다시 저장해서 같은 자리에 넣어 주세요. (쓰는 중인 클립은 타임라인에서 지우고 새 파일을 끌어다 놓으면 됩니다)`);
}
const PID_KEY = () => (INFO && INFO.dirUrl || '') + '|';
// 열기가 오래 멈추면 빈 화면 대신 어디서 멈췄는지와 빠져나갈 길을 보여 줌
let loadDone = false;
const loadWatch = setTimeout(() => { if (loadDone || document.getElementById('wl') || document.getElementById('loadStuck')) return;
  const d = document.createElement('div'); d.id = 'loadStuck'; d.style.cssText = 'position:fixed;inset:0;z-index:9999;display:grid;place-items:center;background:rgba(20,24,30,.55)';
  d.innerHTML = `<div style="max-width:520px;padding:22px 24px;border-radius:14px;background:var(--panel,#2a2f37);color:var(--text,#e8ebf0);box-shadow:0 10px 40px rgba(0,0,0,.4);font-size:14px;line-height:1.6">
    <b style="font-size:16px">화면을 여는 데 시간이 오래 걸리고 있습니다</b>
    <p style="margin:8px 0 4px">멈춘 단계: ${esc((api.loadStage) || '시작 준비')}</p>
    <p style="margin:0 0 14px;opacity:.8">이 사이트를 연 다른 탭이 큰 작업(내보내기 등)을 하고 있으면 끝날 때까지 기다립니다. 다른 탭을 닫고 새로 고쳐 보세요. 그래도 안 되면 시작 화면에서 프로젝트를 다시 고를 수 있습니다.</p>
    <button type="button" class="btn" onclick="location.reload()">새로 고침</button> <button type="button" class="btn" onclick="location.href='/app/?start'">시작 화면으로</button></div>`;
  document.body.appendChild(d); }, 12000);
api.load().then(info => { loadDone = true; clearTimeout(loadWatch); document.getElementById('loadStuck')?.remove(); INFO = info; P = info.data; boot2(); mbInit(); if (P.arPick) arPicker(); setTimeout(scanOldMedia, 4000); }).catch(e => { document.body.innerHTML = `<pre style="color:#e26d5a;padding:20px">프로젝트를 열지 못했습니다\n${esc(e.message)}</pre>`; });
})();
