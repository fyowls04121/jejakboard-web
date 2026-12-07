/* 제작보드 웹 — 웹 버전에만 있는 화면 보조 (프로젝트 목록 버튼 · 저장 공간 표시) */
(() => {
'use strict';
const W = () => window.__boardWeb;
if (location.search) history.replaceState(null, '', location.pathname); // ?start · ?sample 은 한 번만

const st = document.createElement('style');
st.textContent = `.homelink{font-weight:800;color:var(--accent);text-decoration:none;margin-right:10px;letter-spacing:-.01em}
.brand{display:flex;align-items:center;gap:8px;min-width:0}.brand .projname{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:36vw}`;
document.head.appendChild(st);

// 프로젝트 목록: 저장하고 시작 화면으로
document.getElementById('bProjects').onclick = async () => {
  try { await W().saveNow(); } catch {}
  location.href = '/app/?start';
};

// 설정 탭이 그려지면 저장 공간 표시
const fmt = n => n >= 1073741824 ? (n / 1073741824).toFixed(2) + 'GB' : (n / 1048576).toFixed(n < 10485760 ? 1 : 0) + 'MB';
let busy = false;
new MutationObserver(async () => {
  const el = document.getElementById('sWebUse'); if (!el || el.dataset.done || busy) return; busy = true;
  try {
    const i = await window.board.webInfo();
    el.dataset.done = 1;
    el.innerHTML = `이 프로젝트 <b>${fmt(i.used)}</b> / 권장 ${fmt(i.limit.project)} · 파일 하나 최대 ${fmt(i.limit.file)}` + (i.est && i.est.quota ? ` · 이 브라우저 전체 사용 ${fmt(i.est.usage || 0)} / 가능 ${fmt(i.est.quota)}` : '');
  } catch { el.textContent = ''; } finally { busy = false; }
}).observe(document.getElementById('pane-set'), { childList: true });
})();
