// ---------- My page in the new portal view (js/newview.js) ----------
// One Today list with only what needs doing, then yesterday, coming up and announcements. The loaders in js/mypage.js and
// js/myperf.js still do the counting; they leave their numbers in NH. Everyone else keeps the regular home page.
const NH = { leads: null, yt: null, reach: null, book: null, open: false };
const nhNames = L => L.length < 3 ? L.join(' and ') : `${L[0]}, ${L[1]} and ${L.length - 2} more`;

// Practitioners and sales: who to reach out to. Studio leads: their studio's members
async function nhLoad() {
  if (!NP.on || ME.role === 'owner' || !canPage('members')) return;
  try {
    if (ME.role !== 'staff') mem.studio = ME.location_id;
    await loadMem();
    if (NP.secs[0] === 'sales') { const all = spAll().filter(x => !x.b.stopped), own = spTeam().some(p => p.id === ME.id); NH.reach = { n: Object.values(spToday(own ? all.filter(x => x.owner === ME.id) : all)).reduce((a, L) => a + L.length, 0), sales: true }; }
    else {
      const all = mbAll(), mine = all.filter(x => ME.role === 'staff' ? x.owner === ME.id : x.owner), need = all.filter(x => !x.owner && !x.off), n = (L, k) => L.filter(x => x.tags.includes(k)).length;
      if (ME.role === 'staff') NH.reach = { n: mine.filter(x => x.p >= 4).length, of: mine.length };
      NH.book = { risk: n(mine, 'risk'), retest: n(mine, 'retest'), renew: n(mine, 'renew'), need: need.length, needRisk: n(need, 'risk') };
    }
  } catch (e) { console.warn('New home:', e); }
  nhDraw();
}

// [number, what to do, detail, where it goes, urgent]
function nhRows() {
  const R = [], s = (n, one, many) => n === 1 ? one : many, H = home, B = NH.book, L = NH.leads, Y = NH.yt, lead = ME.role !== 'staff', own = ME.role === 'owner';
  if (L && L.none) R.push([L.none, `new ${s(L.none, 'lead', 'leads')} to contact`, `of ${L.n} in the last 7 days`, 'leads', 1]);
  if (NH.reach && NH.reach.sales && NH.reach.n) R.push([NH.reach.n, `${s(NH.reach.n, 'person', 'people')} to reach out to`, 'from your sales pipeline', 'leads']);
  if (NH.reach && !NH.reach.sales && NH.reach.n) R.push([NH.reach.n, `${s(NH.reach.n, 'member', 'members')} to reach out to first`, `of your ${NH.reach.of}`, 'mine']);
  if (B && lead && B.risk) R.push([B.risk, `${s(B.risk, 'member', 'members')} at risk`, 'not in for 2 weeks, nothing booked', 'risk', 1]);
  if (B && B.renew) R.push([B.renew, `${s(B.renew, 'renewal', 'renewals')} to talk to`, 'low or out of credits', 'renew']);
  if (B && B.retest) R.push([B.retest, `${s(B.retest, 'member needs', 'members need')} a retest`, 'next time they’re in', 'retest']);
  if (B && lead && B.need) R.push([B.need, `${s(B.need, 'member needs', 'members need')} an owner`, B.needRisk ? `${B.needRisk} of them at risk` : 'give them to a practitioner', 'need']);
  if (own) { const mc = memberCounts(); if (mc && mc.notBooked) R.push([mc.notBooked, `${s(mc.notBooked, 'member', 'members')} to rebook`, mc.anyInv && mc.toCall ? `all studios, ${mc.toCall} billing within a week` : 'all studios', 'nobook']); }
  if (H.pendIds && H.pendIds.length && own) R.push([H.pendIds.length, `time off ${s(H.pendIds.length, 'request', 'requests')} to approve`, '', '#calendar', 1]);
  if (lead && !own && H.team && H.team.length) {
    const t = H.team.reduce((a, x) => a + x.s.assigned, 0), d = H.team.reduce((a, x) => a + Math.min(x.s.done_today || 0, x.s.assigned), 0), going = H.team.filter(x => (x.s.done_today || 0) < x.s.assigned).map(x => x.p.full_name.split(' ')[0]);
    if (t > d) R.push([t - d, `team ${s(t - d, 'task', 'tasks')} left today`, nhNames(going), '#tasks']);
  }
  if (Y && Y.me) R.push([Y.me, `${s(Y.me, 'task', 'tasks')} you didn’t check off yesterday`, 'nothing was checked', '#tasks', 1]);
  if (Y && Y.others.length) R.push([Y.others.length, `didn’t start yesterday’s checklist`, nhNames(Y.others), '#tasks']);
  if (lead && !own && canPage('supplies')) { const N = (H.sup || []).filter(r => r.status === 'needed'); if (N.length) R.push([N.length, `supply ${s(N.length, 'request', 'requests')}`, nhNames(N.map(r => (r.supply_items && r.supply_items.name) || 'Item')), '#supplies']); }
  if (lead) { const st = (H.meta || []).map(m => daysAgo(m.as_of)).filter(n => n > 7); if (st.length) R.push([Math.max(...st), 'days since the ClubReady numbers updated', 'press Update from ClubReady', '#members', 1]); }
  return R;
}
const NH_CAP = 8;
function nhToday() {
  const R = nhRows(), show = NH.open ? R : R.slice(0, NH_CAP);
  return `<h3>Today</h3>` + (R.length ? show.map(([n, t, d, go, hot]) => `<button type="button" class="nh-row${hot ? ' hot' : ''}" data-nh="${go}"><b>${n}</b><span>${esc(t)}${d ? `<small>${esc(d)}</small>` : ''}</span><i aria-hidden="true">›</i></button>`).join('') +
    (R.length > NH_CAP ? `<button type="button" class="linkish nh-more" data-nhmore="1">${NH.open ? 'Show fewer' : `Show ${R.length - NH_CAP} more`}</button>` : '') : '<p class="nh-clear">✓ You’re all caught up.</p>');
}
function nhDraw() {
  if (!NP.on) return; const el = $('nhToday'); if (el) el.innerHTML = nhToday();
  $('nhDate').textContent = new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }) + (ME.role === 'owner' ? ' • All studios' : ME.location_id ? ' • ' + studio(ME.location_id) : '');
}
// The grades sit beside the greeting, and the date goes under it
function nhSetup() { if (!NP.on || $('nhDate')) return; const h = document.querySelector('.hero-in'), d = document.createElement('p'); d.id = 'nhDate'; $('hello').after(d); h.append($('grTile')); nhDraw(); }

$('myCards').addEventListener('click', e => {
  if (e.target.closest('[data-nhmore]')) { NH.open = !NH.open; return nhDraw(); }
  const b = e.target.closest('[data-nh]'); if (!b) return; const k = b.dataset.nh;
  if (k[0] === '#') { location.hash = k; return; }
  mem.find = ''; $('memFind').value = '';
  if (k === 'leads') { mem.sec = 'sales'; spReset(); mem.g = ME.role === 'owner' ? 'st' : 'today'; }
  else { mem.sec = 'mine'; mem.g = k === 'need' ? 'need' : 'my'; MB.f = ['risk', 'renew', 'retest', 'nobook'].includes(k) ? k : ''; MB.label = ''; if (ME.role !== 'staff') MB.who = 'all'; }
  location.hash = '#members';
});

// Announcements: a button above Slack that lights up when there's one you haven't read, and a pop-up to read them.
// What you've read is remembered per person in this browser
const NA = { live: [], later: [], own: false, when: () => '' };
const naKey = () => 'annSeen:' + ME.id;
const naSeen = () => { try { return new Set(JSON.parse(localStorage.getItem(naKey()) || '[]')); } catch (_) { return new Set(); } };
const naNew = () => { const s = naSeen(); return NA.live.filter(r => !s.has(r.id)); };
function naDraw() {
  const b = $('annBtn'); if (!b) return; const n = naNew().length; b.classList.toggle('new', n > 0);
  b.innerHTML = `<svg viewBox="0 0 20 20" width="17" height="17" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8.2v3.6h2.6L12.5 15V5L5.6 8.2H3Z"/><path d="M6.4 12.2l.9 3.6h1.9l-.8-2.9"/><path d="M15 7.6a3.4 3.4 0 0 1 0 4.8"/></svg>${n ? `<span>${n}<em> new</em></span>` : ''}`;
  b.title = n ? `${n} new announcement${n === 1 ? '' : 's'}` : 'Announcements'; b.setAttribute('aria-label', b.title);
}
function naOpen() {
  const fresh = new Set(naNew().map(r => r.id));
  const row = (r, soon) => `<details class="nh-ann" ${fresh.has(r.id) || NA.live.length === 1 ? 'open' : ''}><summary><span aria-hidden="true">${(ANN_KINDS[r.kind] || ANN_KINDS.news)[0]}</span><b>${esc(r.title)}${fresh.has(r.id) ? ' <em class="na-new">New</em>' : ''}</b><small>${NA.when(r, soon)}</small></summary>
    <div class="nh-annb">${r.body ? annText(r.body) : ''}${r.link ? `<a class="na-link" href="${esc(r.link)}" target="_blank" rel="noopener">${esc(r.link_label || 'Learn more')} →</a>` : ''}${NA.own ? ` <button type="button" class="quiet sm" data-naedit="${r.id}">Edit</button>` : ''}</div></details>`;
  $('dlgBody').innerHTML = `<div class="nh-annh"><h2>Announcements</h2>${NA.own ? '<button type="button" class="quiet sm" data-naedit="">+ Post</button>' : ''}</div>${NA.live.map(r => row(r)).join('') || '<p class="lead">No announcements right now.</p>'}${NA.later.length ? `<h3 class="sub">Scheduled</h3>${NA.later.map(r => row(r, true)).join('')}` : ''}<div class="acts"><button class="quiet" data-act="close">Close</button></div>`;
  $('dlg').classList.remove('wide'); if (!$('dlg').open) $('dlg').showModal();
  try { localStorage.setItem(naKey(), JSON.stringify(NA.live.map(r => r.id))); } catch (_) {}
  naDraw();
}
$('dlgBody').addEventListener('click', e => { const b = e.target.closest('[data-naedit]'); if (b && ME.role === 'owner') annForm(b.dataset.naedit || null); });
function naSetup() {
  if (!NP.on || $('annBtn')) return; const b = document.createElement('button'); b.type = 'button'; b.id = 'annBtn'; b.className = 'hicon'; b.onclick = naOpen;
  document.querySelector('.who').prepend(b); naDraw(); loadAnnouncements();   // also when they start on another page
}
