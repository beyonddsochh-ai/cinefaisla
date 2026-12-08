/* ==========================================================================
   CineFaisla Phase 2 & 3 — Supabase PostgreSQL, Google OAuth & Security Client
   Preserves all locked Emotion Meter scoring formulas and verdicts.
   ========================================================================== */

const SUPABASE_URL = 'https://agihpcklmranaqeqvqxg.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImFnaWhwY2tsbXJhbmFxZXF2cXhnIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY3MDc2MDksImV4cCI6MjExMjI4MzYwOX0.MyI3WOmcoNWXSbd3VqlfROIztiOXFauhOpy5GYEtlpo';

let sbClient = null;
let sbUser = null;
let sbProfile = null;
let sbPublicStats = {};
let sbPublicHype = {};
let sbPollCounts = {};

function initSupabaseClient() {
  if (!window.supabase?.createClient) return null;
  if (!sbClient) {
    sbClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
    });
  }
  return sbClient;
}

async function sbSignInGoogle() {
  const sb = initSupabaseClient();
  if (!sb) { toast('Auth service unavailable'); return; }
  const { error } = await sb.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: window.location.origin + '/' }
  });
  if (error) toast(error.message || 'Sign-in failed');
}

async function sbSignOut() {
  const sb = initSupabaseClient();
  if (!sb) return;
  await sb.auth.signOut();
  sbUser = null;
  sbProfile = null;
  toast('Signed out');
  render();
}

async function sbLoadPublicAggregates() {
  const sb = initSupabaseClient();
  if (!sb) return;
  try {
    const [st, hy] = await Promise.all([
      sb.rpc('get_public_stats'),
      sb.rpc('get_public_hype_stats')
    ]);
    if (Array.isArray(st.data)) {
      sbPublicStats = Object.fromEntries(st.data.map(r => [r.title_id, r]));
      for (const f of films) {
        const r = sbPublicStats[f.id];
        if (!r) continue;
        f.n = Number(r.n || 0);
        f.score = f.n ? Number(r.score_sum) / f.n : 0;
        f.pn = Number(r.pn || 0);
        f.pre = f.pn ? Number(r.pre_sum) / f.pn : 0;
        f.post = f.pn ? Number(r.post_sum) / f.pn : 0;
        f.fanN = Number(r.fan_n || 0);
        f.fan = f.fanN ? Number(r.fan_sum) / f.fanN : 0;
        const nonN = Math.max(0, f.n - f.fanN);
        f.non = nonN ? Number(r.non_sum) / nonN : 0;
        f.rec = [Number(r.rec_0 || 0), Number(r.rec_1 || 0), Number(r.rec_2 || 0)];
        f.reg = [Number(r.reg_yes || 0), Number(r.reg_n || 0)];
        f.family = [Number(r.fam_yes || 0), Number(r.fam_n || 0)];
      }
    }
    if (Array.isArray(hy.data)) {
      sbPublicHype = Object.fromEntries(hy.data.map(r => [r.title_id, r]));
      for (const c of coming) {
        const r = sbPublicHype[c.id];
        if (!r) continue;
        const hn = Number(r.hn || 0), wn = Number(r.wn || 0);
        c.n = Math.max(hn, wn);
        c.hype = hn ? Number(r.hype_sum) / hn : 0;
        c.wait = wn ? (Number(r.wait_yes) * 100) / wn : 0;
      }
    }
  } catch (e) {
    console.warn('Public aggregates load skipped:', e);
  }
}

async function sbLoadUserState() {
  const sb = initSupabaseClient();
  if (!sb) return;
  const { data: { session } } = await sb.auth.getSession();
  sbUser = session?.user || null;
  if (!sbUser) return;

  try {
    const [profRes, voteRes, hypeRes, watchRes] = await Promise.all([
      sb.from('profiles').select('*').eq('id', sbUser.id).maybeSingle(),
      sb.from('votes').select('*').eq('user_id', sbUser.id),
      sb.from('hype_votes').select('*').eq('user_id', sbUser.id),
      sb.from('watchlists').select('title_id').eq('user_id', sbUser.id)
    ]);

    sbProfile = profRes.data || { display_name: sbUser.user_metadata?.full_name || 'Viewer', avatar_url: sbUser.user_metadata?.avatar_url };

    if (Array.isArray(voteRes.data)) {
      for (const r of voteRes.data) {
        const entry = {};
        if (r.before_score !== null) entry.before = r.before_score;
        if (r.after_score !== null) {
          entry.after = {
            score: r.after_score,
            rec: r.rec ?? 0,
            ...(r.fan ? { fan: r.fan } : {}),
            ...(r.language ? { language: r.language } : {}),
            ...(typeof r.regret === 'boolean' ? { regret: r.regret } : {}),
            ...(typeof r.family === 'boolean' ? { family: r.family } : {}),
            ...(r.afterparty || {})
          };
        }
        votes[r.title_id] = entry;
      }
      writeStore('cinemaRealityV2', votes);
    }

    if (Array.isArray(hypeRes.data)) {
      for (const r of hypeRes.data) {
        preVotes[r.title_id] = {
          ...(r.hype !== null ? { hype: r.hype } : {}),
          ...(typeof r.wait === 'boolean' ? { wait: r.wait } : {})
        };
      }
      writeStore('cfUpcomingV17', preVotes);
    }

    if (Array.isArray(watchRes.data)) {
      const remoteIds = watchRes.data.map(w => w.title_id);
      cfSaved = Array.from(new Set([...cfSaved, ...remoteIds]));
      writeStore('cfLockedWatchlist', cfSaved);
    }
  } catch (e) {
    console.warn('User state sync error:', e);
  }
}

async function sbSyncVote(titleId) {
  const sb = initSupabaseClient();
  if (!sb || !sbUser) return;
  const v = own(titleId), a = v.after;
  const afterparty = {};
  if (a) {
    for (const c of funCriteria) {
      if (a[c.key] !== undefined) afterparty[c.key] = a[c.key];
    }
  }
  const payload = {
    user_id: sbUser.id,
    title_id: titleId,
    before_score: v.before ?? null,
    after_score: a ? a.score : null,
    rec: a ? a.rec : null,
    fan: a?.fan ?? null,
    language: a?.language ?? null,
    regret: typeof a?.regret === 'boolean' ? a.regret : null,
    family: typeof a?.family === 'boolean' ? a.family : null,
    ticket_worth: cfiSaved[titleId] ?? null,
    afterparty
  };
  const { error } = await sb.from('votes').upsert(payload, { onConflict: 'user_id,title_id' });
  if (error) toast(error.message || 'Could not sync vote to cloud');
}

async function sbSyncHype(titleId) {
  const sb = initSupabaseClient();
  if (!sb || !sbUser) return;
  const p = preVotes[titleId] || {};
  const { error } = await sb.from('hype_votes').upsert({
    user_id: sbUser.id,
    title_id: titleId,
    hype: p.hype ?? null,
    wait: typeof p.wait === 'boolean' ? p.wait : null
  }, { onConflict: 'user_id,title_id' });
  if (error) toast(error.message || 'Could not sync hype vote');
}

async function sbSyncWatchlist(titleId, added) {
  const sb = initSupabaseClient();
  if (!sb || !sbUser) return;
  if (added) {
    await sb.from('watchlists').upsert({ user_id: sbUser.id, title_id: titleId }, { onConflict: 'user_id,title_id' });
  } else {
    await sb.from('watchlists').delete().eq('user_id', sbUser.id).eq('title_id', titleId);
  }
}

async function sbPostComment(titleId, body, spoiler) {
  const sb = initSupabaseClient();
  if (!sb || !sbUser) return null;
  const author = sbProfile?.display_name || sbUser.user_metadata?.full_name || 'Viewer';
  const { data, error } = await sb.from('comments').insert({
    user_id: sbUser.id,
    title_id: titleId,
    author_name: author,
    body,
    spoiler: !!spoiler
  }).select().single();
  if (error) {
    toast(error.message || 'Comment blocked by anti-spam filter');
    return null;
  }
  return data;
}

async function sbDeleteAccount() {
  const sb = initSupabaseClient();
  if (!sb || !sbUser) return false;
  const { error } = await sb.rpc('delete_own_account');
  if (error) {
    toast(error.message || 'Could not delete account');
    return false;
  }
  await sb.auth.signOut();
  sbUser = null;
  sbProfile = null;
  votes = {};
  preVotes = {};
  cfSaved = [];
  save();
  writeStore('cfUpcomingV17', {});
  writeStore('cfLockedWatchlist', []);
  toast('Your account and cloud data have been permanently deleted.');
  return true;
}
