// ---------- Socials: Instagram and Facebook for Stretch Zone Austin (locations and TikTok later) ----------
// Followers and growth, reach and views by day, every recent post, and unread DMs. Owners and managers.
// Data: social_accounts / social_daily / social_posts / social_inbox (sql/socials.sql), filled by the social-sync
// function (supabase/functions/social-sync). Opening the page refreshes it when it's more than 30 minutes old.
const SO = { range: 30, sort: 'interactions', plat: 'all', busy: false };
const soN = n => n === null || n === undefined ? '–' : n >= 10000 ? (Math.round(n / 100) / 10) + 'k' : Math.round(n).toLocaleString('en-US');
const soAgo = t => { const m = Math.round((Date.now() - new Date(t)) / 60000); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' hr ago' : Math.round(m / 1440) + ' days ago'; };
const SO_ICON = { instagram: 'Instagram', facebook: 'Facebook' };

async function loadSocials(force) {
  if (!ME || !['owner', 'manager'].includes(ME.role)) { location.hash = '#home'; return; }
  const [a, d, p, b] = await Promise.all([db.from('social_accounts').select('*').order('platform', { ascending: false }),
    db.from('social_daily').select('*').gte('day', ymd(new Date(Date.now() - 62 * 864e5))).order('day'),
    db.from('social_posts').select('*').order('posted_at', { ascending: false }).limit(200), db.from('social_inbox').select('*')]);
  if (a.error) { $('soBody').innerHTML = `<p class="lead">Socials needs a one-time setup: run <b>sql/socials.sql</b> in Supabase, then deploy the <b>social-sync</b> function. (${esc(a.error.message)})</p>`; return; }
  SO.acc = a.data || []; SO.daily = d.data || []; SO.posts = p.data || []; SO.inbox = b.data || [];
  const last = SO.acc.map(x => x.synced_at).filter(Boolean).sort().pop();
  drawSocials();
  if (!SO.busy && (force || !last || Date.now() - new Date(last) > 30 * 60000)) syncSocials();
}

async function syncSocials() {
  SO.busy = true; $('soSync').disabled = true; $('soSync').textContent = 'Refreshing…';
  const { data, error } = await db.functions.invoke('social-sync', { body: {} });
  SO.busy = false; $('soSync').disabled = false; $('soSync').textContent = 'Refresh';
  if (error) {
    let msg = error.message; try { const j = await error.context.json(); if (j && j.error) msg = j.error; } catch (_) {}
    SO.err = /Failed to send|FunctionsFetchError/i.test(msg) ? 'The social-sync function isn’t deployed yet.' : msg; drawSocials(); return;
  }
  SO.err = null; SO.notes = (data && data.notes) || [];
  loadSocials();
}

function drawSocials() {
  const accs = SO.acc.filter(a => SO.plat === 'all' || a.platform === SO.plat), ids = new Set(accs.map(a => a.id));
  const today = ymd(new Date()), from = ymd(new Date(Date.now() - SO.range * 864e5)), prevFrom = ymd(new Date(Date.now() - 2 * SO.range * 864e5));
  const sum = (k, f, t, acc) => SO.daily.filter(r => (!acc || r.account_id === acc) && ids.has(r.account_id) && r.day >= f && r.day < t).reduce((n, r) => n + (r[k] || 0), 0);
  const last = SO.acc.map(x => x.synced_at).filter(Boolean).sort().pop();
  $('soBar').innerHTML = `<span class="tabs" role="group" aria-label="Platform">${[['all', 'All'], ['instagram', 'Instagram'], ['facebook', 'Facebook']].map(([k, l]) => `<button type="button" data-sop="${k}" class="${SO.plat === k ? 'on' : ''}">${l}</button>`).join('')}</span>
    <span class="tabs" role="group" aria-label="Time frame">${[[7, '7 days'], [30, '30 days']].map(([k, l]) => `<button type="button" data-sor="${k}" class="${SO.range === k ? 'on' : ''}">${l}</button>`).join('')}</span>
    <span class="muted so-upd">${last ? 'Updated ' + soAgo(last) : ''}</span>`;
  if (!SO.acc.length) { $('soBody').innerHTML = SO.err ? `<p class="err">${esc(SO.err)}</p>` : `<p class="lead loading">${SO.busy ? 'Pulling your Instagram and Facebook numbers for the first time…' : 'No accounts yet.'}</p>`; return; }

  // DMs first: what needs a reply
  const dm = SO.acc.map(a => ({ a, b: SO.inbox.find(x => x.account_id === a.id) })).filter(x => x.b);
  const dmHtml = `<section class="so-dms">${dm.map(({ a, b }) => `<a class="so-dm ${b.error ? 'na' : b.unread_threads ? 'due' : 'ok'}" href="${esc(b.inbox_url || '#')}" target="_blank" rel="noopener">
      <span class="so-plat ${a.platform}">${SO_ICON[a.platform] || a.platform}</span>
      <b>${b.error ? '–' : b.unread_threads}</b><span>${b.error ? 'DMs not connected' : b.unread_threads === 1 ? 'unread conversation' : 'unread conversations'}</span><em>Open inbox ↗</em></a>`).join('')}</section>`;

  // One card per account: followers, growth, reach, views
  const cards = accs.map(a => {
    const nf = sum('new_followers', from, today, a.id), reach = sum('reach', from, today, a.id), views = sum('views', from, today, a.id), inter = sum('interactions', from, today, a.id);
    const pReach = sum('reach', prevFrom, from, a.id), ch = pReach ? (reach - pReach) / pReach : null;
    const days = SO.daily.filter(r => r.account_id === a.id && r.day >= from && r.day < today), mx = Math.max(1, ...days.map(r => r.reach || 0));
    const np = SO.posts.filter(p => p.account_id === a.id && p.posted_at >= from).length;
    return `<section class="so-card"><div class="so-head">${a.picture ? `<img src="${esc(a.picture)}" alt="">` : ''}<div><b>${esc(a.name || '')}</b><span class="so-plat ${a.platform}">${SO_ICON[a.platform] || a.platform}${a.handle ? ' • @' + esc(a.handle) : ''}</span></div></div>
      <div class="so-stats"><div><span>Followers</span><b>${soN(a.followers)}</b><small class="${nf > 0 ? 'up' : ''}">${nf ? (nf > 0 ? '+' : '') + soN(nf) + ' in ' + SO.range + ' days' : 'no new followers logged'}</small></div>
        <div><span>Reach</span><b>${soN(reach)}</b><small>${ch === null ? 'accounts reached' : (Math.round(ch * 100) === 0 ? 'same as' : `<span class="${ch > 0 ? 'up' : 'dn'}">${ch > 0 ? '▲' : '▼'} ${Math.abs(Math.round(ch * 100))}%</span> vs`) + ` the ${SO.range} days before`}</small></div>
        <div><span>Views</span><b>${soN(views)}</b><small>${a.platform === 'instagram' && SO.range > 7 ? 'last 7 days' : 'times content was seen'}</small></div>
        <div><span>Posts</span><b>${np}</b><small>${soN(inter)} interactions</small></div></div>
      ${days.length ? `<div class="so-spark" role="img" aria-label="Reach by day">${days.map(r => `<i style="height:${Math.max(2, (r.reach || 0) / mx * 100).toFixed(0)}%" title="${r.day}: ${soN(r.reach)} reached${r.new_followers ? ', +' + r.new_followers + ' followers' : ''}"></i>`).join('')}</div><p class="so-sparkl">Reach by day</p>` : ''}</section>`;
  }).join('');

  // Posts, best first
  const P = SO.posts.filter(p => ids.has(p.account_id) && p.posted_at >= from).sort((x, y) => (y[SO.sort] || 0) - (x[SO.sort] || 0));
  const accOf = id => SO.acc.find(a => a.id === id) || {};
  const sortBtn = (k, l) => `<button type="button" data-sos="${k}" class="${SO.sort === k ? 'on' : ''}">${l}</button>`;
  const posts = `<section class="so-card"><div class="so-phead"><h3>Posts in the last ${SO.range} days <span class="muted">${P.length}</span></h3><span class="tabs sm-tabs" role="group" aria-label="Sort posts by">${sortBtn('interactions', 'Engagement')}${sortBtn('views', 'Views')}${sortBtn('reach', 'Reach')}${sortBtn('posted_at', 'Newest')}</span></div>
    ${P.length ? `<div class="so-posts">${P.slice(0, 30).map((p, i) => `<a class="so-post" href="${esc(p.permalink || '#')}" target="_blank" rel="noopener">
      <span class="so-thumb">${p.thumb ? `<img src="${esc(p.thumb)}" alt="" loading="lazy">` : '<i>No preview</i>'}${SO.sort !== 'posted_at' && i < 3 ? `<em>#${i + 1}</em>` : ''}</span>
      <span class="so-pbody"><span class="so-pmeta"><span class="so-plat ${accOf(p.account_id).platform}">${SO_ICON[accOf(p.account_id).platform] || ''}</span> ${esc(p.kind || '')} • ${new Date(p.posted_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</span>
        <span class="so-cap">${esc((p.caption || '').split('\n')[0].slice(0, 110)) || '<span class="muted">No caption</span>'}</span>
        <span class="so-nums"><span title="Likes">♥ ${soN(p.likes)}</span><span title="Comments">💬 ${soN(p.comments)}</span><span title="Shares">↗ ${soN(p.shares)}</span>${p.saves !== null ? `<span title="Saves">🔖 ${soN(p.saves)}</span>` : ''}<span title="Views">👁 ${soN(p.views)}</span></span></span></a>`).join('')}</div>` : '<p class="muted">No posts in this time frame.</p>'}</section>`;

  $('soBody').innerHTML = (SO.err ? `<p class="err">Couldn’t refresh: ${esc(SO.err)}</p>` : '') + ((SO.notes || []).length ? `<p class="muted so-note">${SO.notes.map(esc).join(' ')}</p>` : '') +
    dmHtml + `<div class="so-grid">${cards}</div>` + posts;
}

$('soSync').onclick = () => syncSocials();
$('soBar').addEventListener('click', e => { const b = e.target.closest('[data-sop],[data-sor]'); if (!b) return; if (b.dataset.sop) SO.plat = b.dataset.sop; else SO.range = +b.dataset.sor; drawSocials(); });
$('soBody').addEventListener('click', e => { const b = e.target.closest('[data-sos]'); if (b) { SO.sort = b.dataset.sos; drawSocials(); } });
