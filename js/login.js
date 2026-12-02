// Sign-in screen motion: the rings orbit the card, lean toward the pointer, spin when dragged or when you type,
// and rush past the camera after a successful sign-in (core.js calls loginExit()). Loaded last; looks are in css/login.css.
(function () {
  const L = document.getElementById('login'); if (!L) return;
  const rings = [...L.querySelectorAll('.lg-ring')], card = document.getElementById('loginForm');
  const calm = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // a team line under the logo, changing every few seconds
  const tag = document.getElementById('lgTag');
  let lines = []; try { lines = TAGS.slice(); } catch (_) {}   // TAGS lives in core.js
  let ti = Math.floor(Math.random() * (lines.length || 1));
  if (tag && lines.length) {
    tag.textContent = lines[ti];
    setInterval(() => {
      if (L.hidden || calm()) return;
      tag.classList.add('swap');
      setTimeout(() => { ti = (ti + 1) % lines.length; tag.textContent = lines[ti]; tag.classList.remove('swap'); }, 400);
    }, 6000);
  }

  // each ring has its own resting speed (degrees per second) and direction
  const base = [7, -11, 15], ang = [0, 120, 240], vel = [0, 0, 0];
  let px = 0, py = 0, tx = 0, ty = 0, last = performance.now(), boost = 0;

  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (!L.hidden || L.classList.contains('lg-leaving')) {
      // ease the pointer lean
      px += (tx - px) * Math.min(1, dt * 5); py += (ty - py) * Math.min(1, dt * 5);
      L.style.setProperty('--px', px.toFixed(3)); L.style.setProperty('--py', py.toFixed(3));
      const lean = px * 18;   // rings turn a little toward the pointer
      for (let i = 0; i < 3; i++) {
        vel[i] *= Math.pow(0.12, dt);   // flicks slow down over about a second
        ang[i] += (base[i] * (1 + boost) + vel[i] * (i === 1 ? -1 : 1)) * dt;
        rings[i].style.transform = 'translateZ(0) rotate(' + (ang[i] + lean * (i + 1) * 0.5).toFixed(2) + 'deg)';
      }
      boost *= Math.pow(0.2, dt);
    }
    requestAnimationFrame(frame);
  }
  if (!calm()) requestAnimationFrame(frame);

  // lean toward the pointer
  L.addEventListener('pointermove', e => {
    tx = (e.clientX / innerWidth - 0.5) * 2; ty = (e.clientY / innerHeight - 0.5) * 2;
    if (drag) spinFrom(e);
  });
  L.addEventListener('pointerleave', () => { tx = ty = 0; });

  // drag anywhere outside the card to spin the rings
  let drag = null;
  const center = () => { const r = L.querySelector('.lg-rings').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
  function spinFrom(e) {
    const [cx, cy] = center(), a = Math.atan2(e.clientY - cy, e.clientX - cx) * 180 / Math.PI;
    let d = a - drag.a; if (d > 180) d -= 360; if (d < -180) d += 360;
    const t = performance.now(), sp = d / Math.max(0.016, (t - drag.t) / 1000);
    for (let i = 0; i < 3; i++) vel[i] = vel[i] * 0.5 + sp * (0.6 + i * 0.25) * 0.5;
    drag.a = a; drag.t = t;
  }
  L.addEventListener('pointerdown', e => {
    if (card.contains(e.target) || e.button) return;
    const [cx, cy] = center();
    drag = { a: Math.atan2(e.clientY - cy, e.clientX - cx) * 180 / Math.PI, t: performance.now() };
    L.classList.add('lg-dragging', 'lg-spun');
  });
  addEventListener('pointerup', () => { drag = null; L.classList.remove('lg-dragging'); });

  // typing gives the rings a little push; focusing a field makes them glow
  card.addEventListener('input', () => { boost = Math.min(boost + 1.4, 6); });
  card.addEventListener('focusin', () => L.classList.add('lg-focus'));
  card.addEventListener('focusout', () => L.classList.remove('lg-focus'));

  // wrong password: shake the card and jolt the rings backwards
  const err = document.getElementById('err');
  new MutationObserver(() => {
    if (!err.textContent.trim()) return;
    L.classList.remove('lg-shake'); void L.offsetWidth; L.classList.add('lg-shake');
    for (let i = 0; i < 3; i++) vel[i] = -160;
    const b = card.querySelector('button[type=submit]'); if (b) b.disabled = false;
  }).observe(err, { childList: true, characterData: true, subtree: true });
  card.addEventListener('submit', () => { const b = card.querySelector('button[type=submit]'); if (b) b.disabled = true; setTimeout(() => { b.disabled = false; }, 8000); });

  // signed in: rings spin up and rush past, the screen fades, and the portal settles in behind it
  window.loginExit = function () {
    const b = card.querySelector('button[type=submit]'); if (b) b.disabled = false;
    if (calm() || L.hidden) return;
    boost = 14;
    L.classList.add('lg-leaving');
    document.documentElement.classList.add('lg-reveal');
    setTimeout(() => {
      L.classList.remove('lg-leaving', 'lg-focus');
      if (b) b.disabled = false;
      card.style.removeProperty('opacity');
    }, 1600);
    setTimeout(() => document.documentElement.classList.remove('lg-reveal'), 2200);
  };
})();
