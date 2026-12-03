// Supabase Edge Function "run-bot": the portal's "Update from ClubReady" button.
// Starts the ClubReady bot (GitHub Actions, Lennon512/clubready-bot, daily.yml) for ONE studio and only the
// reports the Members tab you're on uses (At-risk, Leads...), so it refreshes in minutes.
//
// Why a function: the portal is a public website, so it can't hold the GitHub key. The key (GH_TOKEN) is a
// Supabase secret that only this function can read. Anyone signed in can update their own studio; owners any studio.
// One update at a time (GitHub only runs one bot at once), and each studio at most once an hour (owners excepted).
//
// Deploy: Supabase > Edge Functions > Deploy a new function > Via editor, name it run-bot, paste this file.
// Secret: Supabase > Edge Functions > Secrets > GH_TOKEN = a GitHub fine-grained token for clubready-bot with
// Actions: Read and write. Needs sql/bot_requests.sql.
import { createClient } from 'npm:@supabase/supabase-js@2';

const REPO = 'Lennon512/clubready-bot', WORKFLOW = 'daily.yml', BRANCH = 'main';
// What each Members tab needs. The member list is rebuilt from these four together, so they always go as a set.
const MEMBER = 'members,bookings,contacts,invoices';
const WHAT: Record<string, [string, string]> = {
  risk: [MEMBER, 'At-risk members'], renew: [MEMBER, 'Renewals'], new: [MEMBER + ',agreements', 'New members'],
  fz: [MEMBER + ',cancels', 'Freezes'], lead: ['leads,contacts,bookings,agreements', 'Leads'], cx: ['cancels,contacts', 'Cancellations'],
  all: [MEMBER + ',agreements,leads,cancels', 'Everything on the Members page'],
};
const PER_STUDIO_MIN = 60, RUNNING_MIN = 40;   // a run still counts as going for up to 40 minutes unless the bot reports back

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const clock = (d: Date) => d.toLocaleTimeString('en-US', { timeZone: 'America/Chicago', hour: 'numeric', minute: '2-digit' });
const reply = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return reply(405, { error: 'Use POST' });
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

  // Who's asking
  const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  const { data: u } = await admin.auth.getUser(jwt);
  if (!u?.user) return reply(401, { error: 'Please sign in again.' });
  const { studio_id, what: w } = await req.json().catch(() => ({}));
  const what = WHAT[w] ? w : 'all', [REPORTS, label] = WHAT[what];
  if (!studio_id) return reply(400, { error: 'Which studio?' });
  const { data: me } = await admin.from('profiles').select('role,location_id,full_name').eq('id', u.user.id).maybeSingle();
  if (!me || (me.role !== 'owner' && String(me.location_id) !== String(studio_id))) return reply(403, { error: 'You can only update your own studio.' });
  const { data: loc } = await admin.from('locations').select('name').eq('id', studio_id).maybeSingle();
  if (!loc) return reply(404, { error: 'Studio not found.' });

  // One at a time, and not the same studio twice in 30 minutes
  const since = new Date(Date.now() - RUNNING_MIN * 60000).toISOString();
  const [{ data: open }, { data: last }] = await Promise.all([
    admin.from('bot_requests').select('studio_name,what_label,requested_at,requested_by_name').gte('requested_at', since).is('finished_at', null).order('requested_at', { ascending: false }).limit(1),
    admin.from('bot_requests').select('requested_at,requested_by_name,what_label').eq('studio_id', studio_id).order('requested_at', { ascending: false }).limit(1)]);
  if (open && open.length) {
    // Finished since? (the bot writes a bot_runs row when it's done)
    const { data: done } = await admin.from('bot_runs').select('finished_at').gt('finished_at', open[0].requested_at).limit(1);
    if (!done || !done.length) return reply(409, { error: `An update is already running (${open[0].studio_name} ${open[0].what_label || ''}, started by ${open[0].requested_by_name || 'someone'}). Try again when it finishes.` });
  }
  if (last && last.length && me.role !== 'owner') {
    const at = new Date(last[0].requested_at), next = new Date(at.getTime() + PER_STUDIO_MIN * 60000);
    if (Date.now() < next.getTime()) return reply(429, { error: `Updates are limited to once an hour per studio. ${loc.name} was last updated at ${clock(at)}${last[0].requested_by_name ? ' by ' + last[0].requested_by_name.split(' ')[0] : ''}. You can update again at ${clock(next)}.`, next: next.toISOString() });
  }

  // Start the bot
  const token = Deno.env.get('GH_TOKEN');
  if (!token) return reply(500, { error: 'The update button isn’t set up yet (GH_TOKEN secret missing).' });
  const gh = await fetch(`https://api.github.com/repos/${REPO}/actions/workflows/${WORKFLOW}/dispatches`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'team-portal' },
    body: JSON.stringify({ ref: BRANCH, inputs: { only: REPORTS, studios: loc.name, upload: 'true', days: '1' } }),
  });
  if (gh.status !== 204) return reply(502, { error: `GitHub didn’t start the bot (${gh.status}). ${(await gh.text()).slice(0, 200)}` });

  await admin.from('bot_requests').insert({ studio_id, studio_name: loc.name, what, what_label: label, requested_by: u.user.id, requested_by_name: me.full_name });
  return reply(200, { ok: true, studio: loc.name, label });
});
