// ---------- Tasks ----------
let tk = { tab: 'mine', month: new Date(), mode: 'day', day: ymd(new Date()), uid: null, who: '', studio: '', rows: [], done: new Set(), doneOpen: false, open: new Set(), ovFilter: 'all', ov: null, mg: null, openPos: new Set(), edit: null, showOff: new Set() };
tk.month.setDate(1);
let positions = [], templates = [];
// Usual work days per person (1 = Mon ... 7 = Sun). null = schedules not set up yet; no entry = works every day.
let sched = null;
const WD = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const isoDow = d => (new Date(d + 'T00:00').getDay() + 6) % 7 + 1;
// Approved time off (full or flexible days; partial days still have tasks). Same rule as the monthly score.
let vac = {};
const onVac = (uid, d) => (vac[uid] || []).some(([a, b]) => d >= a && d <= b);
const worksOn = (uid, d) => !onVac(uid, d) && (!sched || !sched[uid] || sched[uid].includes(isoDow(d)));
const todayStr = () => ymd(new Date());
const dim = d => new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
const isCur = () => ymd(tk.month).slice(0, 7) === todayStr().slice(0, 7);
const elapsed = () => isCur() ? new Date().getDate() : (ymd(tk.month) < todayStr() ? dim(tk.month) : 0);
const addDays = (d, n) => { const x = new Date(d + 'T00:00'); x.setDate(x.getDate() + n); return ymd(x); };
const fmtDay = d => new Date(d + 'T00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
// "today" / "yesterday" / "on Mon, Oct 26": used in sentences about the selected day
// Frequencies: daily tasks are due every day, weekly once any day Mon-Sun, monthly once any day that month
const FREQ = { daily: 'Every day', weekly: 'Weekly', monthly: 'Monthly' };
const fq = r => r.frequency || 'daily';
const weekStart = d => { const x = new Date(d + 'T00:00'); x.setDate(x.getDate() - (x.getDay() + 6) % 7); return ymd(x); };
const monthEnd = d => ymd(new Date(+d.slice(0, 4), +d.slice(5, 7), 0));
const periodOf = (r, d) => fq(r) === 'weekly' ? [weekStart(d), addDays(weekStart(d), 6)] : fq(r) === 'monthly' ? [d.slice(0, 8) + '01', monthEnd(d)] : [d, d];
// The date a task was checked off within its period around day d (or null if not done yet)
function doneDate(r, d) {
  const [a, b] = periodOf(r, d);
  for (let x = a; x <= b; x = addDays(x, 1)) if (tk.done.has(r.id + '|' + x)) return x;
  return null;
}
// Past days lock at midnight. You can check your own tasks today only; managers and owners can fix someone else's past day
// (owners their own too). The database enforces the same rule: sql/task_lock.sql.
const canTick = d => { const td = todayStr(); return d === td ? tk.uid === ME.id : d < td && (ME.role === 'owner' || (ME.role === 'manager' && tk.uid !== ME.id)); };
const tickErr = m => /row-level security/i.test(m) ? 'That day is locked. Ask your manager if something needs to be fixed.' : 'Could not save that. ' + m;
const KIND = { check: 'Checkbox', number: 'Number' };
const isNum = r => r.kind === 'number';
const numFmt = v => v === null || v === undefined || v === '' ? '' : String(+v);
const fqOrder = { daily: 0, weekly: 1, monthly: 2 };
const byFreq = (a, b) => fqOrder[fq(a)] - fqOrder[fq(b)];
// Monthly score from the database (skips days on approved time off). null until task_frequency.sql is run.
async function loadScore() {
  const { data, error } = await db.rpc('task_scores', { p_month: ymd(tk.month), p_day: tk.day.slice(0, 7) === ymd(tk.month).slice(0, 7) ? tk.day : ymd(tk.month), p_today: todayStr() });
  tk.score = error ? null : (data || []).find(x => x.user_id === tk.uid) || null;
}
const dayWord = d => d === todayStr() ? 'today' : d === addDays(todayStr(), -1) ? 'yesterday' : 'on ' + fmtDay(d);
// Keep the selected day inside the month being shown (today if it's this month, else that month's last day)
function fitDay() { if (tk.day.slice(0, 7) !== ymd(tk.month).slice(0, 7)) tk.day = isCur() ? todayStr() : ymd(new Date(tk.month.getFullYear(), tk.month.getMonth() + 1, 0)); }

async function loadTasks() {
  const [p, t, ws] = await Promise.all([db.from('positions').select('*').order('name'), db.from('task_templates').select('*').eq('active', true).order('sort_order'), db.from('work_schedules').select('user_id,days')]);
  const vq = await db.from('time_off_requests').select('user_id,start_date,end_date,shift_type').eq('status', 'approved').gte('end_date', ymd(new Date(Date.now() - 400 * DAY)));
  vac = {}; (vq.data || []).filter(r => (r.shift_type || 'full') !== 'partial').forEach(r => (vac[r.user_id] = vac[r.user_id] || []).push([r.start_date, r.end_date]));
  positions = p.data || []; templates = t.data || [];
  sched = ws.error ? null : Object.fromEntries((ws.data || []).map(x => [x.user_id, x.days || []]));
  if (tk.tab === 'manage' && ME.role !== 'owner') tk.tab = 'mine';
  if (tk.tab === 'team' && ME.role === 'staff') tk.tab = 'mine';
  drawTaskBar();
  if (tk.tab === 'mine') await loadMine(); else if (tk.tab === 'team') await loadOverview(); else await loadManage();
}

function drawTaskBar() {
  const tabs = [['mine', tk.uid === ME.id ? 'My tasks' : 'Their tasks', true], ['team', 'Team overview', ME.role !== 'staff'], ['manage', 'Manage task sets', ME.role === 'owner']];
  $('taskTabs').innerHTML = tabs.filter(x => x[2]).map(x => `<button data-tab="${x[0]}" class="${tk.tab === x[0] ? 'on' : ''}">${x[1]}</button>`).join('');
  const td = todayStr(), monthNav = `<button class="quiet" data-nav="-1" aria-label="Previous month">&lsaquo;</button><b>${tk.month.toLocaleString('en-US', { month: 'long', year: 'numeric' })}</b><button class="quiet" data-nav="1" aria-label="Next month" ${tk.tab === 'mine' && isCur() ? 'disabled' : ''}>&rsaquo;</button>`;
  const lbl = tk.day === td ? `Today <small>${fmtDay(tk.day)}</small>` : tk.day === addDays(td, -1) ? `Yesterday <small>${fmtDay(tk.day)}</small>` : fmtDay(tk.day);
  const dayNav = `<button class="quiet" data-day="-1" aria-label="Previous day">&lsaquo;</button><label class="tk-daylbl" title="Pick a day"><b>${lbl}</b><input type="date" id="tkDayPick" value="${tk.day}" max="${td}" aria-label="Pick a day"></label><button class="quiet" data-day="1" aria-label="Next day" ${tk.day >= td ? 'disabled' : ''}>&rsaquo;</button>` +
    (tk.day !== td ? `<button class="quiet tk-jump" data-day="0">Back to today</button>` : '');
  $('taskBar').innerHTML = tk.tab === 'manage' ? '' :
    ((tk.tab === 'mine' && tk.mode === 'day') || tk.tab === 'team' ? dayNav : monthNav) +
    (tk.tab === 'mine' ? `<span class="tabs" style="margin:0 0 0 .5rem"><button data-mode="day" class="${tk.mode === 'day' ? 'on' : ''}">Day</button><button data-mode="month" class="${tk.mode === 'month' ? 'on' : ''}">Full month</button></span>` : '') +
    (tk.tab === 'team' && ME.role === 'owner' ? `<select id="tkStudio" aria-label="Studio"><option value="">All studios</option>${locs.map(x => `<option value="${x.id}" ${x.id === tk.studio ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>` : '');
}

async function loadMine() {
  const uid = tk.uid, s = addDays(ymd(tk.month), -6), e = ymd(new Date(tk.month.getFullYear(), tk.month.getMonth() + 1, 0));
  const [pp, who] = await Promise.all([db.from('profile_positions').select('position_id').eq('user_id', uid),
    uid === ME.id ? Promise.resolve({ data: ME }) : db.from('profiles').select('full_name,email,location_id').eq('id', uid).maybeSingle()]);
  // Managers can only open checklists for people at their own studio
  tk.blocked = ME.role === 'manager' && uid !== ME.id && (!who.data || !myLoc(who.data.location_id));
  if (tk.blocked) { tk.rows = []; tk.who = ''; renderMine(); return; }
  const mine = new Set((pp.data || []).map(x => x.position_id));
  tk.rows = templates.filter(x => mine.has(x.position_id));
  tk.who = (who.data && (who.data.full_name || who.data.email)) || 'Tasks';
  // Sessions not logged off at this person's studio (only if a task asks about it; quietly skipped before sql/task_shared.sql)
  tk.sess = null;
  const loc = who.data && who.data.location_id;
  if (loc && tk.rows.some(isLogoffTask)) {
    const so = await db.from('session_open').select('day,n,list').eq('studio_id', loc).gte('day', s).lte('day', e);
    if (!so.error) tk.sess = Object.fromEntries((so.data || []).map(x => [x.day, x]));
  }
  let checks = [], from = 0;
  for (;;) {
    const { data } = await db.from('task_checks').select('*').eq('user_id', uid).gte('check_date', s).lte('check_date', e).order('id').range(from, from + 999);
    checks = checks.concat(data || []);
    if (!data || data.length < 1000) break;
    from += 1000;
  }
  tk.done = new Set(checks.map(c => c.template_id + '|' + c.check_date));
  tk.vals = {}; checks.forEach(c => { if (c.value !== null && c.value !== undefined) tk.vals[c.template_id + '|' + c.check_date] = c.value; });
  await loadScore(); renderMine();
}

// Long task text gets a short headline; the rest is tucked behind "Details".
// Splits at a leading "Title: details" colon, else after the first sentence.
function splitTitle(t) {
  t = String(t || '').trim();
  if (t.length <= 110) return [t, ''];
  const c = t.indexOf(':');
  if (c > 8 && c < 90) return [t.slice(0, c).trim(), t.slice(c + 1).trim()];
  const m = t.match(/^([\s\S]{20,110}?[.!?])\s+([\s\S]+)$/);
  if (m) return [m[1].replace(/\.$/, ''), m[2]];
  const cut = t.lastIndexOf(' ', 90);
  return [t.slice(0, cut > 40 ? cut : 90) + '…', t];
}

// Shared tasks: the same task in more than one of someone's sets (same shared_key, e.g. "slack" for Studio Lead and Sales).
// The person sees it once, and checking it checks every copy, so each set's score stays right.
// Only counts when the copies are in different sets; number tasks are never shared.
function peersOf(r) {
  if (!r || !r.shared_key || isNum(r)) return [r];
  const p = tk.rows.filter(x => x.shared_key === r.shared_key && !isNum(x));
  return new Set(p.map(x => x.position_id)).size > 1 ? p : [r];
}
// The Day view's list: shared tasks once, then each set's own tasks
function dayItems(day) {
  const groups = positions.filter(p => tk.rows.some(r => r.position_id === p.id)), seen = new Set(), shared = [];
  const cols = groups.map(g => ({ g, items: [] }));
  cols.forEach(c => tk.rows.filter(r => r.position_id === c.g.id).sort(byFreq).forEach(r => {
    const peers = peersOf(r);
    if (peers.length < 2) { c.items.push({ r, peers }); return; }
    if (seen.has(r.shared_key)) return;
    seen.add(r.shared_key); shared.push({ r, peers });
  }));
  const done = it => it.peers.every(x => !!doneDate(x, day));
  return { shared, cols, done, all: shared.concat(...cols.map(c => c.items)) };
}

// Each task opens where the work happens. Matched on the task's words; internal pages only when this person can open them.
const TASK_LINKS = [
  [/member success/i, '#members', 'Open report', 'members'],
  [/leads tab|speed to lead/i, '#members', 'Open leads', 'members', 'lead'],
  [/supplies/i, '#supplies', 'Open supplies', 'supplies'],
  [/outlook/i, 'https://outlook.office.com/mail/', 'Open Outlook']];
function taskLink(r) {
  const m = TASK_LINKS.find(x => x[0].test(r.title || ''));
  if (!m || (m[3] && !canPage(m[3]))) return '';
  return m[1].startsWith('#') ? `<a class="tk-link" href="${m[1]}"${m[4] ? ` data-golink="${m[4]}"` : ''}>${m[2]}</a>`
    : `<a class="tk-link" href="${m[1]}" target="_blank" rel="noopener">${m[2]} <span aria-hidden="true">↗</span></a>`;
}

// "Ensure all sessions from yesterday were properly logged off": how many of yesterday's sessions are still open in ClubReady,
// from the Booking Events Log the morning bot loads (sql/task_shared.sql). Returns [chip html, list html].
const isLogoffTask = r => /logged off/i.test(r.title || '') && /yesterday/i.test(r.title || '');
function logoffInfo(r, day) {
  if (!isLogoffTask(r) || !tk.sess) return ['', ''];
  const s = tk.sess[addDays(day, -1)];
  if (!s) return ['', ''];
  if (!s.n) return ['<span class="tk-count ok">All logged off ✓</span>', ''];
  const list = (s.list || []).map(x => `<li><b>${esc(x.who || 'Unknown')}</b>${x.at ? ' • ' + esc(x.at) : ''}${x.what ? ` <span>${esc(x.what)}</span>` : ''}</li>`).join('');
  return [`<span class="tk-count warn">${s.n} not logged off</span>`, `<p class="tk-wholbl">Still open in ClubReady from ${fmtDay(addDays(day, -1))}:</p><ul class="tk-who">${list}</ul>${s.n > (s.list || []).length ? `<p class="tk-wholbl">…and ${s.n - s.list.length} more</p>` : ''}`];
}

function renderMine() {
  const td = todayStr(), n = dim(tk.month), ro = tk.uid !== ME.id, ym = ymd(tk.month).slice(0, 8);
  if (tk.blocked) { $('taskBody').innerHTML = '<p class="lead">You can only see task checklists for your own team.</p>'; return; }
  if (!tk.rows.length) { $('taskBody').innerHTML = `${ro ? `<h3>${esc(tk.who)}</h3>` : ''}<p class="lead empty none">No tasks assigned yet.${ro ? '' : ' The owner assigns task sets by position.'}</p>`; return; }
  const groups = positions.filter(p => tk.rows.some(r => r.position_id === p.id));
  const box = (r, d) => `<input type="checkbox" data-t="${r.id}" data-d="${d}" aria-label="${esc(splitTitle(r.title)[0])} ${d}" ${tk.done.has(r.id + '|' + d) ? 'checked' : ''} ${canTick(d) ? '' : 'disabled'}>`;
  // Day view box: weekly/monthly tasks count as done if checked any day in their week/month
  const pbox = (r, d) => { const dd = doneDate(r, d);
    if (isNum(r)) return `<input type="number" inputmode="decimal" step="any" min="0" class="tk-num${dd ? ' has' : ''}" data-num="${r.id}" data-d="${dd || d}" value="${dd ? numFmt(tk.vals[r.id + '|' + dd]) : ''}" placeholder="#" aria-label="${esc(splitTitle(r.title)[0])}" ${canTick(dd || d) ? '' : 'disabled'}>`;
    return `<input type="checkbox" data-t="${r.id}" data-d="${dd || d}" aria-label="${esc(splitTitle(r.title)[0])}" ${dd ? 'checked' : ''} ${canTick(dd || d) ? '' : 'disabled'}>`; };
  const ftag = (r, d) => { if (fq(r) === 'daily') return ''; const dd = doneDate(r, d), [, end] = periodOf(r, d);
    return `<span class="tk-freq">${fq(r) === 'weekly' ? 'This week' : 'This month'}${dd ? (dd !== d ? ' \u2022 done ' + fmtDay(dd).split(',')[0] : '') : ' \u2022 by ' + fmtDay(end)}</span>`; };
  let h = '<div class="stats" id="tkStats"></div>';
  if (tk.mode === 'day') {
    const day = tk.day, isDone = r => !!doneDate(r, day);
    // Day off (not a usual work day): show nothing, unless they already checked something that day or chose to show tasks
    if (!worksOn(tk.uid, day) && !tk.showOff.has(tk.uid + '|' + day) && !tk.rows.some(r => tk.done.has(r.id + '|' + day))) {
      const wkd = new Date(day + 'T00:00').toLocaleDateString('en-US', { weekday: 'long' }), tv = onVac(tk.uid, day);
      $('taskBody').innerHTML = `<div class="tk-off${tv ? ' vac' : ''}">${ro ? `<h3 style="margin:0 0 .4rem">${esc(tk.who)}</h3>` : ''}<b>${tv ? '🌴 Time off' : 'Day off'}</b><p>${tv ? `${ro ? esc(tk.who.split(' ')[0]) + ' is' : 'You\u2019re'} on approved time off ${dayWord(day)}, so there are no tasks and it doesn\u2019t count against the monthly score.` : `${ro ? esc(tk.who.split(' ')[0]) + ' doesn\u2019t' : 'You don\u2019t'} usually work ${wkd}s, so there are no tasks ${dayWord(day)}.`}</p>` +
        (canTick(day) ? `<button type="button" class="linkish" data-showoff="1">${ro ? 'They worked? Show tasks anyway' : 'Picked up a shift? Show tasks anyway'}</button>` : '') + '</div>';
      return;
    }
    const D = dayItems(day), itDone = D.done, multi = D.cols.length > 1;
    // A shared task's box checks every copy (see the change handler); it shows as done once all copies are done
    const ibox = it => { const r = it.r; if (isNum(r) || it.peers.length < 2) return pbox(r, day);
      const dd = doneDate(r, day), all = itDone(it);
      return `<input type="checkbox" data-t="${r.id}" data-d="${all ? dd : day}" aria-label="${esc(splitTitle(r.title)[0])}" ${all ? 'checked' : ''} ${canTick(all ? dd : day) ? '' : 'disabled'}>`; };
    const item = it => {
      const r = it.r, [head, more] = splitTitle(r.title), open = tk.open.has(r.id), [chip, who] = logoffInfo(r, day);
      const sets = it.peers.length > 1 ? `<span class="tk-sets">${it.peers.map(x => esc((positions.find(p => p.id === x.position_id) || {}).name || '')).filter(Boolean).join(' · ')}</span>` : '';
      const extra = (more ? `<p>${esc(more)}</p>` : '') + who;
      return `<div class="tk${itDone(it) ? ' done' : ''}${canTick(day) ? '' : ' ro'}" data-row-t="${r.id}"><label class="tk-main">${ibox(it)}<span class="tk-title">${esc(head)}${ftag(r, day)}${chip}${sets}</span></label>` +
        `<span class="tk-side">${taskLink(r)}${extra ? `<button type="button" class="tk-more" data-more="${r.id}" aria-expanded="${open}">${open ? 'Hide' : who && !more ? 'Who' : 'Details'}</button>` : ''}</span>` +
        (extra ? `<div class="tk-detail"${open ? '' : ' hidden'}>${extra}</div>` : '') + '</div>';
    };
    const sec = (title, sub, items) => { const left = items.filter(it => !itDone(it));
      return `<section class="tk-sec"><h3 class="sub tk-group">${title} <span>${sub ? sub + ' • ' : ''}${items.length - left.length} of ${items.length} done</span></h3>` +
        (left.length ? `<div class="tk-list">${left.map(item).join('')}</div>` : '<p class="tk-clear">All clear here ✓</p>') + '</section>'; };
    if (D.shared.length) h += sec('Shared', 'in more than one of ' + (ro ? 'their' : 'your') + ' sets, check once', D.shared);
    h += `<div class="tk-cols${multi ? ' multi' : ''}">` + D.cols.filter(c => c.items.length).map(c => sec(esc(c.g.name), '', c.items)).join('') + '</div>';
    const doneItems = D.all.filter(itDone);
    if (doneItems.length) h += `<details class="tk-donebox" id="tkDoneBox"${tk.doneOpen ? ' open' : ''}><summary>Done ${day === td ? 'today' : dayWord(day)} <span>${doneItems.length}</span></summary><div class="tk-list">${doneItems.map(item).join('')}</div></details>`;
  } else {
    const days = Array.from({ length: n }, (_, i) => i + 1), ds = d => ym + String(d).padStart(2, '0'), offD = d => !worksOn(tk.uid, ds(d)), vacD = d => onVac(tk.uid, ds(d));
    const cls = d => [ds(d) === td ? 'td' : '', vacD(d) ? 'vac' : offD(d) ? 'off' : ''].filter(Boolean).join(' ');
    h += `<div class="cal-wrap"><table class="tg"><thead><tr><th class="tt">Task</th>${days.map(d => `<th class="${cls(d)}"${vacD(d) ? ' title="Approved time off"' : offD(d) ? ' title="Day off"' : ''}>${d}</th>`).join('')}</tr></thead><tbody>` +
      groups.map(g => `<tr class="grp"><td colspan="${n + 1}"><span>${esc(g.name)}</span></td></tr>` + tk.rows.filter(r => r.position_id === g.id).sort(byFreq).map(r => `<tr><td class="tt" title="${esc(r.title)}">${esc(splitTitle(r.title)[0])}${fq(r) !== 'daily' ? ` <span class="tk-freq">${FREQ[fq(r)]}</span>` : ''}</td>${days.map(d => offD(d) && !tk.done.has(r.id + '|' + ds(d)) ? `<td class="${cls(d)}"></td>` : `<td class="${cls(d)}">${isNum(r) ? `<span class="tg-val">${tk.done.has(r.id + '|' + ds(d)) ? (numFmt(tk.vals[r.id + '|' + ds(d)]) || '✓') : ''}</span>` : box(r, ds(d))}</td>`).join('')}</tr>`).join('')).join('') + '</tbody></table></div>';
  }
  $('taskBody').innerHTML = h; paintStats();
  const db_ = $('tkDoneBox'); if (db_) db_.ontoggle = () => { tk.doneOpen = db_.open; };
}

function mtd(done, today, n, cur = isCur(), el = elapsed()) {
  const days = cur ? el - 1 : el, dn = cur ? done - today : done;
  return days > 0 && n ? Math.round(100 * dn / (n * days)) : null;
}

function paintStats() {
  const ids = new Set(tk.rows.map(r => r.id)), td = todayStr(), perDay = {}; let m = 0, t = 0;
  tk.done.forEach(k => { const [id, d] = k.split('|'); if (ids.has(id)) { m++; perDay[d] = (perDay[d] || 0) + 1; if (d === td) t++; } });
  const n = tk.rows.length, tp = n ? Math.round(100 * t / n) : 0, mp = mtd(m, t, n), el = $('tkStats');
  if (!el) return;
  const cur = isCur(), past = cur ? elapsed() - 1 : elapsed(), full = Object.entries(perDay).filter(([d, c]) => c >= n && (!cur || d < td)).length;
  const mon = tk.month.toLocaleString('en-US', { month: 'short' });
  const range = past > 0 ? (past === 1 ? `${mon} 1` : `${mon} 1–${past}`) : '';
  const sc = tk.score, scoreOn = sc !== undefined && sc !== null;
  const monthLine = scoreOn
    ? (sc.pct !== null ? `${cur ? 'Earlier this month' : 'This month'}${range ? ` (${range})` : ''}: <b>${sc.pct}%</b> of tasks done <span class="muted">\u2022 days on approved time off don\u2019t count</span>` : 'Your monthly score starts tomorrow.')
    : past > 0
    ? `${cur ? 'Earlier this month' : 'This month'} (${range}): <b>${mp}%</b> of tasks done • <b>${full} of ${past}</b> days fully done`
    : 'Your monthly score starts tomorrow.';
  const doneOn = d => tk.rows.filter(r => doneDate(r, d)).length;
  tk.ro = tk.uid !== ME.id;
  const who = tk.uid !== ME.id ? `<h3 style="margin:0 0 .6rem">${esc(tk.who)}</h3>` : '';
  if (tk.mode === 'day') {
    // Counts what's on screen: a shared task counts once
    const D = dayItems(tk.day), n = D.all.length, dn = D.all.filter(D.done).length;
    const all = n && dn >= n, dp = n ? Math.round(100 * dn / n) : 0, w = dayWord(tk.day), isToday = tk.day === td;
    el.innerHTML = who + (all ? `<div class="tk-party" role="status"><span class="tk-party-emoji" aria-hidden="true">\uD83C\uDF89</span><div><b>All done ${w}!</b><small>${n} of ${n} tasks checked off. Nice work.</small></div></div>` : '') +
      `<div class="tk-progress"><div class="tk-today"><b>${dn} of ${n}</b> done ${w}</div><div class="meter tk-meter"><i style="width:${Math.min(dp, 100)}%"></i></div></div><p class="tk-month">${monthLine}</p>` +
      (isToday ? '' : `<p class="tk-month">\uD83D\uDD12 ${canTick(tk.day) ? `This day is locked for ${tk.ro ? esc(tk.who.split(' ')[0]) : 'staff'}, but you can fix it. Changes count toward ${tk.ro ? 'their' : 'your'} grade.` : `This day is locked. If something needs to be fixed, ask ${ME.role === 'manager' ? 'an owner' : 'your manager'}.`}</p>`) +
      (!worksOn(tk.uid, tk.day) ? `<p class="tk-month">Not a scheduled work day${tk.ro ? ' for ' + esc(tk.who.split(' ')[0]) : ''}, so ${isToday ? 'today' : 'this day'} doesn\u2019t count toward the monthly score.</p>` : '');
    return;
  }
  if (cur) {
    t = doneOn(td); const all = n && t >= n, tp = n ? Math.round(100 * t / n) : 0;
    el.innerHTML = who + (all ? `<div class="tk-party" role="status"><span class="tk-party-emoji" aria-hidden="true">🎉</span><div><b>All done for today!</b><small>${n} of ${n} tasks checked off. Nice work.</small></div></div>` : '') +
      `<div class="tk-progress"><div class="tk-today"><b>${t} of ${n}</b> done today</div><div class="meter tk-meter"><i style="width:${Math.min(tp, 100)}%"></i></div></div><p class="tk-month">${monthLine}</p>`;
  } else {
    el.innerHTML = who + `<div class="tk-progress"><div class="tk-today">${monthLine}</div><div class="meter tk-meter"><i style="width:${Math.min((scoreOn ? sc.pct : mp) || 0, 100)}%"></i></div></div>`;
  }
}

// ---------- Team overview ----------
async function loadOverview() {
  const td = todayStr(), day = tk.day, mon = ymd(tk.month);
  const [pe, pp, sc] = await Promise.all([db.from('profiles').select('id,full_name,email,location_id').is('removed_at', null).order('full_name'), db.from('profile_positions').select('*'),
    db.rpc('task_scores', { p_month: mon, p_day: day, p_today: td })]);
  let ov = sc, ovDay = null;
  if (sc.error) {   // task_frequency.sql not run yet: use the old counts
    const calls = [db.rpc('task_overview', { p_month: mon, p_today: td })];
    if (day !== td) calls.push(db.rpc('task_overview', { p_month: mon, p_today: day }));
    [ov, ovDay] = await Promise.all(calls);
  } else (sc.data || []).forEach(x => { x.assigned = x.total; x.done_today = x.done_day; });
  const stat = {}, dstat = {}, pos = {};
  (ov.data || []).forEach(x => stat[x.user_id] = x);
  ((ovDay || ov).data || []).forEach(x => dstat[x.user_id] = x);
  if (ME.role === 'manager') tk.studio = ME.location_id || '';
  (pp.data || []).forEach(x => (pos[x.user_id] = pos[x.user_id] || []).push((positions.find(p => p.id === x.position_id) || {}).name));
  const people = (pe.data || []).filter(u => !tk.studio || u.location_id === tk.studio).map(u => {
    const s = stat[u.id], n = s && s.assigned ? s.assigned : 0, dn = n ? Math.min((dstat[u.id] || {}).done_today || 0, n) : 0;
    return { u, sets: pos[u.id] || [], n, dn, pct: !n ? null : sc.error ? mtd(s.done_month, s.done_today, n) : s.pct, st: !n ? 'none' : dn >= n ? 'done' : onVac(u.id, day) ? 'vac' : !worksOn(u.id, day) ? 'off' : dn > 0 ? 'prog' : 'zero' };
  }).filter(r => sc.error || stat[r.u.id]);   // the database only returns people this person may see
  tk.ov = people; renderOverview();
}

function renderOverview() {
  const day = tk.day, past = day !== todayStr(), w = dayWord(day), people = tk.ov || [];
  const ORDER = { zero: 0, prog: 1, done: 2, vac: 3, off: 4 }, LBL = { zero: past ? 'Not done' : 'Not started', prog: past ? 'Partly done' : 'In progress', done: 'All done', vac: '🌴 Time off', off: past ? 'Not scheduled' : 'Off today' };
  const active = people.filter(r => r.st !== 'none').sort((a, b) => ORDER[a.st] - ORDER[b.st] || a.dn / a.n - b.dn / b.n || (a.pct ?? 999) - (b.pct ?? 999) || String(a.u.full_name).localeCompare(b.u.full_name));
  const none = people.filter(r => r.st === 'none');
  const cnt = k => active.filter(r => r.st === k).length;
  const wp = active.filter(r => r.pct !== null), avg = wp.length ? Math.round(wp.reduce((n, r) => n + r.pct, 0) / wp.length) : null;
  if (!active.some(r => tk.ovFilter === 'all' || r.st === tk.ovFilter)) tk.ovFilter = 'all';
  const shown = active.filter(r => tk.ovFilter === 'all' || r.st === tk.ovFilter);
  const chip = (k, label, n) => `<button class="ov-chip ${k}${tk.ovFilter === k ? ' on' : ''}" data-ovf="${k}"><b>${n}</b> ${label}</button>`;
  const ini = u => esc((u.full_name || u.email || '?').split(/\s+/).map(x => x[0]).slice(0, 2).join('').toUpperCase());
  let h = !active.length ? '<p class="lead">No one has tasks assigned yet.' + (ME.role === 'owner' ? ' Set them up in <button class="linkish" data-gotab="manage">Manage task sets</button>.' : '') + '</p>' :
    `<div class="ov-chips">${chip('all', 'everyone', active.length)}${chip('zero', LBL.zero.toLowerCase(), cnt('zero'))}${chip('prog', LBL.prog.toLowerCase(), cnt('prog'))}${chip('done', 'all done', cnt('done'))}${cnt('vac') ? chip('vac', 'on time off', cnt('vac')) : ''}${cnt('off') ? chip('off', past ? 'not scheduled' : 'off today', cnt('off')) : ''}` +
    (avg !== null ? `<span class="ov-avg">Team average this month: <b>${avg}%</b></span>` : '') + `</div>
    <p class="lead ov-lead">Who still has tasks left ${w}. Tap a person to open their checklist${past ? ' for that day' : ''}.</p>
    <div class="ov-list">` + shown.map(r => `<button class="ov-row" data-row="${r.u.id}">
      <span class="ov-ava">${ini(r.u)}</span>
      <span class="ov-who"><b>${esc(r.u.full_name || r.u.email)}</b><small>${esc(studio(r.u.location_id))} • ${esc(r.sets.join(', '))}</small></span>
      <span class="ov-day"><span class="ov-pill ${r.st}">${LBL[r.st]}</span><span class="ov-count">${r.dn} of ${r.n}</span><span class="meter ov-bar"><i style="width:${Math.round(100 * r.dn / r.n)}%"></i></span></span>
      <span class="ov-month"><small>This month</small><b>${r.pct === null ? '–' : r.pct + '%'}</b></span>
    </button>`).join('') + '</div>';
  if (none.length) h += `<div class="ov-none"><b>No tasks assigned:</b> ${none.map(r => esc(r.u.full_name || r.u.email)).join(', ')}.` +
    (ME.role === 'owner' ? ` <button class="quiet sm" data-gotab="manage">Assign in Manage task sets</button>` : ' Ask the owner to assign a task set.') + '</div>';
  $('taskBody').innerHTML = h;
}

// ---------- Manage task sets ----------
const normTitle = t => String(t).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const fixSpacing = t => String(t).replace(/([a-z][.!?])([A-Z])/g, '$1 $2');
const posList = pid => templates.filter(x => x.position_id === pid).sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || String(a.id).localeCompare(String(b.id)));

// Shared-task picker: Not shared, the shared names already in use, or a new one
function shareOpts(t) {
  const keys = [...new Set(templates.map(x => x.shared_key).filter(Boolean))].sort();
  return `<option value="">Not shared</option>` + keys.map(k => `<option value="${esc(k)}" ${t.shared_key === k ? 'selected' : ''}>Shared: ${esc(k)}</option>`).join('') + '<option value="__new">New shared name…</option>';
}

async function loadManage() {
  const [pe, pp] = await Promise.all([db.from('profiles').select('id,full_name,email').is('removed_at', null).order('full_name'), db.from('profile_positions').select('*')]);
  tk.mg = { pe: pe.data || [], pp: pp.data || [] };
  renderManage();
}

function renderManage() {
  const { pe, pp } = tk.mg || { pe: [], pp: [] };
  const has = new Set(pp.map(x => x.user_id + '|' + x.position_id));
  const card = p => {
    const list = posList(p.id), seen = {}, ppl = pp.filter(x => x.position_id === p.id).length;
    list.forEach(t => { const k = normTitle(t.title); seen[k] = (seen[k] || 0) + 1; });
    const dups = list.filter(t => seen[normTitle(t.title)] > 1).length;
    const row = (t, i) => {
      if (tk.edit === t.id) return `<li class="mg-row editing"><textarea id="mgEdit" rows="3" aria-label="Edit task">${esc(t.title)}</textarea><div class="mg-editbar"><small>Enter to save • Esc to cancel • Tip: "Short title: details" keeps long tasks tidy</small><button class="quiet sm" data-cancel="1">Cancel</button><button class="sm" data-save="${t.id}">Save</button></div></li>`;
      const [head, more] = splitTitle(t.title), dup = seen[normTitle(t.title)] > 1, typo = fixSpacing(t.title) !== t.title;
      return `<li class="mg-row${dup ? ' dup' : ''}"><span class="mg-num">${i + 1}</span>
        <span class="mg-text" data-edit="${t.id}" title="Click to edit"><span class="mg-head">${esc(head)}</span>${more ? `<span class="mg-more">${esc(more)}</span>` : ''}
          ${dup ? '<span class="mg-badge">Duplicate</span>' : ''}${typo ? `<button class="mg-badge soft" data-fix="${t.id}" title="Add the missing space after the period">Fix spacing</button>` : ''}</span>
        <span class="mg-side"><select class="mg-freq" data-kind="${t.id}" aria-label="Checkbox or number">${Object.entries(KIND).map(([v, l]) => `<option value="${v}" ${(t.kind || 'check') === v ? 'selected' : ''}>${l}</option>`).join('')}</select>${'shared_key' in t ? `<select class="mg-freq${t.shared_key ? ' on' : ''}" data-share="${t.id}" aria-label="Shared with another set" title="Same shared name in two sets = people with both sets see it once">${shareOpts(t)}</select>` : ''}<select class="mg-freq" data-freq="${t.id}" aria-label="How often">${Object.entries(FREQ).map(([v, l]) => `<option value="${v}" ${fq(t) === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
        <span class="mg-acts"><button class="mg-ic" data-move="-1" data-id="${t.id}" aria-label="Move up" ${i === 0 ? 'disabled' : ''}>↑</button><button class="mg-ic" data-move="1" data-id="${t.id}" aria-label="Move down" ${i === list.length - 1 ? 'disabled' : ''}>↓</button><button class="mg-ic" data-edit="${t.id}" aria-label="Edit">✎</button><button class="mg-ic del" data-rm="${t.id}" aria-label="Remove">✕</button></span></span></li>`;
    };
    return `<details class="mg-pos" data-pos="${p.id}"${tk.openPos.has(p.id) ? ' open' : ''}><summary><span class="mg-name">${esc(p.name)}</span><span class="mg-meta">${list.length} task${list.length === 1 ? '' : 's'} • ${ppl} ${ppl === 1 ? 'person' : 'people'}</span>${dups ? `<span class="mg-badge">${dups} duplicates</span>` : ''}</summary>
      <div class="mg-posbar"><button type="button" class="quiet sm" data-rename="${p.id}">Rename set</button></div>
      ${list.length ? `<ol class="mg-list">${list.map(row).join('')}</ol>` : '<p class="lead" style="margin:.5rem 0 1rem">No tasks yet. Add some below.</p>'}
      <div class="mg-add"><textarea data-add="${p.id}" rows="3" placeholder="Add tasks, one per line"></textarea><div class="mg-addbar"><small data-hint="${p.id}"></small><select class="mg-freq" data-addfreq="${p.id}" aria-label="How often for new tasks">${Object.entries(FREQ).map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select><button class="sm" data-addbtn="${p.id}">Add tasks</button></div></div></details>`;
  };
  $('taskBody').innerHTML = '<p class="lead">Tap a position to open it. Click any task to edit it, use the arrows to reorder. Removing a task keeps its past check-offs, and you can undo it.</p>' +
    `<div class="mg-tools"><button class="quiet sm" data-expand="1">Open all</button><button class="quiet sm" data-expand="0">Close all</button></div>` +
    positions.map(card).join('') +
    '<div class="mg-newpos"><input id="newPos" placeholder="New position, e.g. Sales" aria-label="New position name"><button class="sm" id="addPos">Add position</button></div>' +
    `<h3 class="sub" style="margin-top:2rem">Who gets which set</h3><p class="lead" style="margin-bottom:.8rem">Tick a box to give someone that position’s checklist.</p><div class="cal-wrap"><table class="tg mg-who"><thead><tr><th class="tt">Person</th>${positions.map(p => `<th>${esc(p.name)}</th>`).join('')}</tr></thead><tbody>` +
    pe.map(u => `<tr><td class="tt">${esc(u.full_name || u.email)}</td>${positions.map(p => `<td><input type="checkbox" data-u="${u.id}" data-p="${p.id}" aria-label="${esc(p.name)} for ${esc(u.full_name || u.email)}" ${has.has(u.id + '|' + p.id) ? 'checked' : ''}></td>`).join('')}</tr>`).join('') + '</tbody></table></div>' +
    `<p class="lead" style="margin-top:1.5rem">Work days are set on each person\u2019s card on the <a href="#team">Team</a> page. Tasks only count on the days someone works.</p>`;
  const ed = $('mgEdit'); if (ed) { ed.focus(); ed.setSelectionRange(ed.value.length, ed.value.length); }
}

async function saveTitle(id, title) {
  title = title.trim(); if (!title) return;
  const { error } = await db.from('task_templates').update({ title }).eq('id', id);
  if (error) { alert('Could not save that. ' + error.message); return; }
  const t = templates.find(x => x.id === id); if (t) t.title = title;
  tk.edit = null; renderManage(); toast('Saved');
}

async function moveTask(id, dir) {
  const t = templates.find(x => x.id === id); if (!t) return;
  const list = posList(t.position_id), i = list.indexOf(t), j = i + dir;
  if (j < 0 || j >= list.length) return;
  [list[i], list[j]] = [list[j], list[i]];
  const changed = list.map((x, k) => ({ x, o: k + 1 })).filter(({ x, o }) => x.sort_order !== o);
  changed.forEach(({ x, o }) => x.sort_order = o);
  renderManage();
  const res = await Promise.all(changed.map(({ x, o }) => db.from('task_templates').update({ sort_order: o }).eq('id', x.id)));
  const bad = res.find(r => r.error); if (bad) { alert('Could not save the new order. ' + bad.error.message); loadTasks(); }
}

async function removeTask(id) {
  const t = templates.find(x => x.id === id); if (!t) return;
  const { error } = await db.from('task_templates').update({ active: false }).eq('id', id);
  if (error) { alert('Could not remove that. ' + error.message); return; }
  templates = templates.filter(x => x !== t); renderManage();
  toast(`Removed “${splitTitle(t.title)[0]}”`, async () => {
    const r = await db.from('task_templates').update({ active: true }).eq('id', id);
    if (r.error) { alert('Could not undo. ' + r.error.message); return; }
    templates.push(t); if (tk.tab === 'manage') renderManage();
  });
}


$('taskTabs').onclick = e => { const b = e.target.closest('[data-tab]'); if (b) { tk.tab = b.dataset.tab; loadTasks(); } };
$('taskBar').onclick = e => {
  const n = e.target.closest('[data-nav]'), m = e.target.closest('[data-mode]'), dy = e.target.closest('[data-day]');
  if (n) { tk.month.setMonth(tk.month.getMonth() + +n.dataset.nav); fitDay(); loadTasks(); }
  if (m) { tk.mode = m.dataset.mode; fitDay(); drawTaskBar(); renderMine(); }
  const pick = e.target.closest('.tk-daylbl');
  if (pick) { const i = $('tkDayPick'); try { i.showPicker(); } catch (_) { i.focus(); } }
  if (dy) goDay(+dy.dataset.day === 0 ? todayStr() : addDays(tk.day, +dy.dataset.day));
};
$('taskBar').onchange = e => {
  if (e.target.id === 'tkStudio') { tk.studio = e.target.value; loadTasks(); }
  if (e.target.id === 'tkDayPick' && e.target.value) goDay(e.target.value > todayStr() ? todayStr() : e.target.value);
};
// Move the Day view to another date; reloads check-offs only when the month changes
function goDay(d) {
  if (d > todayStr()) return;
  const sameMonth = d.slice(0, 7) === ymd(tk.month).slice(0, 7);
  tk.day = d;
  if (tk.tab === 'team') { tk.month = new Date(d.slice(0, 7) + '-01T00:00'); loadTasks(); }
  else if (sameMonth) { drawTaskBar(); renderMine(); }
  else { tk.month = new Date(d.slice(0, 7) + '-01T00:00'); loadTasks(); }
}
$('taskBody').onclick = async e => {
  const t = e.target, at = sel => t.closest(sel), row = at('[data-row]'), more = at('[data-more]');
  if (more) {
    const id = more.dataset.more, open = !tk.open.has(id), d = more.closest('.tk').querySelector('.tk-detail');
    open ? tk.open.add(id) : tk.open.delete(id);
    d.hidden = !open; more.textContent = open ? 'Hide' : 'Details'; more.setAttribute('aria-expanded', String(open));
    return;
  }
  // Task links to portal pages: open the right tab there (the link itself changes the page)
  const gl = at('[data-golink]');
  if (gl) { if (gl.dataset.golink === 'dpr') REP.sub = 'dpr'; else if (gl.dataset.golink === 'lead') { mem.sec = 'lead'; mem.g = SUBS.lead[0][0]; mem.quick = null; } return; }
  const rn = at('[data-rename]');
  if (rn) { const p = positions.find(x => x.id === rn.dataset.rename); const name = p && (prompt('New name for this task set:', p.name) || '').trim();
    if (!name || name === p.name) return;
    const { error } = await db.from('positions').update({ name }).eq('id', p.id);
    if (error) { alert('Could not rename it. ' + error.message); return; }
    p.name = name; toast('Renamed to ' + name); renderManage(); return; }
  if (at('[data-showoff]')) { tk.showOff.add(tk.uid + '|' + tk.day); renderMine(); return; }
  const ovf = at('[data-ovf]'); if (ovf) { tk.ovFilter = ovf.dataset.ovf; renderOverview(); return; }
  const go = at('[data-gotab]'); if (go) { tk.tab = go.dataset.gotab; loadTasks(); return; }
  const fix = at('[data-fix]'); if (fix) { const x = templates.find(y => y.id === fix.dataset.fix); if (x) saveTitle(x.id, fixSpacing(x.title)); return; }
  const mv = at('[data-move]'); if (mv) { if (!mv.disabled) moveTask(mv.dataset.id, +mv.dataset.move); return; }
  const rm = at('[data-rm]'); if (rm) { removeTask(rm.dataset.rm); return; }
  const sv = at('[data-save]'); if (sv) { saveTitle(sv.dataset.save, $('mgEdit').value); return; }
  if (at('[data-cancel]')) { tk.edit = null; renderManage(); return; }
  const ed = at('[data-edit]'); if (ed) { tk.edit = ed.dataset.edit; renderManage(); return; }
  const ex = at('[data-expand]'); if (ex) { tk.openPos = ex.dataset.expand === '1' ? new Set(positions.map(p => p.id)) : new Set(); renderManage(); return; }
  const add = at('[data-addbtn]');
  if (add) {
    const pid = add.dataset.addbtn, have = new Set(posList(pid).map(x => normTitle(x.title))), seen = new Set();
    const all = document.querySelector(`[data-add="${pid}"]`).value.split('\n').map(x => x.trim()).filter(Boolean);
    const lines = all.filter(x => { const k = normTitle(x); if (have.has(k) || seen.has(k)) return false; seen.add(k); return true; });
    if (!lines.length) { if (all.length) toast('Those tasks are already on the list'); return; }
    const base = Math.max(0, ...posList(pid).map(x => x.sort_order || 0)) + 1;
    const freq = (document.querySelector(`[data-addfreq="${pid}"]`) || {}).value || 'daily';
    const { error } = await db.from('task_templates').insert(lines.map((title, i) => Object.assign({ position_id: pid, title, sort_order: base + i }, freq !== 'daily' ? { frequency: freq } : {})));
    if (error) { alert(/frequency/.test(error.message) ? 'Weekly and monthly tasks need the database update first (task_frequency.sql).' : error.message); return; }
    tk.openPos.add(pid);
    toast(`Added ${lines.length} task${lines.length === 1 ? '' : 's'}` + (all.length > lines.length ? ` (skipped ${all.length - lines.length} already on the list)` : ''));
    loadTasks();
  } else if (t.id === 'addPos') {
    const name = $('newPos').value.trim(); if (!name) return;
    const { error } = await db.from('positions').insert({ name }); if (error) { alert(error.message); return; }
    toast('Position added'); loadTasks();
  } else if (row) { tk.mode = 'day'; tk.tab = 'mine'; location.hash = '#tasks/' + row.dataset.row; }
};
// Remember which position cards are open; live count in the add boxes; keyboard shortcuts while editing
$('taskBody').addEventListener('toggle', e => { const d = e.target; if (d.dataset && d.dataset.pos) d.open ? tk.openPos.add(d.dataset.pos) : tk.openPos.delete(d.dataset.pos); }, true);
$('taskBody').addEventListener('input', e => {
  const pid = e.target.dataset.add; if (!pid) return;
  const n = e.target.value.split('\n').map(x => x.trim()).filter(Boolean).length, h = document.querySelector(`[data-hint="${pid}"]`);
  if (h) h.textContent = n ? `${n} task${n === 1 ? '' : 's'} ready to add` : '';
});
$('taskBody').addEventListener('keydown', e => {
  if (e.target.dataset && e.target.dataset.num && e.key === 'Enter') { e.preventDefault(); e.target.blur(); return; }   // Enter saves a number
  if (e.target.id !== 'mgEdit') return;
  if (e.key === 'Escape') { tk.edit = null; renderManage(); }
  else if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); saveTitle(tk.edit, e.target.value); }
});
$('taskBody').onchange = async e => {
  const c = e.target;
  if (c.dataset.kind) {
    const id = c.dataset.kind, { error } = await db.from('task_templates').update({ kind: c.value }).eq('id', id);
    if (error) { alert(/kind/.test(error.message) ? 'Number tasks need the database update first (task_numbers.sql).' : error.message); renderManage(); return; }
    const x = templates.find(y => y.id === id); if (x) x.kind = c.value;
    toast(c.value === 'number' ? 'Now a number task' : 'Now a checkbox task'); return;
  }
  if (c.dataset.num) {   // number tasks: save, change or clear the number
    const k = { user_id: tk.uid, template_id: c.dataset.num, check_date: c.dataset.d }, key = k.template_id + '|' + k.check_date, v = c.value.trim();
    if (v !== '' && !(+v >= 0)) { alert('Please enter a number.'); return; }
    c.disabled = true;
    const had = tk.done.has(key);
    const { error } = v === '' ? (had ? await db.from('task_checks').delete().match(k) : { error: null })
      : had ? await db.from('task_checks').update({ value: +v }).match(k) : await db.from('task_checks').insert(Object.assign({ value: +v }, k));
    c.disabled = false;
    if (error) { alert(/value/.test(error.message) ? 'Number tasks need the database update first (task_numbers.sql).' : tickErr(error.message)); renderMine(); return; }
    if (v === '') { tk.done.delete(key); delete tk.vals[key]; } else { tk.done.add(key); tk.vals[key] = +v; }
    if (v !== '' && !had) toast('Saved');
    renderMine(); if (k.check_date < todayStr()) loadScore().then(paintStats);
    return;
  }
  if (c.dataset.share) {   // shared with other sets: same name = one check covers both
    let v = c.value;
    if (v === '__new') { v = (prompt('Short name for this shared task (e.g. slack, kpis). Give the same name to the matching task in the other set.') || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); if (!v) { renderManage(); return; } }
    const id = c.dataset.share, { error } = await db.from('task_templates').update({ shared_key: v || null }).eq('id', id);
    if (error) { alert(/shared_key/.test(error.message) ? 'Shared tasks need the database update first (sql/task_shared.sql).' : error.message); renderManage(); return; }
    const x = templates.find(y => y.id === id); if (x) x.shared_key = v || null;
    toast(v ? 'Shared as “' + v + '”' : 'Not shared'); renderManage(); return;
  }
  if (c.dataset.freq) {
    const id = c.dataset.freq, { error } = await db.from('task_templates').update({ frequency: c.value }).eq('id', id);
    if (error) { alert(/frequency/.test(error.message) ? 'Weekly and monthly tasks need the database update first (task_frequency.sql).' : error.message); renderManage(); return; }
    const x = templates.find(y => y.id === id); if (x) x.frequency = c.value;
    toast(FREQ[c.value]); return;
  }
  if (c.dataset.t) {
    const k = { user_id: tk.uid, template_id: c.dataset.t, check_date: c.dataset.d };
    // Shared task: check (or uncheck) the copy in every set this person has
    const peers = peersOf(tk.rows.find(x => String(x.id) === c.dataset.t)).filter(Boolean);
    const add = peers.length > 1 ? peers.filter(x => !doneDate(x, k.check_date)).map(x => ({ user_id: tk.uid, template_id: x.id, check_date: k.check_date })) : [k];
    const del = peers.length > 1 ? peers.map(x => [x, doneDate(x, k.check_date)]).filter(([, d]) => d).map(([x, d]) => ({ user_id: tk.uid, template_id: x.id, check_date: d })) : [k];
    c.disabled = true;
    const { error } = c.checked ? (add.length ? await db.from('task_checks').insert(add) : { error: null })
      : (await Promise.all(del.map(m => db.from('task_checks').delete().match(m)))).find(x => x.error) || { error: null };
    c.disabled = false;
    if (error) { c.checked = !c.checked; alert(tickErr(error.message)); return; }
    (c.checked ? add : del).forEach(m => c.checked ? tk.done.add(m.template_id + '|' + m.check_date) : tk.done.delete(m.template_id + '|' + m.check_date));
    if (k.check_date < todayStr()) loadScore().then(paintStats);   // past days change the monthly score
    const card = c.closest('.tk');
    if (card) {   // Today view: let the check animate, then move the task to (or out of) the Done list
      card.classList.add(c.checked ? 'just-done' : 'just-undone');
      const tok = tk.tok = (tk.tok || 0) + 1;   // a quicker second click wins
      setTimeout(() => { if (tk.tok === tok) renderMine(); }, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 420);
    } else if (peers.length > 1) renderMine(); else paintStats();   // month grid: redraw so the other copies tick too
  } else if (c.dataset.u) {
    const k = { user_id: c.dataset.u, position_id: c.dataset.p };
    const { error } = c.checked ? await db.from('profile_positions').insert(k) : await db.from('profile_positions').delete().match(k);
    if (error) { c.checked = !c.checked; alert(error.message); return; }
    if (tk.mg) { tk.mg.pp = tk.mg.pp.filter(x => !(x.user_id === k.user_id && x.position_id === k.position_id)); if (c.checked) tk.mg.pp.push(k); }
    const meta = document.querySelector(`[data-pos="${k.position_id}"] .mg-meta`);
    if (meta && tk.mg) { const n = tk.mg.pp.filter(x => x.position_id === k.position_id).length, tc = posList(k.position_id).length; meta.textContent = `${tc} task${tc === 1 ? '' : 's'} \u2022 ${n} ${n === 1 ? 'person' : 'people'}`; }
  }
};
$('dlgBody').addEventListener('click', e => { const t = e.target.dataset.tasks; if (t) { $('dlg').close(); location.hash = '#tasks/' + t; } });
