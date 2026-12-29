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
function mpStreakHtml(st, you) {
  if (!st || !st.any) return '';
  const one = (label, r) => r.cur ? `<span class="mpsk on">🔥 <b>${r.cur}-day</b> ${label} streak${r.cur >= r.best ? ' <span class="muted">• best yet!</span>' : ` <span class="muted">• best ${r.best}</span>`}</span>`
    : `<span class="mpsk">${label} streak: <b>0</b> <span class="muted">• best ${r.best}</span></span>`;
  return `<p class="mpstreaks" title="Work days in a row, counting only days clocked in (days off never break a streak). Best is the longest in the last 60 days.">` + one('contact goal', st.contacts) + (st.tasks ? one('checklist', st.tasks) : '') + '</p>';
}

// Grade card: contact goal, checklist and utilization, each out of 100 and worth the same.
// Going over a goal still counts as 100. A part with nothing to grade (like no daily tasks) is left out of the average.
const mpLetter = n => n >= 90 ? 'A' : n >= 80 ? 'B' : n >= 70 ? 'C' : n >= 60 ? 'D' : 'F';
function mpGrade(cpct, tpct, util) {
  const part = (label, v, sub) => ({ label, sub, n: v === null ? null : Math.round(Math.max(0, Math.min(1, v)) * 100) });
  const parts = [part('Contact goal', cpct, 'of goal reached'), part('Tasks', tpct, 'of checklist done'), part('Utilization', util === null ? null : util / MP_UTIL_A, util === null ? '' : `at ${Math.round(util * 100)}% utilization`)];
  const have = parts.filter(x => x.n !== null);
  return { parts, n: have.length ? Math.round(have.reduce((a, x) => a + x.n, 0) / have.length) : null };
}
function mpGradeHtml(g) {
  const badge = (n, big) => `<b class="mpg-l${big ? ' big' : ''} ${n === null ? 'na' : mpLetter(n).toLowerCase()}">${n === null ? '–' : mpLetter(n)}</b>`;
  return `<section class="mp2-card mpg"><div class="mpg-main">${badge(g.n, true)}<div><span class="mp2-lbl">Overall grade</span><div class="mpg-n">${g.n}%</div></div></div>
    <div class="mpg-parts">${g.parts.map(x => `<div class="mpg-part">${badge(x.n)}<div><b>${x.label}</b><small>${x.n === null ? 'Nothing to grade' : x.label === 'Utilization' ? `${x.n}% (${x.sub})` : `${x.n}% ${x.sub}`}</small></div></div>`).join('')}</div>
    <p class="mp2-how">A 90+ • B 80s • C 70s • D 60s • F under 60. ${Math.round(MP_UTIL_A * 100)}% utilization counts as 100%.</p></section>`;
}

function drawMpBar() {
  const pick = MP.people && MP.people.length > 1 ? `<select id="mpWho" aria-label="Person">${MP.people.map(p => `<option value="${p.id}" ${p.id === MP.uid ? 'selected' : ''}>${esc(p.full_name || 'Unnamed')}${p.id === ME.id ? ' (you)' : ''}</option>`).join('')}</select>` : '';
  $('mpBar').innerHTML = `${pick}<span class="tabs toseg" role="group" aria-label="Time frame">${MP_RANGES.map(([k, l]) => `<button type="button" data-mpr="${k}" class="${MP.range === k ? 'on' : ''}">${l}</button>`).join('')}</span>`;
}

function drawMyPerf() {
  const { S, p, days, nTasks, matched } = MP.data, W = days.filter(x => x.worked);
  const sum = k => days.reduce((n, x) => n + (x[k] || 0), 0);
  const clock = sum('clock'), stretch = sum('stretch'), open = days.reduce((n, x) => n + (x.open || 0), 0), contacts = sum('contacts'), goal = sum('goal'), tasks = sum('tasks'), assigned = sum('assigned');
  const util = clock ? stretch / clock : null, cpct = goal ? contacts / goal : null, tpct = assigned ? Math.min(1, tasks / assigned) : null;
  const first = String(p.full_name || '').split(' ')[0], you = p.id === ME.id, yr = you ? 'your' : 'their';
  const note = !matched ? `<p class="lead">No ClubReady hours found for ${you ? 'you' : esc(first)} in this time frame yet.${ME.role === 'owner' ? ` If ${yr} name is spelled differently in ClubReady, it needs to be linked once (profiles.clubready_name in Supabase).` : ''} Hours and stretching come in each morning for the day before.</p>` : '';
  const head = `<p class="lead mem-lead"><b>${esc(p.full_name || '')}</b> • ${S.label} (${fmt(S.from)} – ${fmt(S.to)}) • ${W.length} day${W.length === 1 ? '' : 's'} worked</p>`;
  const pct = (a, b) => b ? Math.max(0, Math.min(100, a / b * 100)) : 0;
  // 1. Contacts vs goal, in plain words
  const left = Math.max(0, goal - contacts), met = goal > 0 && contacts >= goal;
  const hero = `<section class="mp2-card mp2-hero${met ? ' met' : ''}">
    <div class="mp2-top"><div><span class="mp2-lbl">Contacts</span><div class="mp2-big"><b>${contacts}</b>${goal ? `<span>of ~${goal} goal</span>` : ''}</div></div>
      ${goal ? `<div class="mp2-pct"><b>${cpct >= 2 ? (Math.round(cpct * 10) / 10) + '× the goal' : Math.round(cpct * 100) + '%'}</b><span>${met ? 'Goal hit ✓' : `${left} more to hit the goal`}</span></div>` : ''}</div>
    ${goal ? `<div class="mp2-bar" role="img" aria-label="${contacts} of about ${goal} contacts"><i style="width:${pct(contacts, goal).toFixed(1)}%"></i></div>` : ''}
    <p class="mp2-how">${goal ? `The goal is about <b>${MP_RATE} contacts for every open hour</b>: time clocked in but not stretching. ${you ? 'You' : esc(first)} had <b>${mpH(open)} open hours</b> ${S.label.toLowerCase()}, so the goal is ~${goal}. Calls, texts and emails logged in ClubReady all count.` : 'No open time on record yet, so there’s no contact goal. It’s worked out from hours clocked in minus time stretching.'}</p></section>`;
  // Grade card: needs clocked-in hours, so nobody is graded on their checklist alone
  const grade = clock ? mpGradeHtml(mpGrade(cpct, tpct, util)) : '';
  // 2. Time and checklist side by side
  const time = `<section class="mp2-card"><span class="mp2-lbl">Time clocked in</span><div class="mp2-big mp2-sm"><b>${mpH(clock)}</b><span>hrs over ${W.length} day${W.length === 1 ? '' : 's'}</span></div>
    ${clock ? `<div class="mp2-bar two" role="img" aria-label="${mpH(stretch)} hours stretching, ${mpH(open)} hours open"><i class="st" style="width:${pct(stretch, clock).toFixed(1)}%"></i><i class="op" style="width:${pct(open, clock).toFixed(1)}%"></i></div>
    <div class="mp2-key"><span><i class="st"></i><b>${mpH(stretch)} hrs</b> stretching (${Math.round(util * 100)}%)</span><span><i class="op"></i><b>${mpH(open)} hrs</b> open time</span></div>` : '<p class="mp2-how">No hours on record yet.</p>'}</section>`;
  const tasksCard = `<section class="mp2-card${tpct === 1 ? ' met' : ''}"><span class="mp2-lbl">Daily checklist</span><div class="mp2-big mp2-sm"><b>${tpct !== null ? Math.round(tpct * 100) + '%' : '–'}</b><span>${assigned ? `${Math.min(tasks, assigned)} of ${assigned} tasks done` : nTasks ? 'no work days yet' : 'no daily tasks assigned'}</span></div>
    ${assigned ? `<div class="mp2-bar" role="img" aria-label="${Math.min(tasks, assigned)} of ${assigned} tasks"><i class="tk" style="width:${pct(tasks, assigned).toFixed(1)}%"></i></div><p class="mp2-how">${nTasks} task${nTasks === 1 ? '' : 's'} a day on the days ${you ? 'you' : esc(first)} worked.</p>` : ''}</section>`;
  // 3. Each day: contacts vs goal, hours, checklist, one row per day
  const shown = days.filter(x => x.worked || x.contacts);   // days with no time, contacts or tasks are left out
  const maxC = Math.max(1, ...shown.map(x => Math.max(x.contacts, x.goal || 0))), maxH = Math.max(1, ...shown.map(x => x.clock || 0));
  const dayRows = shown.length ? `<section class="mp2-card"><div class="mp2-dhead"><h3>Each day</h3><span class="mp2-legend"><span><i class="ok"></i>goal hit</span><span><i class="lo"></i>under goal</span><span><i class="gl"></i>goal</span><span><i class="st"></i>stretching</span><span><i class="op"></i>open</span></span></div>
    <div class="mp2-days" role="table"><div class="mp2-row mp2-rh" role="row"><span role="columnheader">Day</span><span role="columnheader">Contacts vs goal</span><span role="columnheader">Hours</span><span role="columnheader">Checklist</span></div>
    ${shown.map(x => { const lbl = new Date(x.d + 'T00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }), ok = x.goal && x.contacts >= x.goal;
      return `<div class="mp2-row" role="row"><b role="cell">${lbl}</b>
        <span role="cell" class="mp2-cc"><span class="mp2-mini"><i class="${!x.goal ? 'na' : ok ? 'ok' : 'lo'}" style="width:${pct(x.contacts, maxC).toFixed(1)}%"></i>${x.goal ? `<em style="left:${pct(x.goal, maxC).toFixed(1)}%" title="Goal ~${x.goal}"></em>` : ''}</span><small><b>${x.contacts}</b>${x.goal ? ` of ~${x.goal}` : ''}</small></span>
        <span role="cell" class="mp2-cc">${x.clock !== null ? `<span class="mp2-mini h"><i class="st" style="width:${pct(x.stretch || 0, maxH).toFixed(1)}%"></i><i class="op" style="width:${pct(x.open || 0, maxH).toFixed(1)}%"></i></span><small><b>${mpH(x.clock)}</b> hrs${x.clock ? `, ${mpH(x.stretch || 0)} stretching` : ''}</small>` : '<small class="muted">no hours yet</small>'}</span>
        <span role="cell">${x.assigned ? `<span class="mp2-tk ${x.tasks >= x.assigned ? 'ok' : 'lo'}">${Math.min(x.tasks, x.assigned)} of ${x.assigned}${x.tasks >= x.assigned ? ' ✓' : ''}</span>` : '<small class="muted">–</small>'}</span></div>`; }).join('')}</div></section>`
    : '<p class="lead empty">Nothing on record for this time frame yet.</p>';
  (MP.charts || []).forEach(c => c.destroy()); MP.charts = [];
  $('mpBody').innerHTML = head + mpStreakHtml(MP.data.streaks, you) + note + grade + hero + `<div class="mp2-two">${time}${tasksCard}</div>` + dayRows;
}

$('mpBar').addEventListener('click', e => { const b = e.target.closest('[data-mpr]'); if (b) { MP.range = b.dataset.mpr; loadMyPerf(); } });
$('mpBar').addEventListener('change', e => { if (e.target.id === 'mpWho') { MP.uid = e.target.value; loadMyPerf(); } });
