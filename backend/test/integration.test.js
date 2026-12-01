// Tests with a fake dummy steam to ease API calls
//
// Covers the main user flow (search, profile, achievements) and the edge
// cases: private profiles, hidden libraries, empty libraries, malformed data.
//
// Run: npm test

const { test, describe, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

const { installFakeSteam, startServer, IDS, sampleGames } = require('./helpers/fakeSteam');
const fake = installFakeSteam();
const steam = require('../steam');

let api;
const quietWarn = console.warn;

before(async () => {
  console.warn = () => {}; // services log skipped games etc.; keep output clean
  api = await startServer();
});
after(async () => {
  console.warn = quietWarn;
  await api.close();
  fake.restore();
});

beforeEach(() => {
  fake.reset();
  steam.clearCache();

  fake.addPlayer({ steamid: IDS.publicUser, vanity: 'gabelogannewell', name: 'Rabscuttle', games: sampleGames });
  fake.addPlayer({ steamid: IDS.privateProfile, vanity: 'secretive', visibility: 1 });
  fake.addPlayer({ steamid: IDS.hiddenLibrary, vanity: 'hiddenlib', ownedResponse: {} });
  fake.addPlayer({ steamid: IDS.emptyLibrary, vanity: 'newbie', ownedResponse: { game_count: 0 } });
  fake.addPlayer({
    steamid: IDS.neverPlayed,
    games: [{ appid: 10, name: 'Counter-Strike', playtime_forever: 0 }],
  });

  fake.addGameAchievements(620, IDS.publicUser, [
    { apiname: 'WAKE_UP', achieved: 1, unlocktime: 1700000000, percent: 90.123 },
    { apiname: 'RARE_ONE', achieved: 1, unlocktime: 1710000000, percent: 1.5 },
    { apiname: 'LOCKED', achieved: 0, unlocktime: 0, percent: 30 },
  ]);
  // Dota 2 (570): no achievements → Steam says "no stats"
  fake.addGameAchievements(570, IDS.publicUser, [], 'nostats');
});

// ---------------------------------------------------------------------------
describe('happy path: search → profile → achievements', () => {
  test('search by vanity, SteamID64 and profile URLs all resolve', async () => {
    for (const q of [
      'gabelogannewell',
      'GabeLoganNewell',
      IDS.publicUser,
      'https://steamcommunity.com/id/gabelogannewell/',
      `https://steamcommunity.com/profiles/${IDS.publicUser}`,
    ]) {
      const res = await api.get(`/api/search?q=${encodeURIComponent(q)}`);
      assert.equal(res.status, 200, q);
      assert.equal(res.body.steamid, IDS.publicUser, q);
      assert.equal(res.body.name, 'Rabscuttle');
      assert.equal(res.body.isPublic, true);
      assert.equal(res.body.countryCode, 'CA');
    }
  });

  test('profile stats are computed correctly', async () => {
    const res = await api.get(`/api/profile/${IDS.publicUser}`);
    assert.equal(res.status, 200);
    const b = res.body;

    assert.equal(b.isEmpty, false);
    assert.equal(b.emptyReason, null);
    assert.deepEqual(b.totals, {
      gamesOwned: 3,
      gamesPlayed: 2,
      neverPlayed: 1,
      hoursPlayed: Math.round((52340 + 2472) / 60),
      hoursLast2Weeks: Math.round(420 / 60),
    });
    // sorted by playtime, highest first
    assert.deepEqual(b.topGames.map((g) => g.appid), [570, 620]);
    assert.equal(b.topGames[0].hours, 872.3);
    assert.ok(Math.abs(b.topGames[0].share + b.topGames[1].share - 1) < 0.01);
    assert.equal(b.mostPlayedLast2Weeks.appid, 570);
    assert.equal(b.mostPlayedLast2Weeks.genre, 'Action');
    // never-played game has null lastPlayed rather than 1970
    assert.equal(b.allPlayed.find((g) => g.appid === 400), undefined);
  });

  test('achievement overview aggregates across games', async () => {
    const res = await api.get(`/api/achievements/${IDS.publicUser}`);
    assert.equal(res.status, 200);
    const b = res.body;

    assert.equal(b.isEmpty, false);
    assert.equal(b.gamesChecked, 2); // only played games
    assert.equal(b.totals.gamesWithAchievements, 1); // Dota has none
    assert.equal(b.totals.unlocked, 2);
    assert.equal(b.totals.total, 3);
    assert.equal(b.totals.averageCompletion, 0.667);
    assert.equal(b.rarestUnlocked[0].apiName, 'RARE_ONE');
    assert.equal(b.rarestUnlocked[0].globalPercent, 1.5);
    assert.equal(b.recentUnlocks[0].apiName, 'RARE_ONE'); // newest first
  });

  test('single-game achievement detail', async () => {
    const res = await api.get(`/api/achievements/${IDS.publicUser}/620`);
    assert.equal(res.status, 200);
    const b = res.body;
    assert.equal(b.name, 'Portal 2');
    assert.equal(b.total, 3);
    assert.equal(b.unlocked, 2);
    // unlocked first (newest first), then locked
    assert.deepEqual(b.achievements.map((a) => a.apiName), ['RARE_ONE', 'WAKE_UP', 'LOCKED']);
    assert.equal(b.achievements[2].unlockedAt, null);
    assert.match(b.achievements[2].icon, /_gray/);
  });

  test('game without achievements is not an error', async () => {
    const res = await api.get(`/api/achievements/${IDS.publicUser}/570`);
    assert.equal(res.status, 200);
    assert.equal(res.body.hasAchievements, false);
    assert.equal(res.body.total, 0);
  });

});

// ---------------------------------------------------------------------------
describe('private profiles & hidden libraries', () => {
  test('search still finds a private profile, flagged isPublic=false', async () => {
    const res = await api.get('/api/search?q=secretive');
    assert.equal(res.status, 200);
    assert.equal(res.body.isPublic, false);
    assert.equal(res.body.countryCode, null);
    assert.equal(res.body.createdAt, null);
  });

  test('private profile → 403 PRIVATE reason=profile', async () => {
    const res = await api.get(`/api/profile/${IDS.privateProfile}`);
    assert.equal(res.status, 403);
    assert.equal(res.body.code, 'PRIVATE');
    assert.equal(res.body.reason, 'profile');
  });

  test('hidden library → 403 PRIVATE reason=library', async () => {
    const res = await api.get(`/api/profile/${IDS.hiddenLibrary}`);
    assert.equal(res.status, 403);
    assert.equal(res.body.code, 'PRIVATE');
    assert.equal(res.body.reason, 'library');
  });

  test('achievements endpoints report private / hidden too', async () => {
    for (const [id, reason] of [
      [IDS.privateProfile, 'profile'],
      [IDS.hiddenLibrary, 'library'],
    ]) {
      for (const path of [`/api/achievements/${id}`, `/api/achievements/${id}/620`]) {
        const res = await api.get(path);
        assert.equal(res.status, 403, path);
        assert.equal(res.body.reason, reason, path);
      }
    }
  });

  test('achievements hidden while games are public → 403 reason=library', async () => {
    fake.addGameAchievements(620, IDS.publicUser, [], 'private');
    const res = await api.get(`/api/achievements/${IDS.publicUser}`);
    assert.equal(res.status, 403);
    assert.equal(res.body.reason, 'library');
  });

});

// ---------------------------------------------------------------------------
describe('empty libraries', () => {
  test('owns no games → 200 with isEmpty / NO_GAMES and zeroed totals', async () => {
    const res = await api.get(`/api/profile/${IDS.emptyLibrary}`);
    assert.equal(res.status, 200);
    assert.equal(res.body.isEmpty, true);
    assert.equal(res.body.emptyReason, 'NO_GAMES');
    assert.deepEqual(res.body.totals, {
      gamesOwned: 0,
      gamesPlayed: 0,
      neverPlayed: 0,
      hoursPlayed: 0,
      hoursLast2Weeks: 0,
    });
    assert.deepEqual(res.body.topGames, []);
    assert.equal(res.body.mostPlayedLast2Weeks, null);
  });

  test('owns games but never played → NO_PLAYTIME', async () => {
    const res = await api.get(`/api/profile/${IDS.neverPlayed}`);
    assert.equal(res.status, 200);
    assert.equal(res.body.emptyReason, 'NO_PLAYTIME');
    assert.equal(res.body.totals.gamesOwned, 1);
  });

  test('date range with no matches → NO_MATCHES', async () => {
    const res = await api.get(`/api/profile/${IDS.publicUser}?from=2001-01-01&to=2001-12-31`);
    assert.equal(res.status, 200);
    assert.equal(res.body.emptyReason, 'NO_MATCHES');
    assert.deepEqual(res.body.topGames, []);
  });

  test('achievements on empty library → 200 isEmpty, no NaN', async () => {
    const res = await api.get(`/api/achievements/${IDS.emptyLibrary}`);
    assert.equal(res.status, 200);
    assert.equal(res.body.isEmpty, true);
    assert.equal(res.body.emptyReason, 'NO_GAMES');
    assert.equal(res.body.totals.averageCompletion, 0);
    assert.deepEqual(res.body.games, []);
  });

  test('achievements when no played game has achievements → NO_ACHIEVEMENTS', async () => {
    fake.addGameAchievements(620, IDS.publicUser, [], 'nostats');
    const res = await api.get(`/api/achievements/${IDS.publicUser}`);
    assert.equal(res.status, 200);
    assert.equal(res.body.emptyReason, 'NO_ACHIEVEMENTS');
  });

});

// ---------------------------------------------------------------------------
describe('invalid / unexpected data', () => {
  test('unknown vanity → 404 NOT_FOUND', async () => {
    const res = await api.get('/api/search?q=nobodyhere');
    assert.equal(res.status, 404);
    assert.equal(res.body.code, 'NOT_FOUND');
  });

  test('junk game entries are cleaned instead of crashing', async () => {
    fake.addPlayer({
      steamid: IDS.junkData,
      ownedResponse: {
        game_count: 6,
        games: [
          null,
          { name: 'no appid', playtime_forever: 50 },
          { appid: 'abc', playtime_forever: 50 },
          { appid: 1, playtime_forever: 'lots', playtime_2weeks: -10, rtime_last_played: 'nope' },
          { appid: 2, name: '', playtime_forever: 120 },
          { appid: 3, name: 'Fine', playtime_forever: 60, playtime_2weeks: 60, rtime_last_played: 1700000000 },
        ],
      },
    });
    const res = await api.get(`/api/profile/${IDS.junkData}`);
    assert.equal(res.status, 200);
    const b = res.body;
    assert.equal(b.totals.gamesOwned, 3); // null / missing / non-numeric appids dropped
    assert.equal(b.totals.hoursPlayed, 3); // (0 + 120 + 60) / 60
    const g1 = b.allPlayed.concat(b.topGames).find((g) => g.appid === 1);
    assert.equal(g1, undefined); // 'lots' → 0 minutes → not "played"
    assert.equal(b.topGames.find((g) => g.appid === 2).name, 'App 2'); // name fallback
    // no NaN anywhere in the payload
    assert.ok(!JSON.stringify(b).includes('NaN'));
  });

  test('Steam returns non-JSON → 502 STEAM_ERROR', async () => {
    fake.override('GetPlayerSummaries', () => new Response('<html>Error</html>', { status: 200 }));
    const origError = console.error;
    console.error = () => {};
    try {
      const res = await api.get(`/api/profile/${IDS.publicUser}`);
      assert.equal(res.status, 502);
      assert.equal(res.body.code, 'STEAM_ERROR');
    } finally {
      console.error = origError;
    }
  });

  test('broken schema / global % still returns achievements', async () => {
    fake.override('GetSchemaForGame', () => new Response('not json'));
    fake.override('GetGlobalAchievementPercentagesForApp', () =>
      new Response(JSON.stringify({ achievementpercentages: { achievements: 'bad' } }))
    );
    const res = await api.get(`/api/achievements/${IDS.publicUser}/620`);
    assert.equal(res.status, 200);
    assert.equal(res.body.total, 3);
    assert.equal(res.body.achievements[0].globalPercent, null);
    assert.equal(res.body.achievements[0].name, 'RARE_ONE'); // falls back to api name
  });

  test('one broken game does not fail the overview', async () => {
    fake.override('GetPlayerAchievements', (url) =>
      url.searchParams.get('appid') === '570'
        ? new Response('', { status: 500 })
        : new Response(
            JSON.stringify({
              playerstats: {
                success: true,
                gameName: 'Portal 2',
                achievements: [{ apiname: 'WAKE_UP', achieved: 1, unlocktime: 1700000000 }, { bogus: true }],
              },
            })
          )
    );
    const res = await api.get(`/api/achievements/${IDS.publicUser}`);
    assert.equal(res.status, 200);
    assert.equal(res.body.totals.gamesWithAchievements, 1);
    assert.equal(res.body.totals.total, 1); // malformed entry dropped
  });
});