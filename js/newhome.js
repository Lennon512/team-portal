// ---------- My page in the new portal view (js/newview.js) ----------
// The month's goal, yesterday with the grades, coming up, and a short row of what needs doing. The loaders in js/mypage.js and
// js/myperf.js still do the counting; they leave their numbers in NH. Everyone else keeps the regular home page.
const NH = { leads: null, yt: null, reach: null, book: null, goal: null };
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
  if (B && lead && B.need) R.push([B.need, `${s(B.need, 'member needs', 'members need')} an owner`, B.needRisk ? `${B.needRisk} of them at risk` : 'give them to a practitioner', 'need']);
  if (B && B.renew) R.push([B.renew, `${s(B.renew, 'renewal', 'renewals')} to talk to`, 'low or out of credits', 'renew']);
  if (B && B.retest) R.push([B.retest, `${s(B.retest, 'member needs', 'members need')} a retest`, 'next time they’re in', 'retest']);
  if (own) { const mc = memberCounts(); if (mc && mc.notBooked) R.push([mc.notBooked, `${s(mc.notBooked, 'member', 'members')} to rebook`, mc.anyInv && mc.toCall ? `all studios, ${mc.toCall} billing within a week` : 'all studios', 'nobook']); }
  if (lead && !own && H.team && H.team.length) {
    const t = H.team.reduce((a, x) => a + x.s.assigned, 0), d = H.team.reduce((a, x) => a + Math.min(x.s.done_today || 0, x.s.assigned), 0), going = H.team.filter(x => (x.s.done_today || 0) < x.s.assigned).map(x => x.p.full_name.split(' ')[0]);
    if (t > d) R.push([t - d, `team ${s(t - d, 'task', 'tasks')} left today`, nhNames(going), '#tasks']);
  }
  if (Y && Y.me) R.push([Y.me, `${s(Y.me, 'task', 'tasks')} missed yesterday`, 'nothing was checked', '#tasks', 1]);
  if (lead && !own && canPage('supplies')) { const N = (H.sup || []).filter(r => r.status === 'needed'); if (N.length) R.push([N.length, `supply ${s(N.length, 'request', 'requests')}`, nhNames(N.map(r => (r.supply_items && r.supply_items.name) || 'Item')), '#supplies']); }
  if (lead) { const st = (H.meta || []).map(m => daysAgo(m.as_of)).filter(n => n > 7); if (st.length) R.unshift([Math.max(...st), 'days since the ClubReady numbers updated', 'press Update from ClubReady', '#members', 1]); }
  return R;
}
// What needs doing: at most four small buttons, most important first
function nhNeeds() { const R = nhRows().slice(0, 4); return R.length ? `<span class="nh-nl">Needs you</span>${R.map(([n, t, d, go, hot]) => `<button type="button" class="nh-chip${hot ? ' hot' : ''}" data-nh="${go}"${d ? ` title="${esc(d)}"` : ''}><b>${n}</b>${esc(t)}</button>`).join('')}` : ''; }

// The month's goal: earned so far, invoices still due and sales at the usual pace. Same math as Hit the goal (js/goalplan.js)
async function nhGoalLoad() {
  if (!NP.on || !canPage('dpr') || (NH.goal && NH.goalFor === ME.id + todayStr())) return;
  try {
    if (!GP.closed) { const c = await db.from('studio_info').select('location_id').eq('temp_closed', true); GP.closed = new Set((c.data || []).map(r => r.location_id)); }
    const L = ME.role === 'owner' ? gpStudios() : locs.filter(l => l.id === ME.location_id);
    NH.goal = (await Promise.all(L.map(l => gpFetch(l.id)))).map((D, i) => ({ l: L[i], end: D.me, p: gpProj(D) })).filter(x => x.p.goal > 0); NH.goalFor = ME.id + todayStr();
  } catch (e) { console.warn('Home goal:', e); }
  nhDraw();
}
const nhCls = (v, g) => { const r = Math.round(v / g * 100); return r >= 100 ? 'ng' : r >= 90 ? 'nn' : 'nb'; };
const nhBar = p => { const t = Math.max(p.goal, p.proj), w = v => (Math.max(0, v) / t * 100).toFixed(1) + '%'; return `<div class="nh-bar ${nhCls(p.proj, p.goal)}" role="img" aria-label="${gpMoney(p.net)} earned of ${gpMoney(p.goal)}, projected to finish at ${gpMoney(p.proj)}"><i style="width:${w(p.net)}"></i><i class="inv" style="width:${w(p.inv)}"></i><i class="pace" style="width:${w(p.sales)}"></i>${p.proj > p.goal * 1.005 ? `<u style="left:${w(p.goal)}"></u>` : ''}</div>`; };
function nhGoal() {
  const G = NH.goal; if (!G || !G.length) return '';
  const sum = k => G.reduce((n, x) => n + (x.p[k] || 0), 0), p = { net: sum('net'), inv: sum('inv'), sales: sum('sales'), goal: sum('goal'), proj: sum('proj') }, mo = new Date(G[0].end + 'T00:00').toLocaleDateString('en-US', { month: 'long' }), left = Math.max(...G.map(x => x.p.left)), short = p.goal - p.proj;
  return `<div class="nh-gt"><div><h3>${mo} goal</h3><p class="nh-big">${gpMoney(p.net)} <span>of ${gpMoney(p.goal)}</span></p></div><div class="nh-pr"><b class="${nhCls(p.proj, p.goal)}">${gpMoney(p.proj)}</b><span>projected finish, ${short > 0 ? `${gpMoney(short)} short` : `${gpMoney(-short)} over`}</span></div></div>
    ${nhBar(p)}<div class="nh-key"><span><i></i>Earned</span>${p.inv >= 1 ? `<span><i class="inv"></i>Invoices due ${gpMoney(p.inv)}</span>` : ''}${p.sales >= 1 ? `<span><i class="pace"></i>Sales at your usual pace ${gpMoney(p.sales)}</span>` : ''}<span class="nh-left">${left} open day${left === 1 ? '' : 's'} left</span></div>
    ${G.length > 1 ? `<div class="nh-gs">${G.map(x => `<button type="button" data-nhgoal="${x.l.id}"><span>${esc(x.l.name)}</span>${nhBar(x.p)}<b class="${nhCls(x.p.proj, x.p.goal)}">${Math.round(x.p.proj / x.p.goal * 100)}%</b></button>`).join('')}</div>` : ''}
    <button type="button" class="linkish nh-more" data-nhgoal="${G.length > 1 ? '' : G[0].l.id}">Hit the goal →</button>`;
}
function nhGrades() {
  return (mpHome.gr || []).map(g => { const c = g.n === null ? '' : mpLetter(g.n).toLowerCase(), L = 2 * Math.PI * 40;
    return `<a class="nh-ring ${c}" href="#myperf" data-gr="${g.who}" data-grs="${g.sid}" data-grr="${g.range}" title="${esc(g.sub)}"><span><svg viewBox="0 0 96 96" aria-hidden="true"><circle cx="48" cy="48" r="40"/>${g.n ? `<circle class="v" cx="48" cy="48" r="40" stroke-dasharray="${L * Math.min(g.n, 100) / 100} ${L}"/>` : ''}</svg><b>${g.n === null ? '–' : mpLetter(g.n)}</b></span><small>${esc(g.label)}</small><em>${g.n === null ? 'no hours yet' : g.n + '%'}</em></a>`; }).join('');
}
// Managers and owners: the team's daily tasks as a third bar in Yesterday, and who worked but didn't start theirs
function nhTasks() {
  const c = document.querySelector('#ydCard .ydcard'), old = $('nhTk'), T = NH.yt && NH.yt.team; if (old) old.remove(); if (!c || !T || !T.length) return;
  const n = T.reduce((a, x) => a + x.n, 0), d = T.reduce((a, x) => a + x.d, 0), none = T.filter(x => !x.d).sort((a, b) => a.name.localeCompare(b.name)), first = x => esc(x.name.split(' ')[0]);
  const el = document.createElement('div'); el.id = 'nhTk'; el.className = 'ydsec';
  el.innerHTML = `<div class="ydlab"><span>Team tasks</span><b>${d} <span class="muted">of ${n}</span></b></div><div class="ydbar" role="img" aria-label="${d} of ${n} daily tasks done"><i class="${d >= n ? 'ydok' : 'ydunder'}" style="width:${Math.round(d / n * 100)}%"></i></div>
    <div class="ydkey"><span>${none.length ? `<b class="nb">${none.length} didn’t start</b>: ${none.slice(0, 4).map(x => `<a href="#tasks/${x.id}">${first(x)}</a>`).join(', ')}${none.length > 4 ? ` and ${none.length - 4} more` : ''}` : d >= n ? 'Everyone finished ✓' : 'Everyone started ✓'}</span></div>`;
  c.insertBefore(el, c.querySelector('.ydstudios, .hlinks, .hlink'));
}
function nhDraw() {
  if (!NP.on) return; const put = (id, h) => { const el = $(id); if (el) { el.innerHTML = h; el.hidden = !h; } };
  put('nhGoal', nhGoal()); put('nhNeeds', nhNeeds()); put('nhGr', nhGrades()); nhTasks();
  $('nhDate').textContent = new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }) + (ME.role === 'owner' ? ' • All studios' : ME.location_id ? ' • ' + studio(ME.location_id) : '');
}
// The page: goal across the top, then yesterday beside coming up
const nhPage = (mid, right) => `<div class="hcard" id="nhGoal" hidden></div><div id="nhNeeds" hidden></div><div class="hcol"><div class="hcard nh-perf"><div id="nhGr"></div><div id="ydCard">${window.YD_HTML || ''}</div></div></div><div class="hcol">${right}</div>${mid ? `<div class="nh-mid">${mid}</div>` : ''}`;
function nhSetup() { if (!NP.on) return; if (!$('nhDate')) { const d = document.createElement('p'); d.id = 'nhDate'; $('hello').after(d); } nhDraw(); nhGoalLoad(); }

$('myCards').addEventListener('click', e => {
  const gl = e.target.closest('[data-nhgoal]'); if (gl) { if (gl.dataset.nhgoal) { DL.mine = gl.dataset.nhgoal; GP.studio = locs.find(l => String(l.id) === gl.dataset.nhgoal).id; } $('repTabs').querySelector('[data-t="projection"]').click(); return; }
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
