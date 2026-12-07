// Supabase Edge Function "social-sync": pulls Instagram and Facebook numbers for the Socials page.
// The page calls it when its numbers are more than 30 minutes old (or when someone clicks Refresh). Owners and managers only.
// Saves followers, the last 30 days of reach/views/new followers, recent posts with their likes/comments/shares/saves/views,
// and how many DM conversations are unread. Message contents are never read or stored.
//
// Setup: secret META_PAGE_TOKEN = a long-lived Page access token for the Stretch Zone Austin Facebook Page (its Instagram
// must be a Business/Creator account linked to that Page). Optional GRAPH_VERSION (default v23.0). Needs sql/socials.sql.
// Deploy: Supabase > Edge Functions > Deploy a new function > Via editor, name it social-sync, paste this file.
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const reply = (status: number, body: Record<string, unknown>) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const V = Deno.env.get('GRAPH_VERSION') || 'v23.0';
const day = (d: Date) => d.toISOString().slice(0, 10);

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  const { data: u } = await admin.auth.getUser(jwt);
  if (!u?.user) return reply(401, { error: 'Please sign in again.' });
  const { data: me } = await admin.from('profiles').select('role').eq('id', u.user.id).maybeSingle();
  if (!me || !['owner', 'manager'].includes(me.role)) return reply(403, { error: 'Owners and managers only.' });
  const token = Deno.env.get('META_PAGE_TOKEN');
  if (!token) return reply(500, { error: 'Socials isn’t connected yet (META_PAGE_TOKEN secret missing).' });

  // One Graph API call; throws Meta's own message on an error
  const g = async (path: string, params: Record<string, string> = {}) => {
    const q = new URLSearchParams({ ...params, access_token: token });
    const r = await fetch(`https://graph.facebook.com/${V}/${path}?${q}`);
    const j = await r.json();
    if (j.error) throw new Error(j.error.message);
    return j;
  };
  // Insights, one metric at a time when asking for several fails (Meta renames and retires metrics now and then)
  const insights = async (path: string, metrics: string[], params: Record<string, string>) => {
    try { return (await g(path, { metric: metrics.join(','), ...params })).data || []; }
    catch (_) { const out = []; for (const m of metrics) { try { out.push(...((await g(path, { metric: m, ...params })).data || [])); } catch (_) { /* not available */ } } return out; }
  };
  const now = new Date(), since = Math.floor((now.getTime() - 29 * 864e5) / 1000), until = Math.floor(now.getTime() / 1000);
  const notes: string[] = [];

  // The Page, and the Instagram account linked to it
  const page = await g('me', { fields: 'id,name,username,followers_count,fan_count,picture{url},instagram_business_account{id,username,name,followers_count,media_count,profile_picture_url}' });
  const ig = page.instagram_business_account;
  const accounts = [{ id: 'fb:' + page.id, platform: 'facebook', name: page.name, handle: page.username || null, picture: page.picture?.data?.url || null, followers: page.followers_count ?? page.fan_count ?? null, posts: null, synced_at: now.toISOString() }];
  if (ig) accounts.push({ id: 'ig:' + ig.id, platform: 'instagram', name: ig.name || ig.username, handle: ig.username, picture: ig.profile_picture_url || null, followers: ig.followers_count ?? null, posts: ig.media_count ?? null, synced_at: now.toISOString() });
  else notes.push('No Instagram account is linked to the Facebook Page, so Instagram was skipped.');
  let r = await admin.from('social_accounts').upsert(accounts);
  if (r.error) return reply(500, { error: 'Run sql/socials.sql first. ' + r.error.message });

  const daily: Record<string, Record<string, number | string | null>> = {};
  const put = (acc: string, d: string, k: string, v: number) => { const key = acc + '|' + d; (daily[key] = daily[key] || { account_id: acc, day: d })[k] = v; };
  const series = (acc: string, rows: any[], map: Record<string, string>) => rows.forEach(m => { const k = map[m.name]; if (k) (m.values || []).forEach((v: any) => { if (typeof v.value === 'number') put(acc, day(new Date(new Date(v.end_time).getTime() - 864e5)), k, v.value); }); });
  const posts: any[] = [];

  // ---- Instagram ----
  if (ig) {
    const A = 'ig:' + ig.id;
    series(A, await insights(`${ig.id}/insights`, ['reach', 'follower_count'], { period: 'day', since: String(since), until: String(until) }), { reach: 'reach', follower_count: 'new_followers' });
    // Views, profile views and interactions only come as totals: ask for each of the last 7 days
    for (let k = 1; k <= 7; k++) {
      const s = Math.floor((now.getTime() - k * 864e5) / 1000), e = s + 86400, d = day(new Date(s * 1000));
      for (const m of await insights(`${ig.id}/insights`, ['views', 'profile_views', 'total_interactions'], { period: 'day', metric_type: 'total_value', since: String(s), until: String(e) })) {
        const v = m.total_value?.value; if (typeof v === 'number') put(A, d, { views: 'views', profile_views: 'profile_views', total_interactions: 'interactions' }[m.name as string] || m.name, v);
      }
    }
    put(A, day(now), 'followers', ig.followers_count ?? 0);
    const media = (await g(`${ig.id}/media`, { fields: 'id,caption,media_type,media_product_type,permalink,timestamp,thumbnail_url,media_url,like_count,comments_count', limit: '40' })).data || [];
    for (const m of media) {
      const ins = await insights(`${m.id}/insights`, ['reach', 'saved', 'shares', 'views', 'total_interactions'], {});
      const v = (n: string) => { const x = ins.find((i: any) => i.name === n); return x ? (x.values?.[0]?.value ?? x.total_value?.value ?? null) : null; };
      posts.push({ account_id: A, post_id: m.id, posted_at: m.timestamp, kind: (m.media_product_type === 'REELS' ? 'Reel' : m.media_type === 'CAROUSEL_ALBUM' ? 'Carousel' : m.media_type === 'VIDEO' ? 'Video' : 'Photo'),
        caption: (m.caption || '').slice(0, 300), permalink: m.permalink, thumb: m.thumbnail_url || (m.media_type === 'IMAGE' || m.media_type === 'CAROUSEL_ALBUM' ? m.media_url : null),
        likes: m.like_count ?? null, comments: m.comments_count ?? null, shares: v('shares'), saves: v('saved'), views: v('views'), reach: v('reach'), interactions: v('total_interactions'), updated_at: now.toISOString() });
    }
  }

  // ---- Facebook Page ----
  const F = 'fb:' + page.id;
  series(F, await insights(`${page.id}/insights`, ['page_daily_follows_unique', 'page_impressions_unique', 'page_total_media_view_unique', 'page_media_view', 'page_impressions', 'page_post_engagements', 'page_views_total'], { period: 'day', since: String(since), until: String(until) }),
    { page_daily_follows_unique: 'new_followers', page_impressions_unique: 'reach', page_total_media_view_unique: 'reach', page_media_view: 'views', page_impressions: 'views', page_post_engagements: 'interactions', page_views_total: 'profile_views' });
  put(F, day(now), 'followers', page.followers_count ?? page.fan_count ?? 0);
  try {
    const fp = (await g(`${page.id}/posts`, { fields: 'id,message,created_time,permalink_url,full_picture,shares,reactions.summary(total_count).limit(0),comments.summary(total_count).limit(0)', limit: '30' })).data || [];
    for (const p of fp) {
      const ins = await insights(`${p.id}/insights`, ['post_impressions_unique', 'post_media_view', 'post_impressions'], {});
      const v = (n: string) => { const x = ins.find((i: any) => i.name === n); return x ? (x.values?.[0]?.value ?? null) : null; };
      const likes = p.reactions?.summary?.total_count ?? null, comments = p.comments?.summary?.total_count ?? null, shares = p.shares?.count ?? 0;
      posts.push({ account_id: F, post_id: p.id, posted_at: p.created_time, kind: 'Post', caption: (p.message || '').slice(0, 300), permalink: p.permalink_url, thumb: p.full_picture || null,
        likes, comments, shares, saves: null, views: v('post_media_view') ?? v('post_impressions'), reach: v('post_impressions_unique'), interactions: (likes || 0) + (comments || 0) + (shares || 0), updated_at: now.toISOString() });
    }
  } catch (e) { notes.push('Facebook posts: ' + (e as Error).message); }

  r = await admin.from('social_daily').upsert(Object.values(daily));
  if (r.error) notes.push('Daily numbers: ' + r.error.message);
  if (posts.length) { r = await admin.from('social_posts').upsert(posts); if (r.error) notes.push('Posts: ' + r.error.message); }

  // ---- Unread DMs (counts only) ----
  const inbox = async (acc: string, platform: string, url: string) => {
    try {
      const c = (await g(`${page.id}/conversations`, { platform, fields: 'unread_count,updated_time', limit: '50' })).data || [];
      const un = c.filter((x: any) => (x.unread_count || 0) > 0);
      return { account_id: acc, unread_threads: un.length, unread_messages: un.reduce((n: number, x: any) => n + (x.unread_count || 0), 0), latest_at: un[0]?.updated_time || null, inbox_url: url, error: null, checked_at: now.toISOString() };
    } catch (e) { return { account_id: acc, unread_threads: null, unread_messages: null, latest_at: null, inbox_url: url, error: (e as Error).message, checked_at: now.toISOString() }; }
  };
  const box = [await inbox(F, 'messenger', 'https://business.facebook.com/latest/inbox/messenger')];
  if (ig) box.push(await inbox('ig:' + ig.id, 'instagram', 'https://business.facebook.com/latest/inbox/instagram_direct'));
  await admin.from('social_inbox').upsert(box);

  return reply(200, { ok: true, accounts: accounts.map(a => a.name), posts: posts.length, notes });
});
