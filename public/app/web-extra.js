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
.mchip.madd{border-style:dashed;color:var(--accent);background:transparent}
.maddf{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:4px 0 10px 58px;padding:8px 10px;border:1px dashed var(--accent);border-radius:8px}
#sModels .maddf{margin-left:82px}
.maddf input{background:var(--panel2);border:1px solid var(--line);border-radius:5px;padding:4px 7px;color:var(--fg);font:inherit}
.maddf #maName{flex:1;min-width:180px}.maddf label{display:flex;align-items:center;gap:4px;font-size:12px;color:var(--muted)}.maddf label input{width:58px}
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

// 새 프로젝트: 작업 화면 안 ‘처음 시작하기’ 안내 (이름 · 프리비즈 · 컷 나누기 · 모델 · 생성 단위)
st.textContent += `.guide{position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:900;width:min(560px,calc(100vw - 40px));max-height:calc(100vh - 60px);overflow:auto;background:var(--panel);border:1px solid var(--accent);border-radius:16px;box-shadow:0 24px 80px rgba(0,0,0,.5),0 0 0 100vmax rgba(8,12,18,.38);padding:22px 26px;font-size:14px}
.guide h4{margin:0 0 4px;font-size:20px;display:flex;align-items:center;gap:8px}.guide h4 .sp{flex:1}
.guide .gx{background:none;border:0;color:var(--muted);font-size:22px;cursor:pointer;line-height:1;padding:4px}
.guide ol{list-style:none;margin:16px 0 0;padding:0;display:flex;flex-direction:column;gap:16px}
.guide li{display:grid;grid-template-columns:28px 1fr;gap:10px}
.guide .n{width:26px;height:26px;border-radius:50%;display:grid;place-items:center;font-size:13px;font-weight:700;border:1px solid var(--line);color:var(--muted)}
.guide li.ok .n{background:var(--accent);border-color:var(--accent);color:#fff}
.guide li b{display:block;margin-bottom:6px;font-size:15px}.guide .row{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.guide input[type=text],.guide input[type=number]{background:var(--panel2);border:1px solid var(--line);border-radius:6px;padding:6px 9px;color:var(--fg);font:inherit}
.guide .note{color:var(--muted);font-size:13px}
.guide-open{position:absolute;right:16px;z-index:40}`;
(function guide(n = 0) {
  const w = W(), P = w && w.P;
  if (!P) { if (n < 600) setTimeout(() => guide(n + 1), 100); return; }
  const pid = localStorage.getItem('jb-web-pid'), key = 'jb-guide-' + pid;
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  let box = null, reopen = null;
  const close = () => { localStorage.removeItem(key); if (box) box.remove(); box = null; showReopen(); };
  function showReopen() {
    const P = w.P; if (reopen || /^샘플 — /.test(P.title || '') || (P.previs && (P.cuts || []).length > 1)) return;
    reopen = document.createElement('button'); reopen.className = 'btn sm guide-open'; reopen.type = 'button'; reopen.textContent = '처음 시작하기 안내';
    reopen.onclick = () => { localStorage.setItem(key, '1'); reopen.remove(); reopen = null; render(); };
    // 타임라인 오른쪽 아래, 가로 스크롤 막대 바로 위 (아래 상태 줄과 겹치지 않게)
    const hb = document.getElementById('hbar'), wrap = hb && hb.parentElement;
    if (wrap) { if (getComputedStyle(wrap).position === 'static') wrap.style.position = 'relative'; reopen.style.bottom = (hb.offsetHeight + 12) + 'px'; wrap.appendChild(reopen); }
    else { reopen.style.position = 'fixed'; reopen.style.bottom = '60px'; document.body.appendChild(reopen); }
  }
  const cutsTo = async (how, step) => {
    if ((w.P.units || []).length && !confirm('컷을 새로 나누면 지금 컷과 생성 단위가 바뀝니다. 계속할까요?')) return;
    try { await w.saveNow(); try { sessionStorage.setItem('jb-undo-carry', JSON.stringify({ pid: localStorage.getItem('jb-web-pid'), s: w.snap(), label: '컷 나누기' })); } catch {} const k = await window.board.webCuts(how, step); if (k) location.reload(); else sessionStorage.removeItem('jb-undo-carry'); }
    catch (e) { alert(e.message); }
  };
  function render() {
    const P = w.P;
    if (!box) { box = document.createElement('div'); box.className = 'guide'; document.body.appendChild(box); }
    const hasPv = !!P.previs, nCut = (P.cuts || []).length, nUnit = (P.units || []).length, named = !/^새 프로젝트( \d+)?$/.test(P.title || '');
    const on = Object.values(P.presets || {}).filter(p => !p.off).map(p => p.name);
    box.innerHTML = `<h4>처음 시작하기<span class="sp"></span><button class="gx" type="button" title="접기 (타임라인 오른쪽 아래 버튼으로 다시 열 수 있음)">×</button></h4>
      <div class="note">순서대로 하면 됩니다. 다 하면 닫으세요.</div>
      <ol>
        <li class="${named ? 'ok' : ''}"><span class="n">1</span><div><b>프로젝트 이름</b><div class="row"><input type="text" id="gName" value="${esc(P.title)}" style="flex:1"><button class="btn sm" type="button" id="gNameOk">저장</button></div></div></li>
        <li class="${hasPv ? 'ok' : ''}"><span class="n">2</span><div><b>3D 프리비즈 영상 넣기</b><div class="row"><button class="btn sm${hasPv ? '' : ' primary'}" type="button" id="gPv">${hasPv ? '다른 영상으로 바꾸기' : '영상 고르기'}</button><span class="note">${hasPv ? esc(P.previs.split('/').pop()) : '없어도 다음 단계로 갈 수 있습니다'}</span></div></div></li>
        <li class="${nCut > 1 ? 'ok' : ''}"><span class="n">3</span><div><b>컷 나누기</b> <span class="note">지금 컷 ${nCut}개</span>
          <div class="row" style="margin-top:4px"><button class="btn sm${hasPv && nCut <= 1 ? ' primary' : ''}" type="button" id="gDet"${hasPv ? '' : ' disabled title="프리비즈 영상을 먼저 넣으세요"'}>장면 바뀌는 곳 자동으로 찾기</button></div>
          <div class="row" style="margin-top:6px"><button class="btn sm" type="button" id="gCsv">장면구성표 CSV로</button><a class="note" href="/sample/장면구성표_예시.csv" download>예시 CSV</a></div>
          <div class="row" style="margin-top:6px"><input type="number" id="gStep" value="3" min="0.5" step="0.5" style="width:62px"><span class="note">초마다</span><button class="btn sm" type="button" id="gEven">일정하게 나누기</button></div></div></li>
        <li class="${on.length ? 'ok' : ''}"><span class="n">4</span><div><b>쓸 생성형 AI 모델 고르기</b><div class="note" style="margin-bottom:4px">켜짐: ${esc(on.join(', '))}</div><button class="btn sm" type="button" id="gModels">모델 켜고 끄기</button></div></li>
        <li class="${nUnit ? 'ok' : ''}"><span class="n">5</span><div><b>생성 단위 만들기</b><div class="note">아래 타임라인 ‘생성 단위’ 줄에서 원하는 구간을 끌면 하나가 생깁니다. 단위마다 영상 모델을 고르고 ‘생성 패키지 만들기’로 받으세요.</div><button class="btn sm" type="button" id="gUnit" style="margin-top:4px">생성 단위 탭 열기</button></div></li>
      </ol>`;
    const $g = id => box.querySelector('#' + id);
    box.querySelector('.gx').onclick = close;
    box.onkeydown = e => { if (e.key === 'Escape') close(); };
    $g('gNameOk').onclick = async () => { const v = $g('gName').value.trim(); if (!v) return; P.title = v; const t = document.getElementById('projTitle'); if (t) t.textContent = v; document.title = document.title.replace(/^.*? — /, v + ' — '); await w.saveNow('manual'); w.toast('저장했습니다 — 프로젝트 목록에 올라갑니다'); render(); };
    $g('gName').onkeydown = e => { if (e.key === 'Enter') $g('gNameOk').click(); };
    $g('gPv').onclick = () => { w.setTab('set'); const b = document.getElementById('sPrevis'); if (b) b.click(); };
    $g('gDet').onclick = () => cutsTo('detect');
    $g('gCsv').onclick = () => cutsTo('csv');
    $g('gEven').onclick = () => cutsTo('even', +$g('gStep').value);
    $g('gModels').onclick = () => { close(); w.setTab('set'); setTimeout(() => { const s = document.getElementById('sModels'); if (s) s.scrollIntoView({ block: 'start' }); }, 30); };
    $g('gUnit').onclick = () => { close(); w.setTab('unit'); };
  }
  // 프리비즈·모델·단위가 바뀌면 안내도 갱신
  let sig = '';
  setInterval(() => { if (!box) return; const P = w.P; const s = [P.title, P.previs, (P.cuts || []).length, (P.units || []).length, JSON.stringify(Object.values(P.presets || {}).map(p => p.off))].join('|'); if (s !== sig) { const act = document.activeElement && box.contains(document.activeElement) && document.activeElement.id === 'gName'; if (!act) { sig = s; render(); } } }, 800);
  if (localStorage.getItem(key)) render(); else showReopen();
})();

// 프로젝트 목록: 저장하고 시작 화면으로
document.getElementById('bProjects').onclick = async () => {
  let draft = false; try { draft = await window.board.isDraft(); } catch {}
  if (draft) { // 저장 버튼을 누르지 않은 새 프로젝트는 목록에 없음
    if (confirm('이 새 프로젝트는 아직 저장하지 않았습니다.\n저장해서 프로젝트 목록에 남길까요?\n\n확인: 저장하고 목록으로\n취소: 저장하지 않고 버리기')) { try { await W().saveNow('manual'); } catch {} }
    location.href = '/app/?start'; return;
  }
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

// 유리 알약 고르기 (누르기 + 끌어서 미끄러지며 고르기): 오른쪽 탭 · 모니터 보기 · 타임라인 도구 · 미디어 브라우저 탭
(function gsegs(n = 0) {
  if (!window.glassSeg || !document.querySelector('.tabs .tab')) { if (n < 100) setTimeout(() => gsegs(n + 1), 100); return; }
  glassSeg(document.querySelector('.tabs'), '.tab');
  glassSeg(document.querySelector('.monctl'), '[data-mon]');
  glassSeg(document.querySelector('.tgroup.tools'), '[data-tool]');
  glassSeg(document.querySelector('.mb-tabs'), '.mbt');
  glassSeg(document.getElementById('themeSeg'), '[data-theme-set]');
})();
