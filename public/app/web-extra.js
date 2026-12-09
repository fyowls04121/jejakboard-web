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
  if (!/^샘플( — |$)/.test(P.title || '') || document.querySelector('.samplebar')) return;
  const bar = document.createElement('div'); bar.className = 'samplebar';
  bar.title = '참가자가 진행 중인 실무 작품의 일부입니다. 영상 · 이미지의 복제와 다른 용도 사용을 금합니다. 여기서 고쳐도 내 프로젝트에는 영향이 없고, 다시 열면 처음 상태로 돌아갑니다.';
  bar.innerHTML = '<b>실무 샘플 보는 중</b><button class="btn sm primary" type="button" id="sbNew">내 프로젝트 새로 만들기 →</button>';
  const br = document.querySelector('header .brand'); if (!br) return;
  br.insertAdjacentElement('afterend', bar);
  bar.querySelector('#sbNew').onclick = async () => { try { await W().saveNow(); } catch {} location.href = '/app/?new'; };
})();

// 둘러보기 안내 (튜토리얼): 화면 전체를 흐리게 덮고, 짚는 곳만 뚫어 밝힘 + 픽셀 화살표 + 유리 설명 창
// 새 프로젝트를 처음 열 때 · 샘플을 처음 볼 때 자동으로 뜸 (‘다시 보지 않기’를 누르면 자동으로는 안 뜸)
st.textContent += `
.tour-dim{position:fixed;z-index:1000;background:rgba(6,9,13,.46);-webkit-backdrop-filter:blur(6px) saturate(.85);backdrop-filter:blur(6px) saturate(.85);
  transition:left 440ms cubic-bezier(.22,1,.36,1),top 440ms cubic-bezier(.22,1,.36,1),width 440ms cubic-bezier(.22,1,.36,1),height 440ms cubic-bezier(.22,1,.36,1)}
:root[data-theme="light"] .tour-dim{background:rgba(40,44,52,.3)}
.tour-ring{position:fixed;z-index:1001;pointer-events:auto;cursor:default;border-radius:12px;box-shadow:0 0 0 2px var(--accent-hi),0 0 0 6px color-mix(in srgb,var(--accent-hi) 28%,transparent),0 0 34px color-mix(in srgb,var(--accent-hi) 45%,transparent);
  transition:left 440ms cubic-bezier(.22,1,.36,1),top 440ms cubic-bezier(.22,1,.36,1),width 440ms cubic-bezier(.22,1,.36,1),height 440ms cubic-bezier(.22,1,.36,1),opacity .2s ease}
.tour-arrow{position:fixed;z-index:1003;width:36px;height:36px;pointer-events:none;color:#f2f5f8;filter:drop-shadow(0 0 5px color-mix(in srgb,var(--accent-hi) 70%,transparent)) drop-shadow(0 2px 3px rgba(0,0,0,.35));
  transform:rotate(var(--rot,0deg));animation:tourBob 1.1s ease-in-out infinite;opacity:1}
:root[data-theme="light"] .tour-arrow{color:#1b1e22;filter:drop-shadow(0 0 4px rgba(255,255,255,.95)) drop-shadow(0 0 10px rgba(255,255,255,.8))}
.tour-arrow.swap{opacity:0;transition:left 440ms cubic-bezier(.22,1,.36,1),top 440ms cubic-bezier(.22,1,.36,1),opacity .14s ease}
.tour-arrow:not(.swap){transition:left 440ms cubic-bezier(.22,1,.36,1),top 440ms cubic-bezier(.22,1,.36,1),opacity .36s ease .12s}
.tour-card>*{transition:opacity .32s ease,filter .32s ease,translate .32s cubic-bezier(.22,1,.36,1)}
.tour-card.swap>*{opacity:0;filter:blur(5px);translate:0 5px;transition-duration:.14s}
@keyframes tourBob{50%{transform:translate(var(--bx,0),var(--by,0)) rotate(var(--rot,0deg))}}
.tour-card{--cg1:rgba(255,255,255,.1);--cg2:rgba(255,255,255,.025);--cg-rim:rgba(255,255,255,.62);--cg-rim2:rgba(255,255,255,.2);
  position:fixed;z-index:1002;isolation:isolate;width:min(392px,calc(100vw - 24px));padding:18px 18px 14px;border-radius:22px;color:var(--fg);
  background:linear-gradient(160deg,var(--cg1),var(--cg2) 55%,rgba(255,255,255,.05));border:1px solid rgba(255,255,255,.1);
  box-shadow:inset 0 1px 0 rgba(255,255,255,.32),inset 0 16px 24px -20px rgba(255,255,255,.35),inset 0 -16px 24px -18px rgba(0,0,0,.35),0 30px 70px -24px rgba(0,0,0,.6),0 2px 10px rgba(0,0,0,.16);
  -webkit-backdrop-filter:blur(20px) saturate(160%) brightness(1.06);backdrop-filter:blur(20px) saturate(160%) brightness(1.06);text-shadow:0 1px 2px rgba(0,0,0,.25);
  transition:left 440ms cubic-bezier(.22,1,.36,1),top 440ms cubic-bezier(.22,1,.36,1),opacity .2s ease}
.tour-card::after{content:"";position:absolute;inset:-1px;border-radius:inherit;padding:1.25px;pointer-events:none;
  background:linear-gradient(135deg,var(--cg-rim),var(--cg-rim2) 18%,transparent 42%,transparent 62%,var(--cg-rim2) 86%,var(--cg-rim));
  -webkit-mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);-webkit-mask-composite:xor;mask:linear-gradient(#000 0 0) content-box exclude,linear-gradient(#000 0 0)}
:root[data-theme="dark"] .tour-card{--cg1:rgba(255,255,255,.07);--cg2:rgba(255,255,255,.015);--cg-rim:rgba(255,255,255,.45)}
:root[data-theme="light"] .tour-card{--cg1:rgba(255,255,255,.55);--cg2:rgba(255,255,255,.2);--cg-rim:#fff;--cg-rim2:rgba(255,255,255,.8);border-color:rgba(255,255,255,.6);text-shadow:0 1px 0 rgba(255,255,255,.6);
  box-shadow:inset 0 1px 0 #fff,inset 0 16px 24px -20px #fff,inset 0 -16px 24px -18px rgba(40,50,64,.18),0 30px 70px -24px rgba(30,40,55,.4),0 2px 10px rgba(30,40,55,.1)}
.tour-card .tk{font-size:12px;color:var(--muted);font-weight:600;margin-bottom:2px}
.tour-card h4{margin:0 30px 8px 0;font-size:18px;letter-spacing:-.01em}
.tour-card p{margin:0;font-size:14px;line-height:1.6;color:var(--fg)}
.tour-card p + p{margin-top:6px}
.tour-card .tnote{color:var(--muted);font-size:12.5px}
.tour-card .tx{position:absolute;right:10px;top:10px;width:30px;height:30px;border-radius:999px;border:1px solid transparent;background:none;color:var(--muted);font-size:19px;line-height:1;cursor:pointer}
.tour-card .tx:hover{background:var(--glass-2);border-color:var(--gline);color:var(--fg)}
.tour-card .tact{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-top:12px}
.tour-card .tact input{background:var(--panel2);border:1px solid var(--line);border-radius:8px;padding:6px 9px;color:var(--fg);font:inherit;font-size:13px}
.tour-card .tfoot{display:flex;align-items:center;gap:8px;margin-top:16px;padding-top:12px;border-top:1px solid var(--gline)}
.tour-card .toff{background:none;border:0;padding:4px 2px;color:var(--muted);font:inherit;font-size:12.5px;cursor:pointer;text-decoration:underline;text-underline-offset:3px}
.tour-card .toff:hover{color:var(--fg)}
.tour-card .tnav{margin-left:auto;display:flex;align-items:center;gap:10px}
.tour-card .tnav button:not(.tgo){width:28px;height:28px;border-radius:999px;border:1px solid var(--gline);background:var(--glass-2);color:var(--fg);display:grid;place-items:center;cursor:pointer;padding:0}
.tour-card .tnav button:focus-visible{outline:2px solid var(--accent-hi);outline-offset:1px}
.tour-card .tnav button:disabled{opacity:.3;cursor:default}
.tour-card .tnav button:not(.tgo):not(:disabled):hover{border-color:var(--accent)}
.tour-card .tcount{min-width:58px;padding:0 4px;white-space:nowrap;text-align:center;font-family:var(--f-mono,monospace);font-size:12.5px;color:var(--muted)}
.tour-card .tnav .tgo{margin-left:6px;width:auto;height:30px;padding:0 16px;display:inline-flex;align-items:center;justify-content:center;white-space:nowrap;border-radius:999px;font-size:13px;line-height:1}
.tour-dots{display:flex;gap:4px;margin-top:10px}.tour-dots i{flex:1;height:3px;border-radius:2px;background:var(--gline)}.tour-dots i.on{background:var(--accent)}
.guide-open{position:absolute;right:16px;z-index:40}
@media (prefers-reduced-motion:reduce){.tour-arrow{animation:none}.tour-dim,.tour-ring,.tour-card,.tour-arrow,.tour-arrow:not(.swap),.tour-card>*{transition:none}}`;
(function tour(n = 0) {
  const w = W(), P0 = w && w.P;
  if (!P0) { if (n < 600) setTimeout(() => tour(n + 1), 100); return; }
  const pid = localStorage.getItem('jb-web-pid'), newKey = 'jb-guide-' + pid, isSample = () => /^샘플( — |$)/.test(w.P.title || '');
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const $q = s => document.querySelector(s);
  // 도트 화살표 (아래를 가리키는 9×9 점, 첫 화면 숫자 판과 같은 둥근 점)
  const AR = ['...###...', '...###...', '...###...', '...###...', '#########', '.#######.', '..#####..', '...###...', '....#....'];
  const ARROW = `<svg viewBox="0 0 9 9" width="36" height="36" aria-hidden="true">${AR.flatMap((r, y) => [...r].map((c, x) => c === '#' ? `<circle cx="${x + .5}" cy="${y + .5}" r=".36" fill="currentColor"/>` : '')).join('')}</svg>`;
  const TRI = d => `<svg viewBox="0 0 10 10" width="10" height="10" aria-hidden="true"><path d="${d === 'l' ? 'M7 1.5 2.5 5 7 8.5z' : 'M3 1.5 7.5 5 3 8.5z'}" fill="currentColor"/></svg>`;

  // 작업 순서대로: 준비 → 시나리오 · 시각화 → 생성 → 편집 · 내보내기
  const STEPS = [
    { t: ['.homelink', '#projTitle', '#bProjects'], h: '1. 준비 · 프로젝트 만들기', b: () => `<p>맨 위 왼쪽이 지금 프로젝트입니다. 새 프로젝트는 이름을 정해 <b>저장</b>해야 목록에 남습니다.</p><p class="tnote">고치면 자동으로 이 브라우저에 저장됩니다. 바로 저장은 Ctrl+S.</p>` },
    { t: '.tab[data-tab="list"]', enter: () => w.setTab('list'), h: '2. 시나리오 · 컷 나누기', b: () => `<p><b>컷 목록</b>에서 씬과 컷을 봅니다. 컷은 타임라인에서 나누고, 장면 설명 · 대사는 <b>컷 정보</b> 탭에 직접 적거나 붙여 넣으세요.</p><p class="tnote">생성 단위는 아직 나누지 않아도 됩니다 — 영상 만들기 직전에 정합니다.</p>` },
    { t: '#pane-cut', enter: () => w.setTab('cut'), h: '3. 컷 정보 적기', b: () => `<p>지금 컷의 <b>장면 설명 · 대사 · 등장인물</b>을 적고, 이 컷에 쓸 레퍼런스를 고릅니다. 배경 평면도가 있으면 <b>배치도</b>도 만들 수 있습니다.</p><p class="tnote">언제든 순서를 바꿔 고칠 수 있습니다. 실수는 Ctrl+Z.</p>` },
    { t: '.trk.vref', h: '4. 연출 레퍼런스 넣어 두기', b: () => `<p>3D 프리비즈를 만들 때 참고할 영상을 ‘연출 레퍼런스’ 줄에 끌어다 놓아 둡니다 (이미지도 됩니다).</p><p class="tnote">3D 프리비즈가 없는 구간에서는 왼쪽 화면에 이 영상이 나옵니다.</p>` },
    { t: '.tab[data-tab="lib"]', enter: () => w.setTab('lib'), h: '5. 등장인물 · 레퍼런스', b: () => `<p><b>레퍼런스</b> 탭 맨 위에서 등장인물을 추가하고 색을 정합니다 (안 정하면 기본색). 그 아래에 캐릭터 시트 · 배경 · 소품 이미지를 모읍니다.</p><p class="tnote">모은 이미지는 컷 정보 탭에서 컷마다 골라 씁니다.</p>` },
    { t: '.trk.thumbs', h: '6. 3D 프리비즈 넣기', b: () => `<p>만든 <b>3D 프리비즈</b>를 이 줄에 끌어다 놓습니다. 컷마다 따로 만든 영상 · 이미지는 여러 개 한 번에 놓으면 컷 순서대로 들어가고, 한 편으로 만든 프리비즈는 ‘프리비즈 전체로’를 고르면 컷마다 구간을 나눠 씁니다.</p><p class="tnote">시나리오 · 레퍼런스 · 배치도 · 3D 프리비즈는 확정 전까지 계속 고칠 수 있습니다.</p>` },
    { t: '.tab[data-tab="unit"]', enter: () => w.setTab('unit'), h: '7. 생성 단위 나누기', b: () => `<p>AI로 한 번에 만들 구간이 <b>생성 단위</b>입니다. 타임라인 ‘생성 단위’ 줄에서 묶을 컷들을 가로질러 끌거나, 이 탭의 단추로 만듭니다.</p><p class="tnote">모델마다 만들 수 있는 길이가 달라서, 넘치면 경고가 뜹니다. 만들면서 언제든 다시 나눌 수 있습니다.</p>` },
    { t: '#pane-unit', enter: () => w.setTab('unit'), h: '8. 프롬프트 적어 두기', b: () => `<p>생성 단위를 고르면 <b>프롬프트 칸</b>이 나옵니다. AI에게 받은 것이든 직접 쓴 것이든 여기에 붙여 넣어 기록합니다.</p>` },
    { t: '#bExportAll', h: '9. 생성 패키지 만들기', b: () => `<p>생성 단위마다 폴더 하나에 <b>프롬프트 · 참조 이미지 · 3D 프리비즈 구간</b>을 묶어 줍니다. 이걸로 AI 영상을 만듭니다.</p>` },
    { t: '.trk.gen', h: '10. AI 생성 최종 영상 넣기', b: () => `<p>만든 영상 중 괜찮은 것을 이 줄에 끌어다 놓거나 생성 단위 탭에서 가져옵니다. 3D 프리비즈와 같은 시간으로 나란히 비교합니다.</p>` },
    { t: '.trk.aud1', h: '11. 소리 · 대사 · 길이 편집', b: () => `<p>A1~A3 줄에 더빙 · 효과음 · BGM을 넣고, 컷 길이와 대사 자막을 맞춰 1차 편집을 합니다.</p><p class="tnote">클립을 우클릭하면 레이블 색 · 삭제. 줄 이름 옆 눈 · 자물쇠로 숨기거나 잠급니다.</p>` },
    { t: '#bPremiere', h: '12. 프리미어로 내보내기', b: () => `<p>가편집이 끝나면 <b>프리미어 프로</b>에서 열 수 있는 XML로 내보냅니다.</p><p class="tnote">이 안내는 타임라인 오른쪽 아래 <b>안내 보기</b>로 언제든 다시 볼 수 있습니다. 다른 컴퓨터로 옮길 때는 설정 탭 › 프로젝트 › <b>프로젝트 ZIP으로 받기</b>.</p>` },
  ];
  // 내가 만드는 프로젝트: 마지막 단계로 파일 패널 맨 위 ‘샘플 프로젝트’ 폴더를 짚어 줌 (바로 끌어 써 보게)
  const smpTn = q => document.querySelector(`#mbTree .tn[data-p="${q}"]`);
  if (!isSample()) STEPS.push({ t: ['#mbTree .tn[data-p="/smp"]', '#mbGrid'],
    enter: () => { const a = smpTn('/smp'); if (a && !document.querySelector('#mbPath').textContent.includes('샘플 프로젝트')) { a.click(); setTimeout(() => { const b = smpTn('/smp/창가의 종이비행기'); if (b) b.click(); }, 350); } },
    h: '13. 샘플 파일로 바로 해 보기', b: () => `<p>지금 <b>샘플 프로젝트</b> 폴더 안에 있는 미디어를 타임라인에 끌어서 테스트 해보세요!</p><p class="tnote">3D 프리비즈 영상은 ‘3D 프리비즈’ 줄, AI 생성 최종 영상은 ‘AI 생성 최종 영상’ 줄, 소리는 A1~A3 줄에 놓으면 됩니다. 끌어 놓은 파일은 이 프로젝트로 복사됩니다.</p>` });

  let i = 0, open = false, confirmX = false, confirmOff = false, els = null, raf = 0;
  const N = STEPS.length;
  function build() {
    els = { dims: [0, 1, 2, 3].map(() => { const d = document.createElement('div'); d.className = 'tour-dim'; document.body.appendChild(d); return d; }) };
    els.ring = document.createElement('div'); els.ring.className = 'tour-ring'; document.body.appendChild(els.ring);
    els.arrow = document.createElement('div'); els.arrow.className = 'tour-arrow'; els.arrow.innerHTML = ARROW; document.body.appendChild(els.arrow);
    els.card = document.createElement('div'); els.card.className = 'tour-card'; els.card.setAttribute('role', 'dialog'); els.card.setAttribute('aria-modal', 'true'); document.body.appendChild(els.card);
    // 안내 중에는 화면을 눌러도 아무 일도 없음 (설명만, 만지는 건 안내를 닫은 뒤)
    els.dims.concat(els.ring).forEach(d => d.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); }));
  }
  // 짚을 곳: 선택자 하나 또는 여러 개(합친 범위) → 화면 위 사각형
  const vis = el => el && el.offsetParent !== null && el.getBoundingClientRect().width > 0;
  const targets = () => { if (confirmOff) return reopen && vis(reopen) ? [reopen] : []; const s = STEPS[i]; return [].concat(s.t || []).map(q => $q(q)).filter(vis); };
  const target = () => targets()[0] || null;
  const tRect = () => { const L = targets(); if (!L.length) return null; const rs = L.map(e => e.getBoundingClientRect()); return { left: Math.min(...rs.map(r => r.left)), top: Math.min(...rs.map(r => r.top)), right: Math.max(...rs.map(r => r.right)), bottom: Math.max(...rs.map(r => r.bottom)) }; };
  function place() {
    if (!open) return;
    const vw = innerWidth, vh = innerHeight, el = target(), card = els.card, cw = card.offsetWidth, ch = card.offsetHeight, G = 50, M = 12;
    let r = null;
    if (el && !confirmX) { const b = tRect(), p = 6; r = { l: Math.max(4, b.left - p), t: Math.max(4, b.top - p), r: Math.min(vw - 4, b.right + p), b: Math.min(vh - 4, b.bottom + p) }; }
    const [dT, dB, dL, dR] = els.dims, set = (d, l, t, w2, h2) => { d.style.left = l + 'px'; d.style.top = t + 'px'; d.style.width = Math.max(0, w2) + 'px'; d.style.height = Math.max(0, h2) + 'px'; };
    if (!r) { set(dT, 0, 0, vw, vh); set(dB, 0, vh, vw, 0); set(dL, 0, 0, 0, 0); set(dR, vw, 0, 0, 0); els.ring.style.opacity = 0; els.arrow.style.display = 'none'; card.style.left = (vw - cw) / 2 + 'px'; card.style.top = (vh - ch) / 2 + 'px'; return; }
    set(dT, 0, 0, vw, r.t); set(dB, 0, r.b, vw, vh - r.b); set(dL, 0, r.t, r.l, r.b - r.t); set(dR, r.r, r.t, vw - r.r, r.b - r.t);
    Object.assign(els.ring.style, { opacity: 1, left: r.l + 'px', top: r.t + 'px', width: (r.r - r.l) + 'px', height: (r.b - r.t) + 'px' });
    const cx = (r.l + r.r) / 2, cy = (r.t + r.b) / 2, cl = x => Math.max(M, Math.min(vw - cw - M, x)), ct = y => Math.max(M, Math.min(vh - ch - M, y));
    let side;
    if (r.b + G + ch + M <= vh) side = 'below'; else if (r.t - G - ch - M >= 0) side = 'above'; else if (r.r + G + cw + M <= vw) side = 'right'; else if (r.l - G - cw - M >= 0) side = 'left'; else side = 'inside';
    const A = els.arrow, sa = (x, y, rot, bx, by) => { A.style.display = ''; A.style.left = x + 'px'; A.style.top = y + 'px'; A.style.setProperty('--rot', rot); A.style.setProperty('--bx', bx); A.style.setProperty('--by', by); };
    if (side === 'below') { card.style.left = cl(cx - cw / 2) + 'px'; card.style.top = (r.b + G) + 'px'; sa(Math.max(M, Math.min(vw - 48, cx - 18)), r.b + 8, '180deg', '0px', '-5px'); }
    else if (side === 'above') { card.style.left = cl(cx - cw / 2) + 'px'; card.style.top = (r.t - G - ch) + 'px'; sa(Math.max(M, Math.min(vw - 48, cx - 18)), r.t - 44, '0deg', '0px', '5px'); }
    else if (side === 'right') { card.style.left = (r.r + G) + 'px'; card.style.top = ct(cy - ch / 2) + 'px'; sa(r.r + 8, Math.max(M, Math.min(vh - 48, cy - 18)), '90deg', '-5px', '0px'); }
    else if (side === 'left') { card.style.left = (r.l - G - cw) + 'px'; card.style.top = ct(cy - ch / 2) + 'px'; sa(r.l - 44, Math.max(M, Math.min(vh - 48, cy - 18)), '-90deg', '5px', '0px'); }
    else { card.style.left = cl(cx - cw / 2) + 'px'; card.style.top = ct(r.b - ch - 24) + 'px'; sa(Math.max(M, Math.min(vw - 40, cx - 14)), ct(r.b - ch - 24) - 38, '180deg', '0px', '-5px'); A.style.display = 'none'; }
  }
  function render() {
    const c = els.card, s = STEPS[i];
    if (confirmOff) {
      c.innerHTML = `<div class="tk">다시 보지 않기</div><h4>정말 안내를 끌까요?</h4><p>다음부터 프로젝트를 열어도 안내가 자동으로 뜨지 않습니다.</p>
        <p class="tnote">지금 꺼도 괜찮아요. 화면에서 빛나는 <b>타임라인 오른쪽 아래 ‘안내 보기’</b> 버튼을 누르면 언제든 처음부터 다시 볼 수 있습니다.</p>
        <div class="tact" style="justify-content:flex-end;margin-top:16px"><button class="btn sm" type="button" id="tOffYes">네, 끌게요</button><button class="btn sm primary" type="button" id="tOffNo">안내 계속 보기</button></div>`;
      c.querySelector('#tOffNo').onclick = () => fade(() => { confirmOff = false; show(); });
      c.querySelector('#tOffYes').onclick = () => { try { localStorage.setItem('jb-tour-off', '1'); } catch {} finish(); w.toast('안내를 껐습니다 — 타임라인 오른쪽 아래 ‘안내 보기’로 언제든 다시 볼 수 있어요', 4500); };
      setTimeout(() => c.querySelector('#tOffNo').focus(), 30);
    } else if (confirmX) {
      c.innerHTML = `<h4>정말 안내를 보지 않고 시작하시겠어요?</h4><p class="tnote">타임라인 오른쪽 아래 <b>안내 보기</b>로 언제든 다시 볼 수 있습니다.</p>
        <div class="tact" style="justify-content:flex-end;margin-top:16px"><button class="btn sm" type="button" id="tQuit">안내 없이 시작</button><button class="btn sm primary" type="button" id="tKeep">안내 계속 보기</button></div>`;
      c.querySelector('#tKeep').onclick = () => fade(() => { confirmX = false; show(); });
      c.querySelector('#tQuit').onclick = () => finish();
      setTimeout(() => c.querySelector('#tKeep').focus(), 30);
    } else {
      const act = s.act ? s.act() : '';
      c.innerHTML = `<button class="tx" type="button" title="안내 닫기" aria-label="안내 닫기">×</button>
        <div class="tk">둘러보기</div><h4>${s.h}</h4>${s.b()}${act ? `<div class="tact">${act}</div>` : ''}
        <div class="tour-dots" aria-hidden="true">${STEPS.map((_, k) => `<i class="${k <= i ? 'on' : ''}"></i>`).join('')}</div>
        <div class="tfoot"><button class="toff" type="button" id="tOff">다시 보지 않기</button>
          <div class="tnav"><button type="button" id="tPrev" title="이전 설명 (←)" aria-label="이전 설명"${i ? '' : ' disabled'}>${TRI('l')}</button><span class="tcount" aria-live="polite">${i + 1} / ${N}</span><button type="button" id="tNext" title="다음 설명 (→)" aria-label="다음 설명"${i < N - 1 ? '' : ' disabled'}>${TRI('r')}</button>
          ${i === N - 1 ? '<button class="btn sm primary tgo" type="button" id="tDone">시작하기</button>' : ''}</div></div>`;
      c.querySelector('.tx').onclick = () => { fade(() => { confirmX = true; show(); }); };
      c.querySelector('#tOff').onclick = () => fade(() => { confirmOff = true; show(); });
      c.querySelector('#tPrev').onclick = () => go(i - 1);
      c.querySelector('#tNext').onclick = () => go(i + 1);
      const d = c.querySelector('#tDone'); if (d) d.onclick = () => finish();
      if (s.bind) s.bind(c);
      setTimeout(() => { const f = c.querySelector('#tDone,#tNext:not(:disabled)'); if (f && !c.contains(document.activeElement)) f.focus({ preventScroll: true }); }, 30);
    }
  }
  function show() {
    const s = STEPS[i]; if (!confirmX && !confirmOff && s.enter) s.enter();
    if (reopen) reopen.hidden = !confirmOff; // 끌지 물을 때는 다시 보기 버튼 자리를 짚어 줌
    render();
    const el = target(); if (el && !confirmX) { try { el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch {} }
    place(); requestAnimationFrame(place); setTimeout(place, 320); // 탭이 바뀌어 크기가 달라져도 다시 맞춤
  }
  let swapT = 0;
  const fade = fn => {
    if (!els || !open) { fn(); return; }
    els.card.classList.add('swap'); els.arrow.classList.add('swap'); clearTimeout(swapT);
    swapT = setTimeout(() => { fn(); swapT = setTimeout(() => { els.card.classList.remove('swap'); els.arrow.classList.remove('swap'); }, 40); }, 150);
  };
  const go = k => { if (k < 0 || k >= N || k === i) return; fade(() => { i = k; show(); }); };
  function key(e) {
    if (!open) return;
    const inField = e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (confirmOff) { fade(() => { confirmOff = false; show(); }); return; } if (confirmX) { fade(() => { confirmX = false; show(); }); } else { fade(() => { confirmX = true; show(); }); } return; }
    if (inField) return;
    if (!confirmX && !confirmOff && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) { e.preventDefault(); e.stopPropagation(); go(i + (e.key === 'ArrowRight' ? 1 : -1)); return; }
    if (e.key === ' ' || e.key === 'ArrowUp' || e.key === 'ArrowDown') { if (!(e.target && e.target.closest && e.target.closest('.tour-card'))) { e.preventDefault(); e.stopPropagation(); } }
  }
  function start(k = 0) {
    if (open) return; open = true; i = k; confirmX = false; confirmOff = false; if (!els) build();
    els.dims.concat([els.ring, els.arrow, els.card]).forEach(x => x.hidden = false);
    addEventListener('keydown', key, true); addEventListener('resize', onMove); addEventListener('scroll', onMove, true);
    if (reopen) reopen.hidden = true;
    els.card.classList.add('swap'); els.arrow.classList.add('swap');
    show(); setTimeout(() => { els.card.classList.remove('swap'); els.arrow.classList.remove('swap'); }, 60);
  }
  const onMove = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(place); };
  function finish() {
    open = false; confirmX = false; confirmOff = false; localStorage.removeItem(newKey); try { sessionStorage.setItem('jb-tour-seen', '1'); } catch {}
    if (els) els.dims.concat([els.ring, els.arrow, els.card]).forEach(x => x.hidden = true);
    removeEventListener('keydown', key, true); removeEventListener('resize', onMove); removeEventListener('scroll', onMove, true);
    if (reopen) reopen.hidden = false;
  }
  // 다시 보기 버튼: 타임라인 오른쪽 아래, 가로 스크롤 막대 바로 위
  let reopen = document.createElement('button'); reopen.className = 'btn sm guide-open'; reopen.type = 'button'; reopen.textContent = '안내 보기'; reopen.title = '화면 둘러보기 안내를 처음부터 봅니다';
  reopen.onclick = () => { try { localStorage.removeItem('jb-tour-off'); } catch {} start(0); };
  const hb = document.getElementById('hbar'), wrap = hb && hb.parentElement;
  if (wrap) { if (getComputedStyle(wrap).position === 'static') wrap.style.position = 'relative'; reopen.style.bottom = (hb.offsetHeight + 12) + 'px'; wrap.appendChild(reopen); }
  else { reopen.style.position = 'fixed'; reopen.style.bottom = '60px'; document.body.appendChild(reopen); }
  window.__tour = { start, finish, get step() { return i; }, get open() { return open; } };
  const off = localStorage.getItem('jb-tour-off');
  // 사이트에 새로 들어와 제작보드를 처음 열 때마다 (샘플이든 내 프로젝트든) · ‘다시 보지 않기’를 누른 뒤에는 ‘안내 보기’로만
  try { localStorage.removeItem('jb-tour-sample'); } catch {}
  let auto = true; try { auto = !sessionStorage.getItem('jb-tour-seen'); } catch {}
  const goAr = () => { if (w.P.arPick) return setTimeout(goAr, 300); start(0); }; // 새 프로젝트: 화면 비율을 고른 뒤에
  if (auto && !off) setTimeout(goAr, 600); else localStorage.removeItem(newKey);
})();

// 샘플(실무 작품) 내보내기 잠금 표시: 생성 패키지 · 프리미어 · 프로젝트 ZIP 단추
(function exportLock(n = 0) {
  const w = W(); if (!w || !w.P || !window.board || !window.board.exportLocked) { if (n < 600) setTimeout(() => exportLock(n + 1), 100); return; }
  const msg = window.board.exportLocked(); if (!msg) return;
  const LOCK = '<svg class="xlk" viewBox="0 0 12 14" width="11" height="12" aria-hidden="true"><rect x="1" y="6" width="10" height="7.5" rx="1.6" fill="currentColor"/><path d="M3.4 6V4.2a2.6 2.6 0 0 1 5.2 0V6" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>';
  const SEL = '#bExportAll,#bPremiere,#sOpen';
  const mark = () => document.querySelectorAll(SEL).forEach(b => { if (b.dataset.xlock) return; b.dataset.xlock = '1'; b.classList.add('xlocked'); b.title = msg; b.setAttribute('aria-disabled', 'true'); b.insertAdjacentHTML('afterbegin', LOCK); });
  mark(); new MutationObserver(mark).observe(document.body, { childList: true, subtree: true });
  document.addEventListener('click', e => { const b = e.target.closest && e.target.closest(SEL); if (!b) return; e.preventDefault(); e.stopImmediatePropagation(); w.toast(msg, 4500, 'err'); }, true);
  const st = document.createElement('style'); st.textContent = '.xlocked{opacity:.55;cursor:not-allowed}.xlocked .xlk{margin-right:5px;vertical-align:-1px}'; document.head.appendChild(st);
})();

// 프로젝트 목록: 저장하고 시작 화면으로
document.getElementById('bProjects').onclick = async () => {
  let draft = false; try { draft = await window.board.isDraft(); } catch {}
  if (draft) { // 저장 버튼을 누르지 않은 새 프로젝트는 목록에 없음
    if (await uiConfirm('저장하지 않으면 이 프로젝트는 목록에 남지 않고 사라집니다.', { title: '이 새 프로젝트를 저장할까요?', ok: '저장하고 목록으로', cancel: '저장하지 않고 버리기' })) { try { await W().saveNow('manual'); } catch {} }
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

// 유리 알약 고르기 (누르기 + 끌어서 미끄러지며 고르기): 오른쪽 탭 · 모니터 보기 · 타임라인 도구 · 파일 패널
(function gsegs(n = 0) {
  if (!window.glassSeg || !document.querySelector('.tabs .tab')) { if (n < 100) setTimeout(() => gsegs(n + 1), 100); return; }
  glassSeg(document.querySelector('.tabs'), '.tab');
  glassSeg(document.querySelector('.monctl'), '[data-mon]');
  glassSeg(document.querySelector('.tgroup.tools'), '[data-tool]');
  glassSeg(document.getElementById('themeSeg'), '[data-theme-set]');
})();
