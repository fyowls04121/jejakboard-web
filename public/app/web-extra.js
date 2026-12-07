/* 제작보드 웹 — 웹 버전에만 있는 화면 보조 (프로젝트 목록 버튼 · 저장 공간 표시) */
(() => {
'use strict';
const W = () => window.__boardWeb;
if (location.search) history.replaceState(null, '', location.pathname); // ?start · ?sample 은 한 번만

const st = document.createElement('style');
st.textContent = `.homelink{font-weight:800;color:var(--accent);text-decoration:none;margin-right:10px;letter-spacing:-.01em}
.brand{display:flex;align-items:center;gap:8px;min-width:0}.brand .projname{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:36vw}
.mpick>span{display:block;font-size:12px;color:var(--muted);margin-bottom:4px}
.mrow{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin:6px 0}
.mlab{width:52px;font-size:12px;color:var(--muted);flex:none}
#sModels .mlab{width:76px}
.mchip{display:inline-flex;flex-direction:column;align-items:flex-start;gap:1px;border:1px solid var(--line);background:var(--panel2);color:var(--fg);border-radius:8px;padding:5px 11px;font:inherit;font-size:13px;cursor:pointer;line-height:1.25}
.mchip small{font-size:11px;color:var(--muted)}
.mchip:hover{border-color:color-mix(in srgb,var(--accent) 60%,var(--line))}
.mchip.on{border-color:var(--accent);background:color-mix(in srgb,var(--accent) 18%,var(--panel2));box-shadow:inset 0 0 0 1px var(--accent)}
.mchip.tog:not(.on){opacity:.55}
.mmore{background:none;border:0;color:var(--accent);font:inherit;font-size:12px;cursor:pointer;padding:2px 0;margin-top:2px}
.mdet{margin-top:10px}.mdet summary{cursor:pointer;font-size:13px;color:var(--muted)}`;
document.head.appendChild(st);

// 샘플 프로젝트를 보고 있으면 맨 위에 표시줄 — 내 프로젝트는 따로 새로 만들기
st.textContent += `.samplebar{display:flex;align-items:center;gap:8px;padding:3px 4px 3px 10px;border:1px solid var(--accent);border-radius:999px;background:color-mix(in srgb,var(--accent) 14%,var(--panel));font-size:12px;white-space:nowrap;flex:none}
.samplebar b{color:var(--accent)}.samplebar .btn{border-radius:999px}`;
(function sampleBar(n = 0) {
  const P = W() && W().P;
  if (!P) { if (n < 600) setTimeout(() => sampleBar(n + 1), 100); return; }
  if (!/^샘플 — /.test(P.title || '') || document.querySelector('.samplebar')) return;
  const bar = document.createElement('div'); bar.className = 'samplebar';
  bar.title = '둘러보기용 예시입니다. 여기서 고쳐도 내 프로젝트에는 영향이 없습니다.';
  bar.innerHTML = '<b>샘플 보는 중</b><button class="btn sm primary" type="button" id="sbNew">내 프로젝트 새로 만들기 →</button>';
  const br = document.querySelector('header .brand'); if (!br) return;
  br.insertAdjacentElement('afterend', bar);
  bar.querySelector('#sbNew').onclick = async () => { try { await W().saveNow(); } catch {} location.href = '/app/?new'; };
})();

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
