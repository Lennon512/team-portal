// ---------- My page ----------
// Home: greeting, a "needs your attention" row, then tasks / time off / coming up.
let home = {};

async function loadHome() {
  loadAnnouncements();   // separate so a slow or missing table never holds up the rest
  loadYesterdayTasks();   // also separate: who worked yesterday but didn't start their checklist
  loadNewLeads();   // and the new-leads tile
  nhSetup(); nhLoad();   // new portal preview only (js/newhome.js)
  loadHomeGrade();   // and the grade box (js/myperf.js)
  loadYesterdayCard();   // and your own yesterday summary (hours, stretching, contacts, tasks)
  const now = new Date(), td = todayStr(), mo = ymd(new Date(now.getFullYear(), now.getMonth(), 1)), in14 = ymd(new Date(now.getTime() + 14 * DAY)), in30 = ymd(new Date(now.getTime() + 30 * DAY));
  const lead = ME.role !== 'staff', loc = ME.role === 'owner' ? null : ME.location_id;
  const byLoc = q => loc ? q.eq('studio_id', loc) : q;
  const mgr = isMgrHome(), supOk = ME.role === 'owner' || (mgr && canPage('supplies'));
  const [ov, mine, ev, offs2, pend, sup, sitems, scounts, sthr, dprr, dir, pp, tpl, chk, msnap, nsnap, meta] = await Promise.all([
    db.rpc('task_scores', { p_month: mo, p_day: td, p_today: td }).then(r => r.error ? db.rpc('task_overview', { p_month: mo, p_today: td }) : r),
    db.from('time_off_requests').select('id,start_date,end_date,status').eq('user_id', ME.id).gte('end_date', td).in('status', ['pending', 'approved']).order('start_date').limit(3),
    db.from('events').select('*').or(`ends_on.gte.${td},event_date.gte.${td}`).lte('event_date', in30).order('event_date').limit(60),
    db.from('time_off_calendar').select('*').gte('end_date', td).lte('start_date', in30).order('start_date'),
    lead ? db.from('time_off_requests').select('*').eq('status', 'pending') : null,
    supOk ? byLoc(db.from('supply_requests').select('*, supply_items(name)')) : null,
    supOk ? db.from('supply_items').select('*').eq('active', true) : null,
    supOk ? byLoc(db.from('supply_counts').select('*')) : null,
    supOk ? byLoc(db.from('supply_thresholds').select('*')) : null,
    lead && canPage('dpr') ? db.from('daily_log').select('studio_id,day').gte('day', ymd(new Date(Date.now() - 30 * DAY))) : null,
    db.from('team_directory').select('id,full_name,location_id,birthday,start_date'),
    db.from('profile_positions').select('position_id').eq('user_id', ME.id),
    db.from('task_templates').select('*').eq('active', true).order('sort_order'),
    db.from('task_checks').select('template_id,check_date').eq('user_id', ME.id).gte('check_date', weekStart(td) < td.slice(0, 8) + '01' ? weekStart(td) : td.slice(0, 8) + '01').lte('check_date', addDays(weekStart(td), 6) > monthEnd(td) ? addDays(weekStart(td), 6) : monthEnd(td)),
    lead && canPage('members') ? byLoc(db.from('member_snapshot').select('studio_id,club_id,grp,frozen,next_due,next_booking,last_session').eq('grp', 'member')).limit(5000) : null,
    lead && canPage('members') ? byLoc(db.from('new_member_snapshot').select('*')).limit(2000) : null,
    lead && canPage('members') ? byLoc(db.from('snapshot_meta').select('*')) : null]);
  // Reuse the calendar's data so the "coming up" list matches the Calendar page
  await loadToAct();
  const crew = await stillHere(dir.data);
  events = ev.data || []; offs = offs2.data || []; roster = crew; calTab = 'all'; calStudio = loc || '';
  // A task is done if it was checked off in its current period (today, this week or this month)
  const tpl0 = tpl.data || [], fOf = id => fq(tpl0.find(x => x.id === id) || {});
  (ov.data || []).forEach(x => { if (x.total !== undefined) { x.assigned = x.total; x.done_today = x.done_day; } });
  const myPos = new Set((pp.data || []).map(x => x.position_id)), done = new Set((chk.data || []).filter(c => { const [a, b] = periodOf({ frequency: fOf(c.template_id) }, td); return c.check_date >= a && c.check_date <= b; }).map(x => x.template_id));
  // Managers see their team's task progress: everyone at their studio except themselves
  // Work days (if set up) so people who are off today don't drag the team number down
  { const ws = await db.from('work_schedules').select('user_id,days'); sched = ws.error ? null : Object.fromEntries((ws.data || []).map(x => [x.user_id, x.days || []])); }
  const team0 = mgr ? crew.filter(p => p.location_id === ME.location_id && p.id !== ME.id).map(p => ({ p, s: (ov.data || []).find(x => x.user_id === p.id) })).filter(x => x.s && x.s.assigned) : [];
  const team = team0.filter(x => worksOn(x.p.id, td)), teamOff = team0.filter(x => !worksOn(x.p.id, td)).map(x => x.p.full_name.split(' ')[0]);
  home = { team, teamOff, sent: Object.fromEntries((pend && pend.data || []).map(r => [r.id, r])), t: (ov.data || []).find(x => x.user_id === ME.id), mine: mine.data || [], pendIds: pend ? (pend.data || []).filter(r => toAct ? toAct.has(r.id) : (r.user_id !== ME.id || ME.role === 'owner')).map(r => r.id) : [],
    sup: sup ? (sup.data || []) : [], sitems: sitems ? (sitems.data || []) : [], counts: scounts ? (scounts.data || []) : [], thr: sthr ? (sthr.data || []) : [], dpr: dprr ? (dprr.error ? { error: true } : (dprr.data || [])) : null,
    tasks: (tpl.data || []).filter(x => myPos.has(x.position_id)), done, ms: msnap ? (msnap.data || []) : null, ns: nsnap ? (nsnap.data || []) : null, meta: meta ? (meta.data || []) : [] };
  drawHome();
}

// Managers with a studio get a team view on the home page instead of their own tasks and time off
const isMgrHome = () => ME.role === 'manager' && !!ME.location_id;

// Counts for the attention row, using the same rules as the Members page
function memberCounts() {
  const H = home; if (!H.ms) return null;
  const hasInvFor = sid => H.ms.some(r => r.studio_id === sid && r.next_due);
  const toCall = H.ms.filter(r => !r.frozen && !r.next_booking && (hasInvFor(r.studio_id) ? r.next_due && -daysAgo(r.next_due) <= 7 : false)).length;
  const notBookedAny = H.ms.filter(r => !r.frozen && !r.next_booking).length, anyInv = H.ms.some(r => r.next_due);
  const last = {}; H.ms.forEach(r => last[r.club_id] = r.last_session);
  const risk = (H.ns || []).filter(r => {
    const day = Math.max(1, daysAgo(r.signed_on) + 1); if (day > 30) return false;
    const dl = last[r.club_id] ? daysAgo(last[r.club_id]) : null, exp = r.plan_sessions ? r.plan_sessions * day / 30 : null;
    return nmHealth(r, day, dl, exp ? r.sessions_done / Math.max(exp, 1) : null).health === 'risk';
  }).length;
  const stale = H.meta.map(m => ({ sid: m.studio_id, n: daysAgo(m.as_of) })).filter(x => x.n > 7).sort((a, b) => b.n - a.n);
  return { toCall: anyInv ? toCall : notBookedAny, notBooked: notBookedAny, anyInv, risk, stale };
}

function drawHome() {
  const H = home, T = H.t, td = todayStr();
  const tile = (n, label, sub, href, cls) => `<a class="mtile hatile ${cls || ''}" href="${href}"><b>${n}</b>${label}${sub ? `<span>${sub}</span>` : ''}</a>`;
  // ---- needs your attention ----
  const tiles = [], mc = memberCounts();
  if (mc) {
    if (ME.role !== 'staff' && mc.notBooked) tiles.push(tile(mc.notBooked, `Member${mc.notBooked === 1 ? '' : 's'} to rebook`, `no next appointment booked${mc.anyInv && mc.toCall ? ` • ${mc.toCall} billing within a week` : ''}`, '#members'));
    if (mc.stale.length) tiles.push(tile(mc.stale[0].n + ' days', 'Since ClubReady upload', esc(mc.stale.map(x => studio(x.sid)).slice(0, 3).join(', ')) + (ME.role === 'staff' ? '' : ' • upload new reports'), '#members', 'hot'));
  }
  if (H.pendIds.length) tiles.push(tile(H.pendIds.length, `Time-off request${H.pendIds.length === 1 ? '' : 's'} waiting`, 'approve below or on the calendar', '#calendar', 'warm'));
  if (H.dpr && !H.dpr.error && !NP.on) {   // the new portal has nothing to enter by hand
    // Studios whose numbers for yesterday aren't in the Daily log yet
    const yd = ymd(new Date(Date.now() - DAY)), have = new Set(H.dpr.filter(r => r.day === yd).map(r => r.studio_id));
    const miss = myLocs().filter(l => !have.has(l.id));
    if (miss.length) tiles.push(tile(miss.length, `Daily log${miss.length === 1 ? '' : 's'} missing`, esc(miss.map(l => l.name).slice(0, 3).join(', ')) + ' \u2022 yesterday', '#enter', 'hot'));
  }
  // supplies: compact list
  let supCard = '';
  if (ME.role === 'owner' || (isMgrHome() && canPage('supplies'))) {
    const own = ME.role === 'owner', sLocs = myLocs();
    const needs = H.sup.filter(r => r.status === 'needed'), ord = H.sup.filter(r => r.status === 'ordered');
    const lowN = sLocs.reduce((n, l) => n + H.sitems.filter(it => spCarries(l.id, it) && spState(l.id, it, { thr: H.thr, counts: H.counts }).low && !H.sup.some(r => r.studio_id === l.id && r.item_id === it.id)).length, 0);
    const qty = q => q ? String(q).replace(/^\s*low:?\s*have\s*(\d+)\s*$/i, '$1 left') : '';
    if (!own) { if (needs.length) tiles.push(tile(needs.length, `Supply request${needs.length === 1 ? '' : 's'}`, esc(needs.slice(0, 3).map(r => (r.supply_items && r.supply_items.name) || 'Item').join(', ')) + (needs.length > 3 ? ' and more' : ''), '#supplies')); }
    else if (needs.length || lowN) supCard = `<div class="hcard hsup"><h3>Supplies to order <span class="hcount">${needs.length}</span></h3><ul class="hlist">` +
      needs.slice(0, 5).map(r => `<li><b>${esc((r.supply_items && r.supply_items.name) || 'Item')}</b> <span class="muted">${own ? '• ' + esc(studio(r.studio_id)) : ''}${r.qty ? ' • ' + esc(qty(r.qty)) : ''}</span></li>`).join('') + '</ul>' +
      (needs.length > 5 ? `<p class="muted hsmall">and ${needs.length - 5} more</p>` : '') + (lowN ? `<p class="hsmall warn-t">${lowN} more below minimum, not requested yet</p>` : '') + (ord.length ? `<p class="muted hsmall">${ord.length} on order</p>` : '') +
      `<a class="hlink" href="#supplies">${own ? 'Review and order' : 'Open supplies'} →</a></div>`;
    // managers: supplies only show (as a tile) when something has been requested
  }
  if (canHref('#timeoff')) {   // your own time off, as a small tile (managers still get their approvals card below)
    const r0 = H.mine[0], more = H.mine.length - 1;
    tiles.push(r0 ? tile(fmt(r0.start_date) + (r0.end_date !== r0.start_date ? '–' + fmt(r0.end_date) : ''), 'Your time off', r0.status + (more > 0 ? ` • ${more} more` : '') + ' • tap to request', '#timeoff')
      : tile('None', 'Your time off', 'nothing scheduled • tap to request', '#timeoff'));
  }
  $('alertCards').innerHTML = tiles.join('');   // shares one row with the checklist tiles (#ytTasks)
  $('alertCards').hidden = false;

  // ---- my tasks: progress + next three open ----
  const n = T && T.assigned ? T.assigned : H.tasks.length, d = T && T.assigned ? Math.min(T.done_today || 0, n) : H.tasks.filter(x => H.done.has(x.id)).length, pct = n ? Math.round(100 * d / n) : 0;
  const open = H.tasks.filter(x => !H.done.has(x.id)).sort(byFreq).slice(0, NP.on ? 5 : 3);
  const offToday = !worksOn(ME.id, td) && d === 0;
  const taskCard = offToday ? `<div class="hcard"><h3>My tasks</h3><p class="lead" style="margin:0">You don\u2019t usually work today, so there are no tasks. Enjoy your day off.</p><a class="hlink" href="#tasks">Open my tasks \u2192</a></div>`
    : `<div class="hcard"><h3>My tasks</h3>` + (n ? `<div class="tk-progress"><div class="tk-today"><b>${d} of ${n}</b> done today</div></div><div class="meter tk-meter" style="max-width:none;margin:.5rem 0 .8rem"><i style="width:${Math.min(pct, 100)}%"></i></div>` +
      (open.length ? '<div class="hopen">' + open.map(x => isNum(x) ? `<a class="htask" href="#tasks"><span class="tk-num-ic" aria-hidden="true">#</span><span>${esc(splitTitle(x.title)[0])} <span class="tk-freq">Enter number</span></span></a>` : `<label class="htask"><input type="checkbox" data-htask="${x.id}"><span>${esc(splitTitle(x.title)[0])}${fq(x) !== 'daily' ? ` <span class="tk-freq">${fq(x) === 'weekly' ? 'This week' : 'This month'}</span>` : ''}</span></label>`).join('') + '</div>' : '<p class="hclear" style="margin:0">✓ All done for today!</p>')
    : '<p class="lead" style="margin:0">No tasks assigned yet.</p>') + `<a class="hlink" href="#tasks">${open.length && n - d > open.length ? `See all ${n - d} left →` : 'Open my tasks →'}</a></div>`;

  // ---- time off: mine + approvals ----
  const rng = r => fmt(r.start_date) + (r.end_date !== r.start_date ? ' – ' + fmt(r.end_date) : '');
  const pillCls = st => st === 'approved' ? 'ok' : st === 'denied' ? 'warn' : 'ice';
  const pendOffs = offs.filter(o => H.pendIds.includes(o.id) && canDecide(o)).slice(0, 3);
  const offCard = `<div class="hcard hslim"><div class="hslimtop"><h3>Time off</h3><a class="hlink" href="#timeoff">Request time off →</a></div>` +
    (pendOffs.length ? '<p class="hsub">Waiting for you</p>' + pendOffs.map(o => `<div class="happ"><div><b>${esc(o.full_name)}</b> <span class="muted">${rng(o)}${ME.location_id ? '' : ' • ' + esc(studio(o.location_id))}</span>${toSentLine(H.sent[o.id])}${clashes(o).length ? `<small class="up-warn">Also out: ${esc(clashes(o).map(c => c.full_name.split(' ')[0]).join(', '))}</small>` : ''}</div><span><button class="sm" data-hdecide="approved" data-id="${o.id}">Approve</button> <button class="quiet sm" data-hdecide="denied" data-id="${o.id}">Decline</button></span></div>`).join('') + '<p class="hsub">Mine</p>' : '') +
    '<div class="hoffs">' + (H.mine.map(r => `<span class="hoff">${rng(r)} <span class="pill ${pillCls(r.status)}" style="margin:0 0 0 .3rem">${r.status}</span></span>`).join('') || '<span class="muted">Nothing scheduled</span>') + '</div></div>';

  // ---- managers: team tasks and every request waiting on them ----
  let teamCard = '', mgrOffCard = '';
  if (isMgrHome()) {
    const tn = H.team.reduce((a, x) => a + x.s.assigned, 0), tdn = H.team.reduce((a, x) => a + Math.min(x.s.done_today || 0, x.s.assigned), 0), tp = tn ? Math.round(100 * tdn / tn) : 0;
    const rows = H.team.map(x => ({ name: x.p.full_name, n: x.s.assigned, d: Math.min(x.s.done_today || 0, x.s.assigned) })).sort((a, b) => a.d / a.n - b.d / b.n);
    teamCard = `<div class="hcard"><h3>Team tasks</h3>` + (tn ? `<div class="tk-progress"><div class="tk-today"><b>${tp}%</b> done today <span class="muted">• ${tdn} of ${tn} tasks</span></div></div><div class="meter tk-meter" style="max-width:none;margin:.5rem 0 .8rem"><i style="width:${Math.min(tp, 100)}%"></i></div>` +
        rows.slice(0, 6).map(r => `<p class="hline"><b>${esc(r.name.split(' ')[0])}</b> <span class="muted">${r.d >= r.n ? '✓ all done' : `${r.d} of ${r.n} • ${Math.round(100 * r.d / r.n)}%`}</span></p>`).join('') + (rows.length > 6 ? `<p class="muted hsmall">and ${rows.length - 6} more</p>` : '')
      : (H.teamOff.length ? '<p class="lead" style="margin:0">Everyone with tasks is off today.</p>' : '<p class="lead" style="margin:0">No tasks assigned to your team yet.</p>')) + (H.teamOff.length ? `<p class="muted hsmall">Off today: ${esc(H.teamOff.join(', '))}</p>` : '') + '<a class="hlink" href="#tasks">Open team tasks →</a></div>';
    const waiting = offs.filter(o => H.pendIds.includes(o.id) && canDecide(o)).slice(0, 5), more = H.pendIds.length - waiting.length;
    if (waiting.length) mgrOffCard = `<div class="hcard"><h3>Time off to approve${H.pendIds.length ? ` <span class="hcount">${H.pendIds.length}</span>` : ''}</h3>` +
      (waiting.length ? waiting.map(o => `<div class="happ"><div><b>${esc(o.full_name)}</b> <span class="muted">${rng(o)}</span>${toSentLine(H.sent[o.id])}${clashes(o).length ? `<small class="up-warn">Also out: ${esc(clashes(o).map(c => c.full_name.split(' ')[0]).join(', '))}</small>` : ''}</div><span><button class="sm" data-hdecide="approved" data-id="${o.id}">Approve</button> <button class="quiet sm" data-hdecide="denied" data-id="${o.id}">Decline</button></span></div>`).join('') + (more > 0 ? `<p class="muted hsmall">and ${more} more on the calendar</p>` : '')
        : H.pendIds.length ? `<p class="lead" style="margin:0">${H.pendIds.length} waiting, further out than 30 days.</p>` : '<p class="hclear" style="margin:0">✓ No requests waiting.</p>') + '<a class="hlink" href="#calendar">Open the calendar →</a></div>';
  }

  // ---- coming up: same list as the calendar, next 7 days ----
  const to = addD(td, 6), items = calItems(td, to), byDay = {};
  items.forEach(x => { const k = x.s < td ? td : x.s; (byDay[k] = byDay[k] || []).push(x); });
  for (let k = td; k <= to; k = addD(k, 1)) if (coverage(k)) byDay[k] = byDay[k] || [];
  // Keep it short: at most about 8 items, the rest are on the calendar
  const max = NP.on ? 5 : 8; let shown = 0, hidden = 0; Object.keys(byDay).sort().forEach(k => { const room = Math.max(0, max - shown); if (shown >= max && !coverage(k)) { hidden += byDay[k].length; delete byDay[k]; return; } hidden += Math.max(0, byDay[k].length - room); byDay[k] = byDay[k].slice(0, room); shown += byDay[k].length; if (!byDay[k].length && !coverage(k)) delete byDay[k]; });
  const days = Object.keys(byDay).sort(), label = k => k === td ? 'Today' : k === addD(td, 1) ? 'Tomorrow' : fmtLong(k);
  const calCard = `<div class="hcard"><h3>Coming up</h3>` + (days.length ? days.map(k => { const c = coverage(k);
      return `<div class="up-day"><div class="up-date">${label(k)}${c ? `<span class="cov">${c.n} out at ${esc(studio(c.loc))}</span>` : ''}</div>` + byDay[k].map(x => `<div class="up-item ${x.k}"><span class="up-main"><i class="up-dot"></i><span>${esc(x.t)}${x.k === 'pend' ? ' <em>pending</em>' : ''}${x.e !== x.s ? ` <small>${x.k === 'off' || x.k === 'pend' ? 'until' : 'through'} ${fmt(x.e)}</small>` : ''}</span></span></div>`).join('') + '</div>'; }).join('')
    : '<p class="lead" style="margin:0">Nothing in the next 7 days.</p>') + (hidden ? `<p class="muted hsmall">and ${hidden} more this week</p>` : '') + '<a class="hlink" href="#calendar">Open the calendar →</a></div>';

  const noTasks = !n && !offToday, offCard2 = offCard;
  const left = `<div id="ydCard">${window.YD_HTML || ''}</div>` + (isMgrHome() ? mgrOffCard : (canHref('#tasks') && !noTasks ? taskCard : '') + supCard);
  const right = canHref('#calendar') ? calCard : '';
  if (NP.on) {   // new portal preview: js/newhome.js
    $('myCards').innerHTML = nhPage(!isMgrHome() && canHref('#tasks') && !noTasks ? taskCard : '', supCard, right); return nhDraw();
  }
  // managers: team tasks as a small tile in the top row (tap to open team tasks)
  if (isMgrHome() && canHref('#tasks') && !$('tmTile')) {
    const tn = H.team.reduce((a, x) => a + x.s.assigned, 0), tdn = H.team.reduce((a, x) => a + Math.min(x.s.done_today || 0, x.s.assigned), 0), tp = tn ? Math.round(100 * tdn / tn) : 0;
    const behind = H.team.filter(x => (x.s.done_today || 0) < x.s.assigned).map(x => x.p.full_name.split(' ')[0]);
    $('alertCards').insertAdjacentHTML('afterbegin', `<a class="mtile hatile" id="tmTile" href="#tasks"><b>${tn ? tp + '%' : '–'}</b>Team tasks today<span>${tn ? (behind.length ? `${tdn} of ${tn} done • ${esc(behind.slice(0, 3).join(', '))} still going` : `all ${tn} done ✓`) : H.teamOff.length ? 'everyone with tasks is off' : 'no team tasks yet'}</span></a>`);
  }
  $('myCards').innerHTML = right ? `<div class="hcol">${left}</div><div class="hcol">${right}</div>` : `<div class="hcol">${left}</div>`;
}

$('myCards').addEventListener('change', async e => {
  const id = e.target.dataset.htask; if (!id) return;
  e.target.disabled = true;
  const { error } = await db.from('task_checks').insert({ user_id: ME.id, template_id: id, check_date: todayStr() });
  if (error) { e.target.disabled = false; e.target.checked = false; alert('Could not save that. ' + error.message); return; }
  e.target.closest('.htask').classList.add('just-done');
  setTimeout(() => { home.done.add(id); if (home.t) home.t.done_today = (home.t.done_today || 0) + 1; drawHome(); }, 380);
});
$('myCards').addEventListener('click', async e => {
  const b = e.target.closest('[data-hdecide]'); if (!b) return;
  b.disabled = true;
  const { error } = await db.rpc('decide_time_off', { p_id: b.dataset.id, p_status: b.dataset.hdecide });
  if (error) { b.disabled = false; alert('That did not work: ' + error.message); return; }
  toast(b.dataset.hdecide === 'approved' ? 'Approved' : 'Declined'); if (typeof timeOffBadge === 'function') timeOffBadge(); loadHome();
});

// ---------- Announcements ----------
// Shown at the top of everyone's homepage. Owners post, edit and remove them.
const ANN_KINDS = { promo: ['🎁', 'Promotion'], contest: ['🏆', 'Contest'], news: ['📣', 'News'], important: ['⚠️', 'Important'] };
let ann = { rows: [], missing: false, open: new Set() };

async function loadAnnouncements() {
  const { data, error } = await db.from('announcements').select('*').eq('active', true).order('pinned', { ascending: false }).order('starts_on', { ascending: false });
  ann.missing = !!error; ann.rows = error ? [] : (data || []);
  drawAnnouncements();
}

// Light formatting for announcement details: "- " lines become bullets, a short line right above bullets becomes a small heading,
// **bold**, links; blank lines start a new paragraph
const annText = t => {
  const inline = x => esc(x).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>');
  const isB = l => /^\s*[-•*]\s+/.test(l), L = String(t || '').replace(/\r/g, '').split('\n');
  let out = '', para = [], list = [];
  const flushP = () => { if (para.length) out += `<p>${para.map(inline).join('<br>')}</p>`; para = []; };
  const flushL = () => { if (list.length) out += '<ul>' + list.map(l => `<li>${inline(l)}</li>`).join('') + '</ul>'; list = []; };
  L.forEach((l, k) => {
    const s = l.trim();
    if (!s) { flushP(); flushL(); return; }
    if (isB(l)) { flushP(); list.push(s.replace(/^[-•*]\s+/, '')); return; }
    flushL();
    const next = (L.slice(k + 1).find(x => x.trim()) || '');
    const head = isB(next) && (s.length <= 45 && !/[.!?,]$/.test(s) || /:$/.test(s)) && !/^\*\*.*\*\*$/.test(s) || /^\*\*[^*]+\*\*:?$/.test(s);
    if (head) { flushP(); out += `<h4>${inline(s.replace(/^\*\*|\*\*:?$|:$/g, ''))}</h4>`; return; }
    para.push(s);
  });
  flushP(); flushL();
  return out;
};

function drawAnnouncements() {
  const el = $('annCards'); if (!el) return;
  const own = ME.role === 'owner', td = todayStr();
  if (ann.missing) { el.innerHTML = own ? '<div class="ann-setup">Announcements need a one-time setup: run <b>sql/announcements.sql</b> in Supabase, then refresh.</div>' : ''; return; }
  const forMe = r => !r.location_ids || !r.location_ids.length || own || r.location_ids.some(id => myLoc(id));
  const live = ann.rows.filter(r => forMe(r) && r.starts_on <= td && (!r.ends_on || r.ends_on >= td));
  const later = own ? ann.rows.filter(r => r.starts_on > td) : [];
  const fmtD = d => new Date(d + 'T00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const card = (r, soon) => {
    const [ic, lab] = ANN_KINDS[r.kind] || ANN_KINDS.news, left = r.ends_on ? Math.round((new Date(r.ends_on + 'T00:00') - new Date(td + 'T00:00')) / DAY) : null;
    const when = soon ? `Starts ${fmtD(r.starts_on)}` : left === null ? '' : left === 0 ? 'Ends today' : left === 1 ? 'Ends tomorrow' : `Ends ${fmtD(r.ends_on)}${left <= 7 ? ` • ${left} days left` : ''}`;
    const who = own && r.location_ids && r.location_ids.length && !locs.every(l => r.location_ids.includes(l.id)) ? r.location_ids.map(studio).join(', ') : '';   // every studio ticked = same as everyone
    return `<article class="ann ann-${esc(r.kind)}${soon ? ' ann-soon' : ''}">
      <div class="ann-top"><span class="ann-tag"><span aria-hidden="true">${ic}</span> ${lab}</span>${r.pinned ? '<span class="ann-pin">Pinned</span>' : ''}${when ? `<span class="ann-when">${when}</span>` : ''}
        ${own ? `<button class="quiet sm ann-edit" data-annedit="${r.id}" aria-label="Edit announcement">Edit</button>` : ''}</div>
      <h3>${esc(r.title)}</h3>${r.body ? `<div class="ann-body${ann.open.has(r.id) ? ' open' : ''}" data-annbody="${r.id}">${annText(r.body)}</div><button class="linkish ann-more" data-annmore="${r.id}" hidden>${ann.open.has(r.id) ? 'Show less' : 'Show more'}</button>` : ''}
      ${r.link ? `<a class="hlink" href="${esc(r.link)}" target="_blank" rel="noopener">${esc(r.link_label || 'Learn more')} →</a>` : ''}
      ${who ? `<p class="muted hsmall">Only for ${esc(who)}</p>` : ''}</article>`;
  };
  if (NP.on) { Object.assign(NA, { live, later, own, when: (r, soon) => { const n = r.ends_on ? Math.round((new Date(r.ends_on + 'T00:00') - new Date(td + 'T00:00')) / DAY) : null; return soon ? `Starts ${fmtD(r.starts_on)}` : n === null ? '' : n === 0 ? 'Ends today' : n === 1 ? 'Ends tomorrow' : n <= 7 ? `${n} days left` : `Ends ${fmtD(r.ends_on)}`; } }); el.innerHTML = ''; return naDraw(); }
  if (!live.length && !later.length && !own) { el.innerHTML = ''; return; }
  el.innerHTML = `<div class="ann-head"><h2>Announcements</h2>${own ? '<button class="sm" data-annedit="">+ Post announcement</button>' : ''}</div>` +
    (live.length ? `<div class="ann-grid">${live.map(r => card(r)).join('')}</div>` : '<p class="muted" style="margin:0 0 1rem">No announcements right now.</p>') +
    (later.length ? `<p class="hsub">Scheduled</p><div class="ann-grid">${later.map(r => card(r, true)).join('')}</div>` : '');
  el.querySelectorAll('[data-annbody]').forEach(b => { const btn = el.querySelector(`[data-annmore="${b.dataset.annbody}"]`); const long = b.scrollHeight > b.clientHeight + 4; b.classList.toggle('clip', long && !b.classList.contains('open')); if (btn) btn.hidden = !b.classList.contains('open') && !long; });
}

function annForm(id) {
  const r = ann.rows.find(x => x.id === id) || { kind: 'promo', starts_on: todayStr(), location_ids: [] };
  $('dlgBody').innerHTML = `<h2>${r.id ? 'Edit announcement' : 'Post an announcement'}</h2>
    <label>Title <input id="anT" maxlength="120" value="${esc(r.title)}" placeholder="Holiday special: 3 intro stretches for $99"></label>
    <label>Type <select id="anK">${Object.entries(ANN_KINDS).map(([k, [ic, l]]) => `<option value="${k}" ${r.kind === k ? 'selected' : ''}>${ic} ${l}</option>`).join('')}</select></label>
    <label>Details <small class="muted">(blank line = new paragraph, start lines with "- " for bullets, **bold**)</small><textarea id="anB" rows="6" maxlength="4000">${esc(r.body)}</textarea></label>
    <div class="grid2"><label>Link (optional) <input id="anL" type="url" maxlength="500" value="${esc(r.link)}" placeholder="https://"></label>
      <label>Button text <input id="anLL" maxlength="40" value="${esc(r.link_label)}" placeholder="Learn more"></label></div>
    <div class="grid2"><label>Show starting <input id="anS" type="date" value="${esc(r.starts_on)}"></label>
      <label>Take down after <small class="muted">(optional)</small><input id="anE" type="date" value="${esc(r.ends_on)}"></label></div>
    <fieldset class="dlgrp"><legend>Which studios <small class="muted" style="text-transform:none;letter-spacing:0">(leave all unticked for everyone)</small></legend>
      <div class="lbpos">${locs.map(l => `<label class="chkline"><input type="checkbox" data-anloc="${l.id}" ${(r.location_ids || []).includes(l.id) ? 'checked' : ''}> ${esc(l.name)}</label>`).join('')}</div></fieldset>
    <label class="chkline"><input type="checkbox" id="anPin" ${r.pinned ? 'checked' : ''}> Pin to the top</label>
    <div class="err" id="anErr" role="alert"></div>
    <div class="acts"><button data-act="annSave" data-id="${r.id || ''}">${r.id ? 'Save' : 'Post'}</button>${r.id ? `<button class="quiet" data-act="annDel" data-id="${r.id}">Remove</button>` : ''}<button class="quiet" data-act="close">Cancel</button></div>`;
  $('dlg').classList.remove('wide'); if (!$('dlg').open) $('dlg').showModal();
}

async function annSave(id) {
  const err = m => { $('anErr').textContent = m; }, title = $('anT').value.trim(), link = $('anL').value.trim();
  if (!title) return err('Add a title.');
  if (link && !/^https?:\/\//i.test(link)) return err('Links need to start with https://');
  const row = { title, kind: $('anK').value, body: $('anB').value.trim() || null, link: link || null, link_label: ($('anLL').value.trim() || null), starts_on: $('anS').value || todayStr(), ends_on: $('anE').value || null,
    location_ids: [...document.querySelectorAll('[data-anloc]:checked')].map(x => x.dataset.anloc), pinned: $('anPin').checked, updated_at: new Date().toISOString() };
  if (row.ends_on && row.ends_on < row.starts_on) return err('The end date is before the start date.');
  const btn = document.querySelector('[data-act="annSave"]'); btn.disabled = true;
  let res = id ? await db.from('announcements').update(row).eq('id', id) : await db.from('announcements').insert({ ...row, created_by: ME.id });
  if (res.error && /link_label/.test(res.error.message)) {   // before sql/announcements_link_text.sql is run
    if (row.link_label) { btn.disabled = false; return err('Custom button text needs a one-time setup: run sql/announcements_link_text.sql in Supabase. (Or clear the Button text box to save now.)'); }
    delete row.link_label; res = id ? await db.from('announcements').update(row).eq('id', id) : await db.from('announcements').insert({ ...row, created_by: ME.id });
  }
  if (res.error) { btn.disabled = false; return err('Could not save. ' + res.error.message); }
  $('dlg').close(); toast(id ? 'Saved' : 'Announcement posted'); loadAnnouncements();
}

async function annDel(id) {
  const r = ann.rows.find(x => x.id === id); if (!r || !confirm(`Remove "${r.title}"?`)) return;
  const { error } = await db.from('announcements').delete().eq('id', id);
  if (error) { alert('Could not remove it. ' + error.message); return; }
  $('dlg').close(); toast('Removed'); loadAnnouncements();
}

$('annCards').addEventListener('click', e => { const m = e.target.closest('[data-annmore]'); if (m) { const id = m.dataset.annmore; ann.open.has(id) ? ann.open.delete(id) : ann.open.add(id); drawAnnouncements(); return; } });
$('annCards').addEventListener('click', e => { const b = e.target.closest('[data-annedit]'); if (b && ME.role === 'owner') annForm(b.dataset.annedit || null); });
document.addEventListener('click', e => { const b = e.target.closest('[data-act="annSave"],[data-act="annDel"]'); if (!b || !$('dlg').contains(b)) return;
  b.dataset.act === 'annSave' ? annSave(b.dataset.id || null) : annDel(b.dataset.id); });

// ----- Yesterday's checklist: flag people who worked yesterday (clocked in) but checked off none of their daily tasks -----
// Partial is fine; days off are ignored. "Worked" comes from ClubReady's Time Clock / Staff Utilization (staff_daily),
// which the reports bot loads each morning, so this shows once yesterday's numbers are in.
// Everyone sees their own card; managers see their studio's list, owners every studio.
async function loadYesterdayTasks() {
  const box = $('ytTasks'); if (!box) return; box.innerHTML = '';
  try {
    const y = (() => { const d = new Date(); d.setDate(d.getDate() - 1); return ymd(d); })();
    const lead = ME.role === 'owner' || ME.role === 'manager';
    const [pr, sd, tp] = await Promise.all([
      lead ? db.from('profiles').select('id,full_name,location_id,role,clubready_name').is('removed_at', null) : Promise.resolve({ data: [ME] }),
      db.from('staff_daily').select('studio_id,staff_name,clock_minutes,data').eq('day', y).limit(1000),
      db.from('task_templates').select('id,position_id,frequency').eq('active', true)]);
    if (sd.error || !(sd.data || []).length) return;   // yesterday's hours aren't loaded yet (or not set up)
    let people = (pr.data || []).filter(p => p && p.id && !/\bbot\b/i.test(p.full_name || ''));
    if (ME.role === 'manager') people = people.filter(p => p.id === ME.id || myLoc(p.location_id));
    if (!people.some(p => p.id === ME.id)) people.push(ME);
    const ids = people.map(p => p.id);
    const [pp, ck] = await Promise.all([
      db.from('profile_positions').select('user_id,position_id').in('user_id', ids),
      db.from('task_checks').select('user_id,template_id').eq('check_date', y).in('user_id', ids).limit(5000)]);
    if (pp.error || ck.error) return;
    const daily = (tp.data || []).filter(t => (t.frequency || 'daily') === 'daily'), dailyIds = new Set(daily.map(t => t.id));
    const mins = r => r.clock_minutes ?? (r.data ? parseFloat(String(r.data['Clocked In Minutes'] ?? '').replace(/[,\s]/g, '')) || 0 : 0);
    const ran = people.map(p => {
      const pos = new Set((pp.data || []).filter(x => x.user_id === p.id).map(x => x.position_id));
      const assigned = daily.filter(t => pos.has(t.position_id)).length;
      const done = (ck.data || []).filter(c => c.user_id === p.id && dailyIds.has(c.template_id)).length;
      const worked = (sd.data || []).some(r => mpIsMe(p, r.staff_name, r.studio_id) && mins(r) > 0);
      return { p, assigned, done, worked };
    }).filter(x => x.worked && x.assigned > 0), flagged = ran.filter(x => x.done === 0);
    const dayTxt = new Date(y + 'T00:00').toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });
    const me = flagged.find(x => x.p.id === ME.id), panel = $('ytPanel');
    if (NP.on) { NH.yt = { me: me ? me.assigned : 0, team: lead ? ran.filter(x => x.p.role !== 'owner').map(x => ({ id: x.p.id, name: x.p.full_name || 'Someone', loc: x.p.location_id, n: x.assigned, d: Math.min(x.done, x.assigned) })) : [] }; return nhDraw(); }
    let html = me ? `<a class="mtile hatile warm" href="#tasks"><b>0 of ${me.assigned}</b>Your checklist yesterday<span>not started • ${dayTxt.split(',')[0]}</span></a>` : '';
    if (panel) { panel.hidden = true; panel.innerHTML = ''; }
    if (lead) {
      const others = flagged.filter(x => x.p.id !== ME.id), sname = id => (locs.find(l => l.id === id) || {}).name || 'No studio';
      if (others.length && panel) {
        const groups = {}; others.forEach(x => (groups[x.p.location_id || ''] = groups[x.p.location_id || ''] || []).push(x));
        html += `<button type="button" class="mtile hatile warm" id="ytBtn" aria-expanded="false" aria-controls="ytPanel"><b>${others.length}</b>Didn't start yesterday's checklist<span>${dayTxt.split(',')[0]} • tap to see who</span></button>`;
        panel.innerHTML = `<p class="ytph">Worked ${dayTxt} but checked off none of their daily tasks</p>` + Object.entries(groups).map(([lid, xs]) => `<p class="ytlist">${ME.role === 'owner' && Object.keys(groups).length > 1 ? `<span class="ytst">${esc(sname(lid))}:</span> ` : ''}${xs.map(x => esc(x.p.full_name || '')).join(', ')}</p>`).join('');
      }
    }
    box.innerHTML = html;
    const b = $('ytBtn'); if (b) b.onclick = () => { const p = $('ytPanel'), open = p.hidden; p.hidden = !open; b.setAttribute('aria-expanded', String(open)); b.classList.toggle('on', open); };
  } catch (e) { console.warn('Yesterday checklist:', e); }
}

// The mission line shows as one line; click it to read the whole thing
{ const m = document.querySelector('.hmission'); if (m) { m.title = 'Click to read the whole mission'; m.addEventListener('click', () => m.classList.toggle('open')); } }

// ----- New leads in the last 7 days (managers: their studio; owners: every studio), and how many haven't been contacted -----
async function loadNewLeads() {
  const box = $('nlTile'); if (!box) return; box.innerHTML = '';
  if (ME.role === 'staff' || (typeof canPage === 'function' && !canPage('members'))) return;
  try {
    const d = new Date(); d.setDate(d.getDate() - 6); const since = ymd(d), loc = ME.role === 'owner' ? null : ME.location_id;
    let q = db.from('lead_snapshot').select('club_id,studio_id,added_on').gte('added_on', since).limit(2000); if (loc) q = q.eq('studio_id', loc);
    const { data: L, error } = await q; if (error || !L) return;
    let reached = new Set();
    if (L.length) {
      let c = db.from('lead_contacts').select('club_id,studio_id').in('club_id', [...new Set(L.map(x => x.club_id))]).limit(5000); if (loc) c = c.eq('studio_id', loc);
      const { data: C } = await c; reached = new Set((C || []).map(x => x.studio_id + ':' + x.club_id));
    }
    const none = L.filter(x => !reached.has(x.studio_id + ':' + x.club_id)).length;
    if (NP.on) { NH.leads = { n: L.length, none }; return nhDraw(); }
    box.innerHTML = `<a class="mtile hatile${none ? ' warm' : ''}" href="#members" id="nlGo"><b>${L.length}</b>New lead${L.length === 1 ? '' : 's'}, last 7 days<span>${L.length ? (none ? `${none} not contacted yet` : 'all contacted ✓') : 'none this week'}</span></a>`;
    $('nlGo').onclick = () => { if (typeof mem !== 'undefined') { mem.sec = 'lead'; mem.g = 'list'; } };
  } catch (e) { console.warn('New leads tile:', e); }
}

// ----- Your yesterday: hours clocked in, stretching, contacts vs goal, daily tasks done, and a link to My performance -----
// Same sources as My performance (Time Clock / Staff Utilization and the Contact Log, loaded each morning, plus task checklists).
async function loadYesterdayCard() {
  const y = (() => { const d = new Date(); d.setDate(d.getDate() - 1); return ymd(d); })(), dayTxt = new Date(y + 'T00:00').toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });
  const put = h => { window.YD_HTML = h; const el = $('ydCard'); if (el) el.innerHTML = h; if (NP.on) nhDraw(); };
  const link = '<a class="hlink" href="#myperf">My performance →</a>';
  if (ME.role === 'owner' || isMgrHome()) return loadTeamYesterday(y, dayTxt, put);
  try {
    const p = ME, first = (mpNorm(p.clubready_name) || mpNorm(p.full_name)).split(' ')[0] || '';
    const q = t => { let x = db.from(t).select('*').eq('day', y).limit(1000); return first ? x.ilike('staff_name', first + '%') : x; };
    const [sd, sc, pp, tp, ck] = await Promise.all([q('staff_daily'), q('staff_contacts_daily'),
      db.from('profile_positions').select('position_id').eq('user_id', p.id),
      db.from('task_templates').select('id,position_id,frequency').eq('active', true),
      db.from('task_checks').select('template_id').eq('user_id', p.id).eq('check_date', y)]);
    if (sd.error && /relation|does not exist|schema cache/i.test(sd.error.message)) { put(`<div class="hcard ydcard"><h3>Yesterday</h3><p class="lead" style="margin:0">Not set up yet.</p>${link}</div>`); return; }
    let clock = null, svc = null, contacts = 0;
    (sd.data || []).filter(r => mpIsMe(p, r.staff_name, r.studio_id)).forEach(r => {
      const c = r.clock_minutes ?? mpCol(r.data, /^clocked\s*in\s*minutes$/i), v = mpCol(r.data, /^services\s*provided\s*minutes$/i);
      if (c !== null) clock = (clock || 0) + c; if (v !== null) svc = (svc || 0) + v; });
    (sc.data || []).filter(r => mpIsMe(p, r.staff_name, r.studio_id)).forEach(r => contacts += r.n || 0);
    const pos = new Set((pp.data || []).map(x => x.position_id)), daily = (tp.data || []).filter(t => pos.has(t.position_id) && (t.frequency || 'daily') === 'daily'), ids = new Set(daily.map(t => t.id));
    const done = Math.min((ck.data || []).filter(c => ids.has(c.template_id)).length, daily.length), worked = (clock || 0) > 0;
    const open = worked ? Math.max(0, clock - (svc || 0)) : null, goal = open !== null ? Math.round(open / 60 * MP_RATE) : null;
    const any = worked || contacts || done;
    // Time: one bar of the clocked-in hours, split into stretching and open time
    const st = worked ? Math.min(svc || 0, clock) : 0, spct = worked ? Math.round(st / clock * 100) : 0;
    const timeViz = worked ? `<div class="ydsec"><div class="ydlab"><span>Time clocked in</span><b>${mpH(clock)} hrs</b></div>
      <div class="ydbar" role="img" aria-label="${mpH(st)} hours stretching and ${mpH(clock - st)} hours open"><i class="ydst" style="width:${spct}%"></i><i class="ydop" style="width:${100 - spct}%"></i></div>
      <div class="ydkey"><span><i class="ydst"></i>Stretching ${mpH(st)} hrs (${spct}%)</span><span><i class="ydop"></i>Open ${mpH(clock - st)} hrs</span></div></div>`
      : `<div class="ydsec"><div class="ydlab"><span>Time clocked in</span><b>–</b></div></div>`;
    // Contacts: progress toward the day's goal, green when reached, orange when under
    const cpct = goal ? Math.min(100, Math.round(contacts / goal * 100)) : 0, met = goal && contacts >= goal;
    const contactViz = `<div class="ydsec"><div class="ydlab"><span>Contacts</span><b>${contacts}${goal ? ` <span class="muted">of ~${goal}</span>` : ''}</b></div>` +
      (goal ? `<div class="ydbar" role="img" aria-label="${contacts} contacts of a goal of about ${goal}"><i class="${met ? 'ydok' : 'ydunder'}" style="width:${cpct}%"></i></div><div class="ydkey"><span>${met ? 'Goal reached ✓' : `${goal - contacts} short of the goal`} <span class="muted">(~${MP_RATE} per open hour)</span></span></div>` : '') + '</div>';
    // Daily tasks: a number, green all done, yellow some, red none
    const tcls = !daily.length ? '' : done >= daily.length ? 'ydg' : done > 0 ? 'ydy' : (worked ? 'ydr' : '');
    const dpct = daily.length ? Math.round(done / daily.length * 100) : 0;
    const taskViz = daily.length && NP.on ? `<div class="ydsec"><div class="ydlab"><span>Daily tasks</span><b>${done} <span class="muted">of ${daily.length}</span></b></div><div class="ydbar" role="img" aria-label="${done} of ${daily.length} daily tasks done"><i class="${done >= daily.length ? 'ydok' : 'ydunder'}" style="width:${dpct}%"></i></div><div class="ydkey"><span>${done >= daily.length ? 'All done ✓' : done ? `${daily.length - done} not checked off` : worked ? 'None checked off' : 'You were off'}</span></div></div>` : daily.length ? `<div class="ydsec ydtasks"><div class="ydlab"><span>Daily tasks</span><b class="ydpill ${tcls}">${done} of ${daily.length}</b></div></div>` : '';
    put(`<div class="hcard ydcard"><h3>Yesterday <span class="muted ydday">${dayTxt}</span></h3>` + (any ? timeViz + contactViz + taskViz
      : '<p class="lead" style="margin:0">Nothing on record for yesterday. Hours and contacts come in each morning.</p>') + link + '</div>');
  } catch (e) { console.warn('Yesterday card:', e); put(`<div class="hcard ydcard"><h3>Yesterday</h3>${link}</div>`); }
}

// ----- Owners and managers: the team's yesterday (owners every studio, managers their own) -----
// Clocked-in time split into stretching vs open, contacts vs goal (~5 per open hour), and how many finished their checklist.
async function loadTeamYesterday(y, dayTxt, put) {
  const own = ME.role === 'owner', mine = r => own || myLoc(r.studio_id);
  const link = `<div class="hlinks"><a class="hlink" href="#dpr">Daily review →</a><a class="hlink" href="#myperf">My performance →</a></div>`;
  try {
    const [sd, sc, pr, pp, tp, ck] = await Promise.all([
      db.from('staff_daily').select('studio_id,staff_name,clock_minutes,data').eq('day', y).limit(1000),
      db.from('staff_contacts_daily').select('studio_id,staff_name,n').eq('day', y).limit(1000),
      db.from('profiles').select('id,full_name,location_id,role,clubready_name').is('removed_at', null),
      db.from('profile_positions').select('user_id,position_id'),
      db.from('task_templates').select('id,position_id,frequency').eq('active', true),
      db.from('task_checks').select('user_id,template_id').eq('check_date', y).limit(5000)]);
    const S = (sd.data || []).filter(mine), C = (sc.data || []).filter(mine);
    if (!S.length && !C.length) { put(`<div class="hcard ydcard"><h3>Yesterday <span class="muted ydday">${dayTxt}</span></h3><p class="lead" style="margin:0">Yesterday's hours and contacts aren't in yet. They come in each morning.</p>${link}</div>`); return; }
    // Per studio: clocked, stretching, open, contacts
    const per = {}, at = id => per[id] = per[id] || { clock: 0, svc: 0, contacts: 0 };
    S.forEach(r => { const c = r.clock_minutes ?? mpCol(r.data, /^clocked\s*in\s*minutes$/i) ?? 0, v = mpCol(r.data, /^services\s*provided\s*minutes$/i) ?? 0, x = at(r.studio_id); x.clock += c; x.svc += Math.min(v, c || v); });
    C.forEach(r => at(r.studio_id).contacts += r.n || 0);
    const tot = Object.values(per).reduce((a, x) => ({ clock: a.clock + x.clock, svc: a.svc + x.svc, contacts: a.contacts + x.contacts }), { clock: 0, svc: 0, contacts: 0 });
    const goalOf = x => Math.round(Math.max(0, x.clock - x.svc) / 60 * MP_RATE);
    // Time bar
    const st = Math.min(tot.svc, tot.clock), spct = tot.clock ? Math.round(st / tot.clock * 100) : 0;
    const timeViz = tot.clock ? `<div class="ydsec"><div class="ydlab"><span>Team time clocked in</span><b>${mpH(tot.clock)} hrs</b></div>
      <div class="ydbar" role="img" aria-label="${mpH(st)} hours stretching and ${mpH(tot.clock - st)} hours open"><i class="ydst" style="width:${spct}%"></i><i class="ydop" style="width:${100 - spct}%"></i></div>
      <div class="ydkey"><span><i class="ydst"></i>Stretching ${mpH(st)} hrs (${spct}%)</span><span><i class="ydop"></i>Open ${mpH(tot.clock - st)} hrs</span></div></div>` : '';
    // Contacts bar
    const goal = goalOf(tot), met = goal && tot.contacts >= goal, cpct = goal ? Math.min(100, Math.round(tot.contacts / goal * 100)) : 0;
    const contactViz = `<div class="ydsec"><div class="ydlab"><span>Team contacts</span><b>${tot.contacts}${goal ? ` <span class="muted">of ~${goal}</span>` : ''}</b></div>` +
      (goal ? `<div class="ydbar" role="img" aria-label="${tot.contacts} contacts of a goal of about ${goal}"><i class="${met ? 'ydok' : 'ydunder'}" style="width:${cpct}%"></i></div><div class="ydkey"><span>${met ? 'Goal reached ✓' : `${goal - tot.contacts} short of the goal`} <span class="muted">(~${MP_RATE} per open hour)</span></span></div>` : '') + '</div>';
    // Owners: one line per studio so a slow studio stands out
    const studioRows = own && Object.keys(per).length > 1 ? '<div class="ydsec ydstudios">' + Object.entries(per).filter(([, x]) => x.clock || x.contacts).sort((a, b) => studio(a[0]).localeCompare(studio(b[0]))).map(([id, x]) => {
      const g = goalOf(x), u = x.clock ? Math.round(x.svc / x.clock * 100) : 0, ok = g && x.contacts >= g;
      return `<a class="ydsrow" href="#dpr" data-dlfocus="${id}" title="See ${esc(studio(id))} in the Daily review"><span>${esc(studio(id))} <span class="ydgo" aria-hidden="true">›</span></span><span class="muted">${u}% stretching</span><span class="${g ? (ok ? 'ydgood' : 'ydlow') : 'muted'}">${x.contacts}${g ? ` of ~${g}` : ''} contacts</span></a>`; }).join('') + '</div>' : '';
    // Checklists aren't repeated here: the "Didn't start yesterday's checklist" tile already covers them
    put(`<div class="hcard ydcard"><h3>Yesterday <span class="muted ydday">${dayTxt}${own ? '' : ' • ' + esc(studio(ME.location_id))}</span></h3>` + timeViz + contactViz + studioRows + link + '</div>');
  } catch (e) { console.warn('Team yesterday:', e); put(`<div class="hcard ydcard"><h3>Yesterday</h3>${link}</div>`); }
}

// Tapping a studio on the Yesterday card opens the Daily review with that studio's row highlighted
document.addEventListener('click', e => { const a = e.target.closest('[data-dlfocus]'); if (a) try { sessionStorage.setItem('dlFocus', a.dataset.dlfocus); } catch (_) {} });
