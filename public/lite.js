/* 가벼운 모드: 유리 흐림(backdrop-filter)은 그래픽 가속이 없으면 매우 느려서, 그런 브라우저에서는 흐림 없이 그림.
   ① 그래픽 가속이 꺼진 브라우저(소프트웨어 렌더러)면 바로 ② 아니면 처음 몇 초 동안 화면이 자주 밀리면 켜고 기억함 */
(function () {
  var R = document.documentElement, K = 'jb-lite';
  function on(save) { R.classList.add('lite'); if (save) try { localStorage.setItem(K, '1'); } catch (e) {} }
  try { if (localStorage.getItem(K) === '1') return on(); } catch (e) {}
  try {
    var c = document.createElement('canvas'), gl = c.getContext('webgl') || c.getContext('experimental-webgl');
    if (!gl) return on(true);
    var ext = gl.getExtension('WEBGL_debug_renderer_info'), name = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '';
    if (/swiftshader|llvmpipe|software|basic render/i.test(name)) return on(true);
  } catch (e) {}
  addEventListener('load', function () {
    setTimeout(function () {
      if (document.hidden) return;
      var n = 0, slow = 0, last = 0, t0 = 0;
      function f(t) {
        if (document.hidden) return;
        if (last) { n++; if (t - last > 34) slow++; } else t0 = t; last = t;
        if (t - t0 < 2500) requestAnimationFrame(f); else if (n > 20 && slow / n > 0.25) on(true);
      }
      requestAnimationFrame(f);
    }, 600);
  });
})();
