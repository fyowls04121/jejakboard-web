/* 유리 알약 고르기: 누르면 고르고, 누른 채 옆으로 끌면 미끄러지며 고름.
   고른 것 아래에 유리 알약(.gthumb)이 깔리고, 움직이는 동안은 볼록 렌즈(.glens)가 떠올라
   뒤의 글자·아이콘을 굴절시키며(가장자리가 휘고 가운데가 살짝 커 보임) 따라감.
   glassSeg(묶음 요소, '항목 선택자') — 고른 항목은 .on 또는 aria-pressed/aria-selected="true" */
(function () {
  const isOn = b => b.classList.contains('on') || b.getAttribute('aria-pressed') === 'true' || b.getAttribute('aria-selected') === 'true';
  const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.classList.contains('lite');

  /* ---------- 굴절 필터 (크기별로 한 번 만들고 같이 씀) ---------- */
  let defs = null; const maps = new Map();
  function refractFilter(w, h) {
    w = Math.max(8, Math.round(w)); h = Math.max(8, Math.round(h));
    const key = w + 'x' + h; if (maps.has(key)) return maps.get(key);
    if (!defs) {
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('width', '0'); svg.setAttribute('height', '0'); svg.setAttribute('aria-hidden', 'true');
      svg.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none';
      defs = document.createElementNS(svg.namespaceURI, 'defs'); svg.appendChild(defs); document.body.appendChild(svg);
    }
    // 알약(캡슐) 모양 렌즈의 휨 지도: 가장자리 얇은 띠에서만 안쪽을 끌어와 휘게 하고, 가운데는 0 (글자·아이콘은 그대로)
    const r = h / 2, rim = Math.max(4, Math.min(r * 0.7, 10)), cy = h / 2;
    const dx = new Float32Array(w * h), dy = new Float32Array(w * h); let m = 0.001;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const px = x + .5, py = y + .5;
      const qx = Math.max(r, Math.min(w - r, px)), vx = px - qx, vy = py - cy, len = Math.hypot(vx, vy) || 1e-6;
      const edge = r - len; let ox = 0, oy = 0;
      if (edge < rim) { const t = 1 - Math.max(0, edge) / rim, a = Math.pow(t, 2.2) * rim * 0.85; ox = -vx / len * a; oy = -vy / len * a; }
      const i = y * w + x; dx[i] = ox; dy[i] = oy; m = Math.max(m, Math.abs(ox), Math.abs(oy));
    }
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    const g = cv.getContext('2d'), im = g.createImageData(w, h);
    for (let i = 0; i < w * h; i++) { im.data[i * 4] = Math.round(128 + dx[i] / m * 127); im.data[i * 4 + 1] = Math.round(128 + dy[i] / m * 127); im.data[i * 4 + 2] = 128; im.data[i * 4 + 3] = 255; }
    g.putImageData(im, 0, 0);
    const id = 'gref-' + key, NS = 'http://www.w3.org/2000/svg';
    const f = document.createElementNS(NS, 'filter');
    f.setAttribute('id', id); f.setAttribute('x', '0'); f.setAttribute('y', '0'); f.setAttribute('width', w); f.setAttribute('height', h);
    f.setAttribute('filterUnits', 'userSpaceOnUse'); f.setAttribute('color-interpolation-filters', 'sRGB');
    const fi = document.createElementNS(NS, 'feImage');
    fi.setAttribute('href', cv.toDataURL()); fi.setAttribute('x', '0'); fi.setAttribute('y', '0'); fi.setAttribute('width', w); fi.setAttribute('height', h);
    fi.setAttribute('preserveAspectRatio', 'none'); fi.setAttribute('result', 'map');
    const dm = document.createElementNS(NS, 'feDisplacementMap');
    dm.setAttribute('in', 'SourceGraphic'); dm.setAttribute('in2', 'map'); dm.setAttribute('scale', (m * 2).toFixed(2));
    dm.setAttribute('xChannelSelector', 'R'); dm.setAttribute('yChannelSelector', 'G');
    f.append(fi, dm); defs.appendChild(f);
    maps.set(key, id); return id;
  }

  /* ---------- 렌즈 모양 (두 페이지 공통) ---------- */
  const st = document.createElement('style');
  st.textContent = `
:where(.gseg){position:relative}
.gseg .glens{position:absolute;z-index:3;left:0;top:0;border-radius:999px;pointer-events:none;opacity:0;
  background:radial-gradient(120% 80% at 30% 2%,rgba(255,255,255,.5),rgba(255,255,255,0) 46%),radial-gradient(90% 60% at 70% 108%,rgba(255,255,255,.3),rgba(255,255,255,0) 60%),rgba(255,255,255,.09);
  -webkit-backdrop-filter:blur(.5px) saturate(1.6) brightness(1.18) contrast(1.05);backdrop-filter:blur(.5px) saturate(1.6) brightness(1.18) contrast(1.05);
  box-shadow:inset 0 2px 1px rgba(255,255,255,.95),inset 0 -2px 3px rgba(255,255,255,.6),inset 0 0 0 1.5px rgba(255,255,255,.6),inset 0 0 0 3px rgba(0,0,0,.18),
    inset 12px 0 14px -10px rgba(255,255,255,.85),inset -12px 0 14px -10px rgba(255,255,255,.65),
    0 0 0 1px rgba(255,255,255,.45),0 0 0 2px rgba(0,0,0,.35),0 0 20px rgba(255,255,255,.28),0 18px 34px -12px rgba(0,0,0,.7),0 4px 10px rgba(0,0,0,.3);
  transition:transform 300ms cubic-bezier(.23,1,.32,1),opacity 220ms ease}
.gseg.sliding .glens,.gseg.moving .glens{opacity:1}
.gseg.sliding > .gthumb,.gseg.moving > .gthumb{opacity:0!important;transition-duration:300ms,300ms,300ms,140ms}
[data-theme="light"] .gseg .glens{background:radial-gradient(120% 80% at 30% 2%,rgba(255,255,255,.85),rgba(255,255,255,0) 46%),linear-gradient(180deg,rgba(255,255,255,0) 55%,rgba(150,158,168,.18)),rgba(214,219,225,.16);
  -webkit-backdrop-filter:blur(.5px) saturate(1.6) brightness(1.04) contrast(1.06);backdrop-filter:blur(.5px) saturate(1.6) brightness(1.04) contrast(1.06);
  box-shadow:inset 0 2px 1px #fff,inset 0 -3px 4px rgba(255,255,255,.95),inset 0 0 0 1.5px rgba(255,255,255,.9),inset 0 0 0 2.5px rgba(70,78,88,.22),
    inset 12px 0 14px -10px #fff,inset -12px 0 14px -10px rgba(255,255,255,.9),inset 0 -8px 12px -8px rgba(90,98,108,.22),
    0 0 0 1px rgba(40,46,54,.3),0 0 16px rgba(255,255,255,.9),0 20px 34px -12px rgba(20,24,30,.5),0 4px 10px rgba(20,24,30,.18)}
html.lite .gseg .glens{display:none}
@media (prefers-reduced-motion:reduce){.gseg .glens{display:none}.gseg.sliding > .gthumb,.gseg.moving > .gthumb{opacity:1!important}}`;
  document.head.appendChild(st);

  function glassSeg(root, sel) {
    if (!root || root.__gseg) return; root.__gseg = 1;
    root.classList.add('gseg');
    const th = document.createElement('span'); th.className = 'gthumb'; th.setAttribute('aria-hidden', 'true'); root.prepend(th);
    const ln = document.createElement('span'); ln.className = 'glens'; ln.setAttribute('aria-hidden', 'true'); root.appendChild(ln);
    const items = () => [...root.querySelectorAll(sel)].filter(b => b.offsetParent !== null);
    let drag = null, raf = 0, mvT = 0, lastEl = null;
    // 움직이는 동안 렌즈는 살짝 커져서 홈 밖으로 부풂 (크기는 바로 바꿔 굴절 지도와 늘 딱 맞춤 · 움직임만 부드럽게)
    const lens = (w, h, x, y, instant) => {
      const up = root.classList.contains('sliding') || root.classList.contains('moving');
      const W = Math.round(up ? w * 1.28 + h * .2 : w), H = Math.round(up ? h * 1.5 : h); // 끄는 동안 홈보다 훨씬 크게 부풂
      if (instant) ln.style.transition = 'none';
      ln.style.width = W + 'px'; ln.style.height = H + 'px';
      ln.style.transform = `translate(${x - (W - w) / 2}px,${y - (H - h) / 2}px)`;
      // 굴절(SVG 필터)은 무거워서 렌즈가 떠 있는 동안에만 붙임 — 가만히 있을 때 · 자동으로 넘어가는 탭(data-nolens) · 가벼운 모드에서는 안 붙임
      const f = up && !reduce() && !('nolens' in root.dataset) ? 'url(#' + refractFilter(W, H) + ') saturate(1.5) brightness(1.05)' : '';
      if (ln.__f !== f) { ln.__f = f; ln.style.backdropFilter = f; ln.style.webkitBackdropFilter = f; }
      if (instant) { void ln.offsetWidth; ln.style.transition = ''; }
    };
    const unmove = () => { root.classList.remove('moving'); const el = items().find(isOn); if (el) lens(el.offsetWidth, el.offsetHeight, el.offsetLeft, el.offsetTop); };
    const place = (el, instant) => {
      if (!el) { th.style.opacity = '0'; return; }
      const moved = lastEl && lastEl !== el && !instant; lastEl = el;
      if (instant) th.style.transition = 'none';
      th.style.opacity = '1'; th.style.width = el.offsetWidth + 'px'; th.style.height = el.offsetHeight + 'px';
      th.style.transform = `translate(${el.offsetLeft}px,${el.offsetTop}px)`;
      if (instant) { void th.offsetWidth; th.style.transition = ''; }
      // 눌러서 옮길 때도 렌즈가 떠올라 지나가고, 도착하면 가라앉음
      if (moved && !reduce()) { root.classList.add('moving'); clearTimeout(mvT); mvT = setTimeout(unmove, 340); }
      lens(el.offsetWidth, el.offsetHeight, el.offsetLeft, el.offsetTop, instant);
    };
    const sync = instant => { if (drag && drag.moved) return; cancelAnimationFrame(raf); raf = requestAnimationFrame(() => place(items().find(isOn), instant)); };
    new MutationObserver(() => sync()).observe(root, { subtree: true, attributes: true, attributeFilter: ['class', 'aria-pressed', 'aria-selected', 'hidden'] });
    if (window.ResizeObserver) new ResizeObserver(() => sync(true)).observe(root);
    const under = x => { const it = items(); if (!it.length) return null; let best = it[0], d = Infinity; for (const b of it) { const r = b.getBoundingClientRect(), c = (r.left + r.right) / 2, dd = Math.abs(x - c); if (dd < d) { d = dd; best = b; } } return best; };
    root.addEventListener('pointerdown', e => { const b = e.target.closest(sel); if (!b || e.button > 0 || b.disabled) return; drag = { id: e.pointerId, x0: e.clientX, last: items().find(isOn) || b, moved: false }; });
    root.addEventListener('pointermove', e => {
      if (!drag || e.pointerId !== drag.id) return;
      if (!drag.moved) { if (Math.abs(e.clientX - drag.x0) < 6) return; drag.moved = true; try { root.setPointerCapture(e.pointerId); } catch {} clearTimeout(mvT); root.classList.remove('moving'); root.classList.add('sliding'); }
      const b = under(e.clientX); if (!b) return;
      // 렌즈는 손가락을 따라 (양 끝 항목 밖으로는 안 나감)
      const it = items(), first = it[0], last = it[it.length - 1], rr = root.getBoundingClientRect();
      const w = b.offsetWidth, x = Math.max(first.offsetLeft, Math.min(last.offsetLeft + last.offsetWidth - w, e.clientX - rr.left - w / 2));
      th.style.transition = 'width 160ms ease,height 160ms ease,opacity 200ms ease'; ln.style.transition = 'opacity 200ms ease';
      th.style.width = w + 'px'; th.style.height = b.offsetHeight + 'px'; th.style.transform = `translate(${x}px,${b.offsetTop}px)`;
      lens(w, b.offsetHeight, x, b.offsetTop);
      if (b !== drag.last) { drag.last = b; lastEl = b; b.click(); }
    });
    const end = () => { if (!drag) return; const mv = drag.moved; drag = null; if (mv) { root.classList.remove('sliding'); th.style.transition = ''; ln.style.transition = ''; lastEl = null; root.__skip = true; setTimeout(() => { root.__skip = false; }, 0); } sync(); };
    root.addEventListener('pointerup', end); root.addEventListener('pointercancel', end); root.addEventListener('lostpointercapture', end);
    root.addEventListener('click', e => { if (root.__skip && e.isTrusted) { e.stopPropagation(); e.preventDefault(); } }, true);
    sync(true); setTimeout(() => sync(true), 300);
  }
  window.glassSeg = glassSeg;
})();
