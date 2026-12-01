// routes.js — Express routes for search + profile stats
// Mount with: app.use('/api', require('./routes'));

const express = require("express");
const steam = require("./steam");
const achievements = require("./achievements");
const compare = require("./compare");

const router = express.Router();

const wrap = (fn) => (req, res) =>
  fn(req, res).catch((err) => {
    const status = err.status || 500;
    if (status >= 500) console.error(err);
    // Don't leak internal messages for unexpected bugs
    const message =
      err instanceof steam.SteamError ? err.message : "Something went wrong";
    res
      .status(status)
      .json({ error: message, code: err.code || "ERROR", ...(err.extra || {}) });
  });

const badInput = (message) => new steam.SteamError(message, 400, "BAD_INPUT");

// Shared validation for :steamid
function requireSteamId(value) {
  if (!steam.isSteamId64(value)) throw badInput("Invalid SteamID64");
  return value;
}

// ?top= → integer clamped to [1, max]; missing/garbage → fallback
function parseTop(value, fallback, max) {
  if (value === undefined || value === "") return fallback;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1) throw badInput("`top` must be a positive whole number");
  return Math.min(n, max);
}

// ?from= / ?to= → strict YYYY-MM-DD, real calendar date, from <= to
function parseDate(value, name) {
  if (value === undefined || value === "") return undefined;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw badInput(`\`${name}\` must be a date in YYYY-MM-DD format`);
  }
  const d = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value) {
    throw badInput(`\`${name}\` is not a real date`);
  }
  return value;
}

// Express turns ?q=a&q=b into an array; only accept a single string
function singleQuery(value) {
  if (Array.isArray(value) || (value !== undefined && typeof value !== "string")) {
    throw badInput("Search must be a single value");
  }
  return value;
}

// GET /api/search?q=<vanity | steamid64 | profile url>
// → lightweight profile card for the search results UI
router.get(
  "/search",
  wrap(async (req, res) => {
    const steamid = await steam.resolveSteamId(singleQuery(req.query.q));
    const profile = await steam.getPlayerSummary(steamid);
    res.json(profile);
  }),
);

// GET /api/profile/:steamid?from=2026-01-01&to=2026-12-31&top=10
// → full stats payload (also what a shared link /u/:steamid would fetch)
router.get(
  "/profile/:steamid",
  wrap(async (req, res) => {
    const steamid = requireSteamId(req.params.steamid);
    const from = parseDate(req.query.from, "from");
    const to = parseDate(req.query.to, "to");
    if (from && to && from > to) throw badInput("`from` must be before `to`");
    const stats = await steam.getProfileStats(steamid, {
      from,
      // include the whole "to" day
      to: to && `${to}T23:59:59.999Z`,
      top: parseTop(req.query.top, 10, 50),
    });
    stats.range = { from: from ?? null, to: to ?? null };
    res.set("Cache-Control", "public, max-age=300");
    res.json(stats);
  }),
);

// GET /api/achievements/:steamid?top=10
// → achievement summary across the player's most-played games
router.get(
  "/achievements/:steamid",
  wrap(async (req, res) => {
    const steamid = requireSteamId(req.params.steamid);
    const overview = await achievements.getAchievementOverview(steamid, {
      top: parseTop(req.query.top, 10, 25),
    });
    res.set("Cache-Control", "public, max-age=300");
    res.json(overview);
  }),
);

// GET /api/achievements/:steamid/:appid
// → every achievement in one game, unlocked or not
router.get(
  "/achievements/:steamid/:appid",
  wrap(async (req, res) => {
    const { steamid, appid } = req.params;
    if (!steam.isSteamId64(steamid) || !/^[1-9]\d{0,9}$/.test(appid)) {
      return res
        .status(400)
        .json({ error: "Invalid SteamID64 or app ID", code: "BAD_INPUT" });
    }
    const detail = await achievements.getGameAchievementDetail(steamid, appid);
    res.set("Cache-Control", "public, max-age=300");
    res.json(detail);
  }),
);

// GET /api/compare?a=<steamid|vanity|url>&b=<steamid|vanity|url>
// → side-by-side stats, shared games and similarity scores
router.get(
  "/compare",
  wrap(async (req, res) => {
    const [a, b] = await Promise.all([
      steam.resolveSteamId(singleQuery(req.query.a)),
      steam.resolveSteamId(singleQuery(req.query.b)),
    ]);
    if (a === b) {
      return res.status(400).json({
        error: "Pick a different player to compare with",
        code: "BAD_INPUT",
      });
    }
    const result = await compare.getComparison(a, b);
    res.set("Cache-Control", "public, max-age=300");
    res.json(result);
  }),
);

module.exports = router;
