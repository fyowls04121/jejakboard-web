/* 유리 알약 고르기: 누르면 고르고, 누른 채 옆으로 끌면 미끄러지며 고름.
   고른 것 아래에 유리 알약(.gthumb)이 깔리고, 끄는 동안은 손가락을 따라 움직임.
   glassSeg(묶음 요소, '항목 선택자') — 고른 항목은 .on 또는 aria-pressed/aria-selected="true" */
(function () {
  const isOn = b => b.classList.contains('on') || b.getAttribute('aria-pressed') === 'true' || b.getAttribute('aria-selected') === 'true';
  function glassSeg(root, sel) {
    if (!root || root.__gseg) return; root.__gseg = 1;
    root.classList.add('gseg');
    const th = document.createElement('span'); th.className = 'gthumb'; th.setAttribute('aria-hidden', 'true'); root.prepend(th);
    const items = () => [...root.querySelectorAll(sel)].filter(b => b.offsetParent !== null);
    let drag = null, raf = 0;
    const place = (el, instant) => {
      if (!el) { th.style.opacity = '0'; return; }
      if (instant) th.style.transition = 'none';
      th.style.opacity = '1'; th.style.width = el.offsetWidth + 'px'; th.style.height = el.offsetHeight + 'px';
      th.style.transform = `translate(${el.offsetLeft}px,${el.offsetTop}px)`;
      if (instant) { void th.offsetWidth; th.style.transition = ''; }
    };
    const sync = instant => { if (drag && drag.moved) return; cancelAnimationFrame(raf); raf = requestAnimationFrame(() => place(items().find(isOn), instant)); };
    new MutationObserver(() => sync()).observe(root, { subtree: true, attributes: true, attributeFilter: ['class', 'aria-pressed', 'aria-selected', 'hidden'] });
    if (window.ResizeObserver) new ResizeObserver(() => sync(true)).observe(root);
    const under = x => { const it = items(); if (!it.length) return null; let best = it[0], d = Infinity; for (const b of it) { const r = b.getBoundingClientRect(), c = (r.left + r.right) / 2, dd = Math.abs(x - c); if (dd < d) { d = dd; best = b; } } return best; };
    root.addEventListener('pointerdown', e => { const b = e.target.closest(sel); if (!b || e.button > 0 || b.disabled) return; drag = { id: e.pointerId, x0: e.clientX, last: items().find(isOn) || b, moved: false }; });
    root.addEventListener('pointermove', e => {
      if (!drag || e.pointerId !== drag.id) return;
      if (!drag.moved) { if (Math.abs(e.clientX - drag.x0) < 6) return; drag.moved = true; try { root.setPointerCapture(e.pointerId); } catch {} root.classList.add('sliding'); }
      const b = under(e.clientX); if (!b) return;
      // 알약은 손가락을 따라 (양 끝 항목 밖으로는 안 나감)
      const it = items(), first = it[0], last = it[it.length - 1], rr = root.getBoundingClientRect();
      const w = b.offsetWidth, x = Math.max(first.offsetLeft, Math.min(last.offsetLeft + last.offsetWidth - w, e.clientX - rr.left - w / 2));
      th.style.transition = 'width 160ms ease'; th.style.width = w + 'px'; th.style.transform = `translate(${x}px,${b.offsetTop}px)`;
      if (b !== drag.last) { drag.last = b; b.click(); }
    });
    const end = () => { if (!drag) return; const mv = drag.moved; drag = null; if (mv) { root.classList.remove('sliding'); th.style.transition = ''; root.__skip = true; setTimeout(() => { root.__skip = false; }, 0); } sync(); };
    root.addEventListener('pointerup', end); root.addEventListener('pointercancel', end); root.addEventListener('lostpointercapture', end);
    root.addEventListener('click', e => { if (root.__skip && e.isTrusted) { e.stopPropagation(); e.preventDefault(); } }, true);
    sync(true); setTimeout(() => sync(true), 300);
  }
  window.glassSeg = glassSeg;
})();
