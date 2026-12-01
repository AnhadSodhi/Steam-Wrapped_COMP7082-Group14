// test/helpers/fakeSteam.js — replaces global fetch with a fake Steam Web API,
// and starts the Express app on a random port.
//
// Usage:
//   const fake = installFakeSteam();
//   fake.addPlayer({ steamid, vanity, games, ... });
//   const { url, close } = await startServer();
//   ...
//   fake.restore();

process.env.STEAM_API_KEY = process.env.STEAM_API_KEY || 'test-key';

const realFetch = global.fetch;

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

// Steam IDs used across the tests
const IDS = {
  publicUser: '76561197960287930',
  privateProfile: '76561197960287931',
  hiddenLibrary: '76561197960287932',
  emptyLibrary: '76561197960287933',
  neverPlayed: '76561197960287934',
  junkData: '76561197960287935',
};

function installFakeSteam() {
  const players = new Map(); // steamid -> player config
  const vanities = new Map(); // vanity -> steamid
  const games = new Map(); // appid -> { schema, global, playerAch: Map(steamid -> stats|error) }
  const overrides = new Map(); // path -> (url) => Response   (force errors, junk, 429...)

  function addPlayer({
    steamid,
    vanity,
    name = 'Test Player',
    visibility = 3, // 3 = public, 1 = private
    ownedResponse, // raw `response` object for GetOwnedGames (overrides `games`)
    games: owned = [],
  }) {
    players.set(steamid, { steamid, name, visibility, ownedResponse, owned });
    if (vanity) vanities.set(vanity.toLowerCase(), steamid);
  }

  // achievements: [{ apiname, achieved, unlocktime, percent, displayName }]
  // playerStatus: 'ok' | 'nostats' | 'private'
  function addGameAchievements(appid, steamid, achievements, playerStatus = 'ok') {
    const g = games.get(appid) || { schema: [], global: [], playerAch: new Map() };
    g.schema = achievements.map((a) => ({
      name: a.apiname,
      displayName: a.displayName || a.apiname,
      description: `${a.apiname} description`,
      hidden: 0,
      icon: `https://img/${a.apiname}.jpg`,
      icongray: `https://img/${a.apiname}_gray.jpg`,
    }));
    g.global = achievements.map((a) => ({ name: a.apiname, percent: a.percent ?? 50 }));
    g.playerAch.set(steamid, { status: playerStatus, achievements });
    games.set(appid, g);
  }

  function override(pathFragment, handler) {
    overrides.set(pathFragment, handler);
  }

  async function handle(input) {
    const url = new URL(typeof input === 'string' ? input : input.url ?? String(input));
    const p = url.pathname;
    const q = url.searchParams;

    for (const [fragment, handler] of overrides) {
      if (p.includes(fragment)) return handler(url);
    }

    if (p.includes('ResolveVanityURL')) {
      const id = vanities.get((q.get('vanityurl') || '').toLowerCase());
      return json({ response: id ? { success: 1, steamid: id } : { success: 42, message: 'No match' } });
    }

    if (p.includes('GetPlayerSummaries')) {
      const pl = players.get(q.get('steamids'));
      if (!pl) return json({ response: { players: [] } });
      const base = {
        steamid: pl.steamid,
        personaname: pl.name,
        profileurl: `https://steamcommunity.com/profiles/${pl.steamid}/`,
        avatarfull: 'https://avatars/full.jpg',
        communityvisibilitystate: pl.visibility,
      };
      // Steam omits these for private profiles
      if (pl.visibility === 3) Object.assign(base, { loccountrycode: 'CA', timecreated: 1063378800 });
      return json({ response: { players: [base] } });
    }

    if (p.includes('GetOwnedGames')) {
      const pl = players.get(q.get('steamid'));
      if (!pl || pl.visibility !== 3) return json({ response: {} }); // private → empty response
      if (pl.ownedResponse !== undefined) return json({ response: pl.ownedResponse });
      return json({ response: { game_count: pl.owned.length, games: pl.owned } });
    }

    if (p.includes('GetPlayerAchievements')) {
      const g = games.get(Number(q.get('appid')));
      const entry = g?.playerAch.get(q.get('steamid'));
      if (!entry || entry.status === 'nostats') {
        return json({ playerstats: { error: 'Requested app has no stats', success: false } }, 400);
      }
      if (entry.status === 'private') {
        return json({ playerstats: { error: 'Profile is not public', success: false } }, 403);
      }
      return json({
        playerstats: {
          steamID: q.get('steamid'),
          gameName: `Game ${q.get('appid')}`,
          success: true,
          achievements: entry.achievements.map(({ apiname, achieved, unlocktime }) => ({
            apiname,
            achieved,
            unlocktime,
          })),
        },
      });
    }

    if (p.includes('GetSchemaForGame')) {
      const g = games.get(Number(q.get('appid')));
      return json({ game: g ? { availableGameStats: { achievements: g.schema } } : {} });
    }

    if (p.includes('GetGlobalAchievementPercentagesForApp')) {
      const g = games.get(Number(q.get('gameid')));
      return json({ achievementpercentages: { achievements: g ? g.global : [] } });
    }

    if (url.hostname === 'store.steampowered.com') {
      const appid = q.get('appids');
      return json({ [appid]: { success: true, data: { genres: [{ description: 'Action' }] } } });
    }

    return json({ error: `fake steam: unhandled ${p}` }, 404);
  }

  global.fetch = async (input, init) => {
    const url = String(input?.url ?? input);
    // let requests to our own test server go through for real
    if (url.startsWith('http://127.0.0.1')) return realFetch(input, init);
    return handle(input);
  };

  return {
    addPlayer,
    addGameAchievements,
    override,
    reset() {
      players.clear();
      vanities.clear();
      games.clear();
      overrides.clear();
    },
    restore() {
      global.fetch = realFetch;
    },
  };
}

async function startServer() {
  const app = require('../../server');
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;
  return {
    base,
    async get(path) {
      const res = await fetch(base + path);
      const text = await res.text();
      let body = null;
      try {
        body = JSON.parse(text);
      } catch {
        body = text;
      }
      return { status: res.status, headers: res.headers, body };
    },
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

// A few realistic owned-games entries
const sampleGames = [
  { appid: 620, name: 'Portal 2', playtime_forever: 2472, playtime_2weeks: 120, img_icon_url: 'abc', rtime_last_played: 1764000000 },
  { appid: 570, name: 'Dota 2', playtime_forever: 52340, playtime_2weeks: 300, img_icon_url: 'def', rtime_last_played: 1764500000 },
  { appid: 400, name: 'Portal', playtime_forever: 0, playtime_2weeks: 0, img_icon_url: '', rtime_last_played: 0 },
];

module.exports = { installFakeSteam, startServer, IDS, sampleGames };