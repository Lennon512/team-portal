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
    const dec = (m[2].split('.')[1] || '').length, commas = m[2].includes(','), node = el.firstChild, t0 = performance.now(), dur = 700;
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
