// Clean look extras: numbers count up when they appear, and the sidebar can collapse to icons.
(function () {
  const root = document.documentElement, calm = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Count-up: tile numbers like 91, $42,500, 68% roll up from zero the first time they show
  const NUM = /^(\$?)([\d,]+(?:\.\d+)?)(%?)$/;
  function countUp(el) {
    if (el.dataset.counted) return; el.dataset.counted = '1';
    if (!root.classList.contains('clean') || calm()) return;
    const raw = el.firstChild && el.firstChild.nodeType === 3 ? el.firstChild.nodeValue.trim() : '';
    const m = raw.match(NUM); if (!m) return;
    const target = parseFloat(m[2].replace(/,/g, '')); if (!isFinite(target) || target === 0) return;
    const dec = (m[2].split('.')[1] || '').length, commas = m[2].includes(','), node = el.firstChild, t0 = performance.now(), dur = 900;
    const fmt = v => { const s = dec ? v.toFixed(dec) : String(Math.round(v)); return m[1] + (commas ? Number(s).toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec }) : s) + m[3]; };
    const step = now => { const p = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - p, 3); node.nodeValue = fmt(target * e); if (p < 1) requestAnimationFrame(step); else node.nodeValue = raw; };
    requestAnimationFrame(step);
  }
  const scan = n => { if (n.nodeType !== 1) return; (n.matches && n.matches('.mtile b, .kt b') ? [n] : []).concat([...n.querySelectorAll('.mtile b, .kt b')]).forEach(countUp); };
  new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(scan))).observe(document.body, { childList: true, subtree: true });

  // Sidebar collapse (computers, Clean look)
  try { if (localStorage.getItem('sbmin') === '1') root.classList.add('sbmin'); } catch (_) {}
  const b = document.createElement('button');
  b.type = 'button'; b.id = 'sbToggle'; b.setAttribute('aria-label', 'Collapse the side menu');
  b.innerHTML = '<svg viewBox="0 0 20 20" aria-hidden="true"><polyline points="12.5 5 7.5 10 12.5 15"/></svg>';
  b.onclick = () => { const on = root.classList.toggle('sbmin'); b.setAttribute('aria-label', on ? 'Expand the side menu' : 'Collapse the side menu'); try { localStorage.setItem('sbmin', on ? '1' : '0'); } catch (_) {} };
  const nav = document.getElementById('topnav'); if (nav && nav.parentNode) nav.parentNode.insertBefore(b, nav);
})();

// The "More" menu normally floats (it lives at the end of the page). In the Clean look on a computer it is shown
// inline in the sidebar, so move it back inside the sidebar there, and out again otherwise.
(function () {
  const root = document.documentElement, mq = window.matchMedia('(min-width: 1100px)');
  const place = () => {
    const menu = document.getElementById('navAdminMenu'), wrap = document.getElementById('navAdminWrap'); if (!menu || !wrap) return;
    const side = root.classList.contains('clean') && mq.matches, target = side ? wrap : document.body;
    if (menu.parentNode !== target) target.appendChild(menu);
    if (side) { menu.style.top = menu.style.left = menu.style.bottom = ''; }
  };
  place();
  if (mq.addEventListener) mq.addEventListener('change', place); else mq.addListener(place);
  new MutationObserver(place).observe(root, { attributes: true, attributeFilter: ['class'] });
})();

// Motion: cards that appear together rise in one after another, and switching pages blurs between them.
(function () {
  const root = document.documentElement, calm = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const CARDS = '.mtile, .hcard, .kt, .tcard, .lbcard, .table-wrap, .pcard, .ann, .mcard, .scard, .scard2, .scchart, .ytpanel';
  let batch = [], queued = false;
  const flush = () => {
    queued = false;
    batch.filter(el => el.isConnected).forEach((el, i) => { el.style.animationDelay = Math.min(i, 12) * 55 + 'ms'; });
    batch = [];
  };
  const collect = n => {
    if (n.nodeType !== 1 || !root.classList.contains('clean')) return;
    if (n.matches(CARDS)) batch.push(n);
    n.querySelectorAll(CARDS).forEach(el => batch.push(el));
    if (batch.length && !queued) { queued = true; requestAnimationFrame(flush); }
  };
  new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(collect))).observe(document.body, { childList: true, subtree: true });

  // Page switch: wrap the router in a view transition (Chrome, Edge, Safari 18+); other browsers just switch as before
  if (!document.startViewTransition || typeof route !== 'function') return;
  removeEventListener('hashchange', route);
  addEventListener('hashchange', () => {
    if (!root.classList.contains('clean') || calm() || document.hidden) return route();
    // The browser may skip or time out the animation (quick clicks, slow computers). The page still changes, so that isn't an error; one inside route() still is.
    try { const t = document.startViewTransition(() => { try { route(); } catch (e) { setTimeout(() => { throw e; }); } }); [t.ready, t.finished, t.updateCallbackDone].forEach(p => p && p.catch(() => {})); } catch (_) { route(); }
  });
})();
