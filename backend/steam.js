// steam.js — Steam Web API service layer
// Requires Node 18+ (global fetch). Set STEAM_API_KEY in Railway → Variables.

const BASE = 'https://api.steampowered.com';
const KEY = process.env.STEAM_API_KEY;
if (!KEY) console.warn('[steam] STEAM_API_KEY is not set');

class SteamError extends Error {
  // `extra` is merged into the JSON error body (e.g. { reason: 'profile' })
  constructor(message, status = 500, code = 'STEAM_ERROR', extra = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

const isSteamId64 = (v) => /^\d{17}$/.test(String(v ?? ''));

// Defensive number parsing for Steam fields: anything missing, non-numeric
// or negative becomes `fallback` instead of leaking NaN into the stats.
function toCount(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

// Unix seconds → ISO string, or null for 0 / garbage / out-of-range values.
function toIso(unixSeconds) {
  const n = Number(unixSeconds);
  if (!Number.isFinite(n) || n <= 0) return null;
  const d = new Date(n * 1000);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

const privateError = (reason) =>
  new SteamError(
    reason === 'profile'
      ? 'This Steam profile is private'
      : 'This profile’s game library is hidden',
    403,
    'PRIVATE',
    { reason }
  );

// --- tiny in-memory cache (keeps you well under the ~100k calls/day limit,
// and makes shared links load fast). Swap for Redis later if you scale out.
const cache = new Map();
const clearCache = () => cache.clear(); // used by tests
async function cached(key, ttlMs, fn) {
  const hit = cache.get(key);
  if (hit && hit.expires > Date.now()) return hit.value;
  const value = await fn();
  cache.set(key, { value, expires: Date.now() + ttlMs });
  return value;
}

async function call(path, params = {}) {
  const url = new URL(BASE + path);
  url.search = new URLSearchParams({ key: KEY, format: 'json', ...params }).toString();
  const res = await fetch(url);
  if (res.status === 429) throw new SteamError('Steam rate limit hit', 429, 'RATE_LIMITED');
  if (!res.ok) throw new SteamError(`Steam API ${res.status} on ${path}`, 502);
  let data;
  try {
    data = await res.json();
  } catch {
    throw new SteamError(`Steam returned invalid data on ${path}`, 502, 'STEAM_ERROR');
  }
  if (!data || typeof data !== 'object') {
    throw new SteamError(`Steam returned invalid data on ${path}`, 502, 'STEAM_ERROR');
  }
  return data;
}

// Accepts a SteamID64, a vanity name, or a full profile URL:
//   76561197960287930 | gabelogannewell | https://steamcommunity.com/id/gabelogannewell/
async function resolveSteamId(input) {
  const q = String(input || '').trim();
  if (!q) throw new SteamError('Empty search', 400, 'BAD_INPUT');

  if (q.length > 200) throw new SteamError('Search is too long', 400, 'BAD_INPUT');

  const m = q.match(/steamcommunity\.com\/(id|profiles)\/([^/?#]+)/i);
  if (m && m[1].toLowerCase() === 'profiles') {
    if (!isSteamId64(m[2])) throw new SteamError('Invalid profile link', 400, 'BAD_INPUT');
    return m[2];
  }
  if (!m && isSteamId64(q)) return q;

  const vanity = m ? m[2] : q;
  // Steam custom URLs are 2–32 chars of letters, digits, _ and -
  if (!/^[\w-]{2,32}$/.test(vanity)) {
    throw new SteamError(`No Steam profile found for "${vanity}"`, 404, 'NOT_FOUND');
  }
  return cached(`vanity:${vanity.toLowerCase()}`, 24 * 3600e3, async () => {
    const data = await call('/ISteamUser/ResolveVanityURL/v1/', { vanityurl: vanity });
    if (data.response?.success !== 1 || !isSteamId64(data.response.steamid)) {
      throw new SteamError(`No Steam profile found for "${vanity}"`, 404, 'NOT_FOUND');
    }
    return data.response.steamid;
  });
}

async function getPlayerSummary(steamid) {
  return cached(`summary:${steamid}`, 10 * 60e3, async () => {
    const data = await call('/ISteamUser/GetPlayerSummaries/v2/', { steamids: steamid });
    const players = data.response?.players;
    const p = Array.isArray(players) ? players[0] : null;
    if (!p || !isSteamId64(p.steamid)) throw new SteamError('Profile not found', 404, 'NOT_FOUND');
    // communityvisibilitystate: 1 = private, 3 = public. Private profiles still
    // return name + avatar, but no country / created date / games.
    const isPublic = Number(p.communityvisibilitystate) === 3;
    return {
      steamid: p.steamid,
      name: typeof p.personaname === 'string' && p.personaname.trim() ? p.personaname : 'Unknown player',
      avatar: p.avatarfull || p.avatar || null,
      profileUrl: p.profileurl || `https://steamcommunity.com/profiles/${p.steamid}/`,
      isPublic,
      countryCode: p.loccountrycode ?? null,
      createdAt: toIso(p.timecreated),
    };
  });
}

const headerImage = (appid) => `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/header.jpg`;
const iconImage = (appid, hash) =>
  hash ? `https://media.steampowered.com/steamcommunity/public/images/apps/${appid}/${hash}.jpg` : null;

async function getOwnedGames(steamid) {
  return cached(`owned:${steamid}`, 10 * 60e3, async () => {
    const data = await call('/IPlayerService/GetOwnedGames/v1/', {
      steamid,
      include_appinfo: 1,
      include_played_free_games: 1,
    });
    const r = data.response ?? {};
    // Steam's three shapes:
    //   { game_count: N, games: [...] }  → public library
    //   { game_count: 0 }                → public but empty library
    //   {}                               → "Game details" hidden (or whole profile private)
    if (!Array.isArray(r.games)) {
      if (toCount(r.game_count, -1) === 0) return [];
      throw privateError('library');
    }
    return r.games
      .filter((g) => g && Number.isInteger(Number(g.appid)) && Number(g.appid) > 0)
      .map((g) => {
        const appid = Number(g.appid);
        return {
          appid,
          name: typeof g.name === 'string' && g.name.trim() ? g.name : `App ${appid}`,
          minutesTotal: toCount(g.playtime_forever),
          minutes2Weeks: toCount(g.playtime_2weeks),
          lastPlayed: toIso(g.rtime_last_played),
          icon: iconImage(appid, g.img_icon_url),
          header: headerImage(appid),
        };
      });
  });
}

// Profile + owned games together, with a clear reason when they're unavailable.
// A fully private profile is reported as reason "profile"; a public profile
// with only its game details hidden is reported as reason "library".
async function getLibrary(steamid) {
  const profile = await getPlayerSummary(steamid);
  if (!profile.isPublic) throw privateError('profile');
  const owned = await getOwnedGames(steamid);
  return { profile, owned };
}

async function getGameGenre(appid) {
  return cached(`genre:${appid}`, 24 * 3600e3, async () => {
    const res = await fetch(`https://store.steampowered.com/api/appdetails?appids=${appid}`);
    if (!res.ok) throw new SteamError(`Steam store API ${res.status}`, 502);

    const data = await res.json();
    const genres = data?.[appid]?.data?.genres;
    return Array.isArray(genres) && genres.length > 0
      ? genres.map((genre) => genre.description).join(', ')
      : 'Unknown genre';
  });
}

// Builds the stats payload the frontend / card generator consumes.
// from/to (ISO dates, optional) filter by *last played* date — see note in README section of chat.
async function getProfileStats(steamid, { from, to, top = 10 } = {}) {
  const { profile, owned } = await getLibrary(steamid);

  const fromT = from ? Date.parse(from) : -Infinity;
  const toT = to ? Date.parse(to) : Infinity;

  const played = owned
    .filter((g) => g.minutesTotal > 0)
    .filter((g) => {
      if (!from && !to) return true;
      const t = g.lastPlayed ? Date.parse(g.lastPlayed) : NaN;
      return t >= fromT && t <= toT;
    })
    .sort((a, b) => b.minutesTotal - a.minutesTotal);

  const totalMinutes = played.reduce((s, g) => s + g.minutesTotal, 0);
  const recent = owned
    .filter((g) => g.minutes2Weeks > 0)
    .sort((a, b) => b.minutes2Weeks - a.minutes2Weeks);
  let genre = 'Genre unavailable';
  if (recent[0]) {
    try {
      genre = await getGameGenre(recent[0].appid);
    } catch (err) {
      console.warn(`[steam] Unable to load genre for app ${recent[0].appid}`, err);
    }
  }
  const mostPlayedLast2Weeks = recent[0]
    ? {
        ...recent[0],
        genre,
      }
    : null;

  // Lets the frontend show "no games yet" instead of a page full of zeros.
  //   NO_GAMES     → library is empty
  //   NO_PLAYTIME  → owns games but has never played any
  //   NO_MATCHES   → nothing played inside the from/to range
  let emptyReason = null;
  if (owned.length === 0) emptyReason = 'NO_GAMES';
  else if (!owned.some((g) => g.minutesTotal > 0)) emptyReason = 'NO_PLAYTIME';
  else if (played.length === 0) emptyReason = 'NO_MATCHES';

  return {
    profile,
    isEmpty: emptyReason !== null,
    emptyReason,
    range: { from: from ?? null, to: to ?? null },
    totals: {
      gamesOwned: owned.length,
      gamesPlayed: played.length,
      neverPlayed: owned.filter((g) => g.minutesTotal === 0).length,
      hoursPlayed: Math.round(totalMinutes / 60),
      hoursLast2Weeks: Math.round(recent.reduce((s, g) => s + g.minutes2Weeks, 0) / 60),
    },
    topGames: played.slice(0, top).map((g) => ({
      ...g,
      hours: +(g.minutesTotal / 60).toFixed(1),
      share: totalMinutes ? +(g.minutesTotal / totalMinutes).toFixed(3) : 0,
    })),
    recentGames: recent.slice(0, top),
    mostPlayedLast2Weeks,
    allPlayed: played,
  };
}

module.exports = {
  SteamError,
  isSteamId64,
  toCount,
  toIso,
  clearCache,
  getLibrary,
  call,
  cached,
  resolveSteamId,
  getPlayerSummary,
  getOwnedGames,
  getProfileStats,
};
