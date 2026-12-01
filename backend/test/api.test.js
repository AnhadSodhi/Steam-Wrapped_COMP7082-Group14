// test/api.test.js — endpoint tests for /api/search, /api/profile and /api/achievements.
//
// The service layer (steam.js / achievements.js) is stubbed here, so these tests
// only check the HTTP layer: routing, input validation, status codes, the error
// JSON shape and headers. See integration.test.js for the full stack.
//
// Run: npm test

const { test, describe, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');

process.env.STEAM_API_KEY = 'test-key';
const steam = require('../steam');
const achievements = require('../achievements');
const { startServer } = require('./helpers/fakeSteam');

const ID = '76561197960287930';

// --- tiny stub helper: replace a module function, restore after each test
const originals = [];
function stub(obj, name, impl) {
  originals.push([obj, name, obj[name]]);
  obj[name] = impl;
}
afterEach(() => {
  while (originals.length) {
    const [obj, name, fn] = originals.pop();
    obj[name] = fn;
  }
});

let api;
before(async () => {
  api = await startServer();
});
after(() => api.close());

const fakeProfile = {
  steamid: ID,
  name: 'Rabscuttle',
  avatar: 'https://avatars/full.jpg',
  profileUrl: `https://steamcommunity.com/profiles/${ID}/`,
  isPublic: true,
  countryCode: 'US',
  createdAt: '2003-09-12T18:00:00.000Z',
};

// ---------------------------------------------------------------------------
describe('GET /api/search', () => {
  test('returns the profile card for a valid search', async () => {
    let searched;
    stub(steam, 'resolveSteamId', async (q) => {
      searched = q;
      return ID;
    });
    stub(steam, 'getPlayerSummary', async () => fakeProfile);

    const res = await api.get('/api/search?q=gabelogannewell');
    assert.equal(res.status, 200);
    assert.equal(searched, 'gabelogannewell');
    assert.deepEqual(res.body, fakeProfile);
  });

  test('400 BAD_INPUT when q is missing or blank', async () => {
    for (const path of ['/api/search', '/api/search?q=', '/api/search?q=%20%20']) {
      const res = await api.get(path);
      assert.equal(res.status, 400, path);
      assert.equal(res.body.code, 'BAD_INPUT');
      assert.equal(typeof res.body.error, 'string');
    }
  });

  test('unexpected bugs become a generic 500 without leaking the message', async () => {
    stub(steam, 'resolveSteamId', async () => {
      throw new TypeError('cannot read properties of undefined (secret internals)');
    });
    const origError = console.error;
    console.error = () => {}; // keep test output clean
    try {
      const res = await api.get('/api/search?q=boom');
      assert.equal(res.status, 500);
      assert.equal(res.body.code, 'ERROR');
      assert.ok(!res.body.error.includes('secret'));
    } finally {
      console.error = origError;
    }
  });
});

// ---------------------------------------------------------------------------
describe('GET /api/profile/:steamid', () => {
  const stats = { profile: fakeProfile, isEmpty: false, totals: {}, topGames: [] };

  test('200 with stats and a cache header', async () => {
    let opts;
    stub(steam, 'getProfileStats', async (id, o) => {
      opts = o;
      return { ...stats };
    });
    const res = await api.get(`/api/profile/${ID}`);
    assert.equal(res.status, 200);
    assert.equal(res.body.profile.steamid, ID);
    assert.equal(opts.top, 10); // default
    assert.match(res.headers.get('cache-control'), /max-age=300/);
  });

  test('top is clamped to 50', async () => {
    let opts;
    stub(steam, 'getProfileStats', async (id, o) => ((opts = o), { ...stats }));
    await api.get(`/api/profile/${ID}?top=999`);
    assert.equal(opts.top, 50);
  });

  test('passes a validated date range and echoes it back', async () => {
    let opts;
    stub(steam, 'getProfileStats', async (id, o) => ((opts = o), { ...stats }));
    const res = await api.get(`/api/profile/${ID}?from=2026-01-01&to=2026-06-30`);
    assert.equal(res.status, 200);
    assert.equal(opts.from, '2026-01-01');
    assert.equal(opts.to, '2026-06-30T23:59:59.999Z'); // whole "to" day included
    assert.deepEqual(res.body.range, { from: '2026-01-01', to: '2026-06-30' });
  });

  for (const bad of ['abc', '123']) {
    test(`400 BAD_INPUT for steamid "${bad}"`, async () => {
      const res = await api.get(`/api/profile/${bad}`);
      assert.equal(res.status, 400);
      assert.equal(res.body.code, 'BAD_INPUT');
    });
  }

  for (const [query, why] of [
    ['top=-5', 'negative top'],
    ['from=2026-02-30', 'impossible date'],
    ['from=2026-12-01&to=2026-01-01', 'from after to'],
  ]) {
    test(`400 BAD_INPUT for ${why}`, async () => {
      stub(steam, 'getProfileStats', async () => assert.fail('service should not be called'));
      const res = await api.get(`/api/profile/${ID}?${query}`);
      assert.equal(res.status, 400);
      assert.equal(res.body.code, 'BAD_INPUT');
    });
  }

});

// ---------------------------------------------------------------------------
describe('GET /api/achievements/:steamid', () => {
  test('200 with overview, default top=10', async () => {
    let opts;
    stub(achievements, 'getAchievementOverview', async (id, o) => {
      opts = o;
      return { steamid: id, isEmpty: false, games: [] };
    });
    const res = await api.get(`/api/achievements/${ID}`);
    assert.equal(res.status, 200);
    assert.equal(res.body.steamid, ID);
    assert.equal(opts.top, 10);
    assert.match(res.headers.get('cache-control'), /max-age=300/);
  });

  test('top is clamped to 25', async () => {
    let opts;
    stub(achievements, 'getAchievementOverview', async (id, o) => ((opts = o), {}));
    await api.get(`/api/achievements/${ID}?top=100`);
    assert.equal(opts.top, 25);
  });

  test('400 for invalid steamid / top', async () => {
    for (const path of [`/api/achievements/nope`, `/api/achievements/${ID}?top=0`]) {
      const res = await api.get(path);
      assert.equal(res.status, 400, path);
      assert.equal(res.body.code, 'BAD_INPUT');
    }
  });

});

describe('GET /api/achievements/:steamid/:appid', () => {
  test('200 with game detail', async () => {
    let args;
    stub(achievements, 'getGameAchievementDetail', async (...a) => {
      args = a;
      return { appid: 620, total: 0, achievements: [] };
    });
    const res = await api.get(`/api/achievements/${ID}/620`);
    assert.equal(res.status, 200);
    assert.deepEqual(args, [ID, '620']);
  });

  for (const appid of ['abc', '0']) {
    test(`400 BAD_INPUT for appid "${appid}"`, async () => {
      const res = await api.get(`/api/achievements/${ID}/${appid}`);
      assert.equal(res.status, 400);
      assert.equal(res.body.code, 'BAD_INPUT');
    });
  }
});