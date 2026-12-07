/* 유리 알약 고르기: 누르면 고르고, 누른 채 옆으로 끌면 미끄러지며 고름.
   고른 것 아래에 유리 알약(.gthumb)이 깔리고, 움직이는 동안은 볼록 렌즈(.glens)가 떠올라
   뒤의 글자·아이콘을 굴절시키며(가장자리가 휘고 가운데가 살짝 커 보임) 따라감.
   glassSeg(묶음 요소, '항목 선택자') — 고른 항목은 .on 또는 aria-pressed/aria-selected="true" */
(function () {
  const isOn = b => b.classList.contains('on') || b.getAttribute('aria-pressed') === 'true' || b.getAttribute('aria-selected') === 'true';
  const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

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
    // 알약(캡슐) 모양 렌즈의 휨 지도: 가장자리 띠에서 안쪽을 끌어오고, 전체를 가운데로 살짝 모아 확대
    const r = h / 2, bez = Math.min(r * 0.9, 18), cx = w / 2, cy = h / 2, mag = 0.08;
    const dx = new Float32Array(w * h), dy = new Float32Array(w * h); let m = 0.001;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const px = x + .5, py = y + .5;
      const qx = Math.max(r, Math.min(w - r, px)), vx = px - qx, vy = py - cy, len = Math.hypot(vx, vy) || 1e-6;
      const edge = r - len; let ox = -(px - cx) * mag, oy = -(py - cy) * mag;
      if (edge < bez && edge > -1) { const t = 1 - Math.max(0, edge) / bez, a = t * t * bez * 0.75; ox -= vx / len * a; oy -= vy / len * a; }
      const i = y * w + x; dx[i] = ox; dy[i] = oy; m = Math.max(m, Math.abs(ox), Math.abs(oy));
    }
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    const g = cv.getContext('2d'), im = g.createImageData(w, h);
    for (let i = 0; i < w * h; i++) { im.data[i * 4] = 128 + dx[i] / m * 127; im.data[i * 4 + 1] = 128 + dy[i] / m * 127; im.data[i * 4 + 2] = 128; im.data[i * 4 + 3] = 255; }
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
  background:radial-gradient(120% 90% at 28% 0%,rgba(255,255,255,.34),rgba(255,255,255,0) 52%),rgba(255,255,255,.04);
  -webkit-backdrop-filter:blur(.6px) saturate(1.6) brightness(1.06);backdrop-filter:blur(.6px) saturate(1.6) brightness(1.06);
  box-shadow:inset 0 1.5px 1px rgba(255,255,255,.9),inset 0 -1.5px 2px rgba(255,255,255,.45),inset 0 0 0 1px rgba(255,255,255,.4),
    inset 6px 0 10px -8px rgba(255,255,255,.7),inset -6px 0 10px -8px rgba(255,255,255,.5),
    0 10px 24px -10px rgba(16,24,32,.45),0 2px 6px rgba(16,24,32,.12);
  transition:transform 300ms cubic-bezier(.23,1,.32,1),width 300ms cubic-bezier(.23,1,.32,1),height 300ms cubic-bezier(.23,1,.32,1),opacity 220ms ease}
.gseg.sliding .glens,.gseg.moving .glens{opacity:1}
.gseg.sliding > .gthumb,.gseg.moving > .gthumb{opacity:0!important;transition-duration:300ms,300ms,300ms,140ms}
[data-theme="light"] .gseg .glens{background:radial-gradient(120% 90% at 28% 0%,rgba(255,255,255,.5),rgba(255,255,255,0) 50%),rgba(255,255,255,.05);
  box-shadow:inset 0 1.5px 1px #fff,inset 0 -1.5px 2px rgba(255,255,255,.8),inset 0 0 0 1px rgba(53,75,96,.14),
    inset 6px 0 10px -8px #fff,0 12px 26px -10px rgba(16,24,32,.38),0 2px 6px rgba(16,24,32,.12)}
@media (prefers-reduced-motion:reduce){.gseg .glens{display:none}.gseg.sliding > .gthumb,.gseg.moving > .gthumb{opacity:1!important}}`;
  document.head.appendChild(st);

  function glassSeg(root, sel) {
    if (!root || root.__gseg) return; root.__gseg = 1;
    root.classList.add('gseg');
    const th = document.createElement('span'); th.className = 'gthumb'; th.setAttribute('aria-hidden', 'true'); root.prepend(th);
    const ln = document.createElement('span'); ln.className = 'glens'; ln.setAttribute('aria-hidden', 'true'); root.appendChild(ln);
    const items = () => [...root.querySelectorAll(sel)].filter(b => b.offsetParent !== null);
    let drag = null, raf = 0, mvT = 0, lastEl = null;
    // 움직이는 동안 렌즈는 22% 커져서 홈 밖으로 살짝 부풂 (크기를 직접 키워 굴절 지도와 딱 맞춤)
    const lens = (w, h, x, y, instant) => {
      const g = root.classList.contains('sliding') || root.classList.contains('moving') ? 1.22 : 1;
      const W = Math.round(w * g), H = Math.round(h * g);
      if (instant) ln.style.transition = 'none';
      ln.style.width = W + 'px'; ln.style.height = H + 'px';
      ln.style.transform = `translate(${x - (W - w) / 2}px,${y - (H - h) / 2}px)`;
      if (!reduce()) { const f = 'url(#' + refractFilter(W, H) + ') saturate(1.5) brightness(1.05)'; if (ln.__f !== f) { ln.__f = f; ln.style.backdropFilter = f; } }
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
      for (const el of [th, ln]) el.style.transition = 'width 160ms ease,height 160ms ease,opacity 200ms ease';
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
