// ---------- My performance: your clocked-in time, stretching, open time, contacts and daily tasks ----------
// Data: staff_daily (ClubReady Staff Utilization + Time Clock Payroll, one row per person per day, loaded by the bot),
// staff_contacts_daily (Contact Log counts per person per day) and the portal's own task checklists.
// Everyone sees their own; owners can pick anyone, managers anyone at their studio. The grade card is an A-F summary; no rankings.
const MP = { range: 'week', uid: null, people: null, charts: [] };
const MP_RATE = 5;   // contacts expected per open hour (clocked in but not stretching)
const MP_UTIL_A = 0.75;   // utilization that counts as 100% on the grade card
const MP_RANGES = [['week', 'This week'], ['lastweek', 'Last week'], ['month', 'This month'], ['lastmonth', 'Last month']];
const mpDay = d => ymd(d), mpAdd = (d, n) => { const x = new Date(d + 'T00:00'); x.setDate(x.getDate() + n); return ymd(x); };
const mpMon = d => { const x = new Date(d + 'T00:00'); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return ymd(x); };
function mpSpan() {
  const t = ymd(new Date()), y = mpAdd(t, -1);   // numbers come in each morning for the day before
  if (MP.range === 'week') { const f = mpMon(t); return { from: f, to: y < f ? f : y, label: 'This week' }; }
  if (MP.range === 'lastweek') { const f = mpAdd(mpMon(t), -7); return { from: f, to: mpAdd(f, 6), label: 'Last week' }; }
  if (MP.range === 'month') { const f = t.slice(0, 8) + '01'; return { from: f, to: y < f ? f : y, label: 'This month' }; }
  const lm = new Date(+t.slice(0, 4), +t.slice(5, 7) - 2, 1), f = ymd(lm); return { from: f, to: ymd(new Date(lm.getFullYear(), lm.getMonth() + 1, 0)), label: 'Last month' };
}
// Is this ClubReady name this person? Their ClubReady name if set, else the same name, else same first name + last initial
// ("Dorothy E" for Dorothy Elemento) at their studio.
const mpNorm = s => String(s || '').toLowerCase().replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();
function mpIsMe(p, name, sid) {
  const n = mpNorm(name); if (!n) return false;
  const cr = mpNorm(p.clubready_name), fn = mpNorm(p.full_name);
  if (cr) return n === cr;
  if (n === fn) return true;
  const a = fn.split(' '), b = n.split(' ');
  return a.length > 1 && b.length > 1 && a[0] === b[0] && b[b.length - 1][0] === a[a.length - 1][0] && (!p.location_id || !sid || String(p.location_id) === String(sid));
}
const mpMins = v => { if (v === null || v === undefined || v === '') return null; const n = typeof v === 'number' ? v : parseFloat(String(v).replace(/[,\s]/g, '')); return isNaN(n) ? null : n; };
const mpCol = (data, re) => { if (!data) return null; const k = Object.keys(data).find(x => re.test(x)); return k ? mpMins(data[k]) : null; };
const mpH = m => m === null || m === undefined ? '–' : (Math.round(m / 6) / 10).toFixed(1).replace(/\.0$/, '');   // minutes -> hours, 1 decimal

async function loadMyPerf() {
  if (!MP.uid) MP.uid = ME.id;
  if (!MP.people) {
    const { data } = await db.from('profiles').select('id,full_name,location_id,role,clubready_name').is('removed_at', null).order('full_name');
    const all = (data || []).filter(p => !/\bbot\b/i.test(p.full_name || ''));
    MP.people = ME.role === 'owner' ? all : ME.role === 'manager' ? all.filter(p => p.id === ME.id || myLoc(p.location_id)) : all.filter(p => p.id === ME.id);
    if (!MP.people.some(p => p.id === ME.id)) MP.people.unshift({ id: ME.id, full_name: ME.full_name, location_id: ME.location_id, role: ME.role, clubready_name: ME.clubready_name });
  }
  drawMpBar(); $('mpBody').innerHTML = '<p class="lead loading">Loading…</p>';
  const S = mpSpan(), p = MP.people.find(x => x.id === MP.uid) || MP.people[0];
  // Only this person's rows (by first name; exact matching happens below), paged: Supabase returns at most 1,000 rows per request
  const first = (mpNorm(p.clubready_name) || mpNorm(p.full_name)).split(' ')[0] || '';
  const yday = mpAdd(ymd(new Date()), -1), F = S.from < mpAdd(yday, -60) ? S.from : mpAdd(yday, -60), T = S.to > yday ? S.to : yday;   // streaks look back 60 days
  const all = async (table, cols) => {
    const out = [];
    for (let i = 0; i < 20; i++) {
      let q = db.from(table).select(cols).gte('day', F).lte('day', T).order('day').range(i * 1000, i * 1000 + 999);
      if (first) q = q.ilike('staff_name', first + '%');
      const { data, error } = await q; if (error) return { error };
      out.push(...(data || [])); if (!data || data.length < 1000) break;
    }
    return { data: out };
  };
  const [sd, sc, pp, ck] = await Promise.all([
    all('staff_daily', 'studio_id,day,staff_key,staff_name,util,data,clock_minutes'),
    all('staff_contacts_daily', 'studio_id,day,staff_name,kind,n,made'),
    db.from('profile_positions').select('position_id').eq('user_id', p.id),
    db.from('task_checks').select('template_id,check_date').eq('user_id', p.id).gte('check_date', F).lte('check_date', T).limit(5000)]);
  if (sd.error && /relation|does not exist|schema cache/i.test(sd.error.message)) { $('mpBody').innerHTML = '<p class="lead">My performance needs a one-time setup: run <b>sql/staff_daily.sql</b> in Supabase.</p>'; return; }
  // Daily tasks this person has (weekly and monthly ones are on the Tasks page)
  const mine = new Set((pp.data || []).map(x => x.position_id));
  let daily = typeof templates !== 'undefined' && templates.length ? templates.filter(t => mine.has(t.position_id) && (t.frequency || 'daily') === 'daily') : null;
  if (!daily) { const { data } = mine.size ? await db.from('task_templates').select('id,position_id,frequency').eq('active', true).in('position_id', [...mine]) : { data: [] }; daily = (data || []).filter(t => (t.frequency || 'daily') === 'daily'); }
  const dailyIds = new Set(daily.map(t => t.id));
  // One line per day
  const wide = []; for (let d = F; d <= T; d = mpAdd(d, 1)) wide.push({ d, clock: null, stretch: null, contacts: 0, made: 0, tasks: 0, staffed: false });
  const byD = Object.fromEntries(wide.map(x => [x.d, x])), at = d => byD[d];
  (sd.data || []).filter(r => mpIsMe(p, r.staff_name, r.studio_id)).forEach(r => {
    const x = at(r.day); if (!x) return;
    const clock = r.clock_minutes ?? mpCol(r.data, /^clocked\s*in\s*minutes$/i), svc = mpCol(r.data, /^services\s*provided\s*minutes$/i);
    if (clock !== null) x.clock = (x.clock || 0) + clock; if (svc !== null) x.stretch = (x.stretch || 0) + svc;
  });
  (sc.data || []).filter(r => mpIsMe(p, r.staff_name, r.studio_id)).forEach(r => { const x = at(r.day); if (x) { x.contacts += r.n || 0; x.made += r.made || 0; } });
  (ck.data || []).filter(c => dailyIds.has(c.template_id)).forEach(c => { const x = at(c.check_date); if (x) x.tasks++; });
  wide.forEach(x => {
    x.worked = (x.clock || 0) > 0 || x.tasks > 0;
    x.open = x.clock !== null ? Math.max(0, x.clock - (x.stretch || 0)) : null;
    x.goal = x.open !== null ? Math.round(x.open / 60 * MP_RATE) : null;
    x.assigned = x.worked ? dailyIds.size : 0;
  });
  const days = wide.filter(x => x.d >= S.from && x.d <= S.to);
  MP.data = { S, p, days, streaks: mpStreaks(wide.filter(x => x.d <= yday), dailyIds.size), nTasks: dailyIds.size, matched: (sd.data || []).some(r => mpIsMe(p, r.staff_name, r.studio_id)) };
  drawMyPerf();
}

// Streaks: work days in a row (days clocked in; days off don't break a streak) hitting the contact goal,
// and finishing every daily task. Current streak runs up to the latest work day; best is the longest in the last 60 days.
function mpStreaks(wide, nTasks) {
  const W = wide.filter(x => (x.clock || 0) > 0);
  const run = ok => { let cur = 0, best = 0, n = 0; W.forEach(x => { n = ok(x) ? n + 1 : 0; best = Math.max(best, n); }); for (let i = W.length - 1; i >= 0 && ok(W[i]); i--) cur++; return { cur, best }; };
  return { contacts: run(x => x.goal > 0 && x.contacts >= x.goal), tasks: nTasks ? run(x => x.tasks >= nTasks) : null, any: W.length > 0 };
}
function mpStreakHtml(st) {
  if (!st || !st.any) return '';
  const one = (label, r) => `<span class="mpsk${r.cur ? ' on' : ''}">${r.cur ? '\uD83D\uDD25 ' : ''}<b>${r.cur}-day</b> ${label} streak <small>best ${r.best}</small></span>`;
  return `<div class="mp3-streaks" title="Work days in a row, counting only days clocked in (days off never break a streak). Best is the longest in the last 60 days.">` + one('contact', st.contacts) + (st.tasks ? one('checklist', st.tasks) : '') + '</div>';
}

// Grade card: contact goal, checklist and utilization, each out of 100 and worth the same.
// Going over a goal still counts as 100. A part with nothing to grade (like no daily tasks) is left out of the average.
const mpLetter = n => n >= 90 ? 'A' : n >= 80 ? 'B' : n >= 70 ? 'C' : n >= 60 ? 'D' : 'F';
const mpScore = v => v === null ? null : Math.round(Math.max(0, Math.min(1, v)) * 100);
function mpGrade(cpct, tpct, util) {
  const c = mpScore(cpct), t = mpScore(tpct), u = mpScore(util === null ? null : util / MP_UTIL_A), have = [c, t, u].filter(n => n !== null);
  return { c, t, u, n: have.length ? Math.round(have.reduce((a, n) => a + n, 0) / have.length) : null };
}
const mpBadge = (n, big) => `<b class="mpg-l${big ? ' big' : ''} ${n === null ? 'na' : mpLetter(n).toLowerCase()}">${n === null ? '–' : mpLetter(n)}</b>`;

function drawMpBar() {
  const pick = MP.people && MP.people.length > 1 ? `<select id="mpWho" aria-label="Person">${MP.people.map(p => `<option value="${p.id}" ${p.id === MP.uid ? 'selected' : ''}>${esc(p.full_name || 'Unnamed')}${p.id === ME.id ? ' (you)' : ''}</option>`).join('')}</select>` : '';
  $('mpBar').innerHTML = `${pick}<span class="tabs toseg" role="group" aria-label="Time frame">${MP_RANGES.map(([k, l]) => `<button type="button" data-mpr="${k}" class="${MP.range === k ? 'on' : ''}">${l}</button>`).join('')}</span>`;
}

// One summary card (grade, then contacts, checklist and utilization side by side), then one line per day.
function drawMyPerf() {
  const { S, p, days, nTasks, matched } = MP.data, W = days.filter(x => x.worked);
  const sum = k => days.reduce((n, x) => n + (x[k] || 0), 0);
  const clock = sum('clock'), stretch = sum('stretch'), open = sum('open'), contacts = sum('contacts'), goal = sum('goal'), assigned = sum('assigned'), tasks = Math.min(sum('tasks'), assigned);
  const util = clock ? stretch / clock : null, cpct = goal ? contacts / goal : null, tpct = assigned ? tasks / assigned : null;
  const first = String(p.full_name || '').split(' ')[0], you = p.id === ME.id, who = you ? 'You' : esc(first);
  const note = !matched ? `<p class="lead">No ClubReady hours found for ${you ? 'you' : esc(first)} in this time frame yet.${ME.role === 'owner' ? ` If ${you ? 'your' : 'their'} name is spelled differently in ClubReady, it needs to be linked once (profiles.clubready_name in Supabase).` : ''} Hours and stretching come in each morning for the day before.</p>` : '';
  const g = clock ? mpGrade(cpct, tpct, util) : { c: null, t: null, u: null, n: null };   // no grade until there are clocked-in hours
  const bar = (n, cls) => `<div class="mp3-bar" aria-hidden="true"><i class="${cls}" style="width:${Math.max(0, Math.min(100, n || 0)).toFixed(1)}%"></i></div>`;
  const tone = n => n === null ? 'na' : n >= 90 ? 'ok' : n >= 60 ? 'mid' : 'lo';
  const stat = (label, n, big, small, line, w) => `<div class="mp3-stat"><div class="mp3-sh">${mpBadge(n)}<span>${label}</span></div><div class="mp3-num"><b>${big}</b>${small ? ` <span>${small}</span>` : ''}</div>${bar(w, tone(n))}<p>${line}</p></div>`;
  const left = goal - contacts, dayN = `${W.length} day${W.length === 1 ? '' : 's'} worked`;
  const top = `<section class="mp2-card mp3">
    <div class="mp3-head">${mpBadge(g.n, true)}<div class="mp3-who"><h3>${esc(p.full_name || '')}</h3><p>${g.n !== null ? `<b>${g.n}% overall</b> • ` : ''}${fmt(S.from)}${S.to !== S.from ? ' – ' + fmt(S.to) : ''} • ${dayN}</p></div>${mpStreakHtml(MP.data.streaks)}</div>
    <div class="mp3-stats">
      ${stat('Contacts', g.c, contacts, goal ? `of ${goal} goal` : '', !goal ? 'No contact goal yet' : left > 0 ? `${left} more to hit the goal` : 'Goal hit ✓', (cpct || 0) * 100)}
      ${stat('Checklist', g.t, assigned ? tasks : '–', assigned ? `of ${assigned} tasks` : '', assigned ? `${Math.round(tpct * 100)}% done` : nTasks ? 'No work days yet' : 'No daily tasks assigned', (tpct || 0) * 100)}
      ${stat('Utilization', g.u, util === null ? '–' : Math.round(util * 100) + '%', util === null ? '' : `of ${Math.round(MP_UTIL_A * 100)}% goal`, util === null ? 'No hours yet' : `${mpH(stretch)} of ${mpH(clock)} hours stretching`, (util || 0) / MP_UTIL_A * 100)}
    </div>
    <details class="mp3-how"><summary>How this works</summary>
      <p><b>Grade:</b> the average of the three parts. Each part tops out at 100%. A is 90 and up, B 80s, C 70s, D 60s, F under 60.</p>
      <p><b>Contacts:</b> the goal is ${MP_RATE} for every open hour (clocked in but not stretching).${open ? ` ${who} had ${mpH(open)} open hours.` : ''} Calls, texts and emails logged in ClubReady all count.</p>
      <p><b>Checklist:</b> daily tasks finished on days worked.</p>
      <p><b>Utilization:</b> time stretching out of time clocked in. ${Math.round(MP_UTIL_A * 100)}% counts as 100%.</p>
      <p>Only you and your managers can see this page.</p></details></section>`;
  // Each day, newest first. Bars fill up to the goal, so a full bar means the goal was hit.
  const shown = days.filter(x => x.worked || x.contacts).reverse();   // days with no time, contacts or tasks are left out
  const row = x => {
    const lbl = new Date(x.d + 'T00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }), hit = x.goal > 0 && x.contacts >= x.goal, u = x.clock ? (x.stretch || 0) / x.clock : null;
    return `<div class="mp3-row" role="row"><b role="cell">${lbl.replace(', ', ', <span class="mp3-d">')}</span></b>
      <div role="cell"><div class="mp3-cell"><b>${x.contacts}</b>${x.goal ? ` of ${x.goal}` : ''}${hit ? ' <em>✓</em>' : ''}</div>${x.goal ? bar(x.contacts / x.goal * 100, hit ? 'ok' : 'mid') : ''}</div>
      <div role="cell">${u !== null ? `<div class="mp3-cell"><b>${mpH(x.stretch || 0)}</b> of ${mpH(x.clock)}<span class="mp3-u"> hrs</span></div>${bar(u * 100, 'st')}` : `<span class="muted">${x.clock === null ? 'No hours yet' : 'Not clocked in'}</span>`}</div>
      <div role="cell">${x.assigned ? `<span class="mp2-tk ${x.tasks >= x.assigned ? 'ok' : 'lo'}">${x.tasks >= x.assigned ? '✓ Done' : `${x.tasks} of ${x.assigned}`}</span>` : '<span class="muted">–</span>'}</div></div>`; };
  const list = shown.length ? `<section class="mp2-card"><h3 class="mp3-h">Each day</h3><div role="table" aria-label="Each day"><div class="mp3-row mp3-rh" role="row"><span role="columnheader">Day</span><span role="columnheader">Contacts</span><span role="columnheader">Stretching</span><span role="columnheader">Checklist</span></div>${shown.map(row).join('')}</div></section>`
    : '<p class="lead empty">Nothing on record for this time frame yet.</p>';
  (MP.charts || []).forEach(c => c.destroy()); MP.charts = [];
  $('mpBody').innerHTML = note + top + list;
}

$('mpBar').addEventListener('click', e => { const b = e.target.closest('[data-mpr]'); if (b) { MP.range = b.dataset.mpr; loadMyPerf(); } });
$('mpBar').addEventListener('change', e => { if (e.target.id === 'mpWho') { MP.uid = e.target.value; loadMyPerf(); } });
