const steam = require("./steam");

// Extracts sets of all owned and played game IDs (played time greater than zero)
// Returns an object with two sets: { all: Set, played: Set }
function extractLibrarySets(games) {
  const all = new Set();
  const played = new Set();
  for (const g of games) {
    all.add(g.appid);
    if (g.minutesTotal > 0) played.add(g.appid);
  }
  return { all, played };
}

// Calculates the Jaccard similarity between two sets of game IDs
// Jaccard formula: (A ∩ B) / (A ∪ B)
function getJaccardSimilarity(setA, setB) {
  // Calculates the games owned by both the players
  let intersection = 0;
  for (const id of setA) if (setB.has(id)) intersection++;

  // Taked the total size of both sets and subtracts intersection to remove duplocates
  const union = setA.size + setB.size - intersection;
  return union ? +(intersection / union).toFixed(3) : 0;
}

// Statiistics for the player
function summarizePlayer(profile, owned) {
  let gamesPlayed = 0;
  let totalMinutes = 0;
  let recentMinutes = 0;
  let topGame = null;

  for (const g of owned) {
    totalMinutes += g.minutesTotal;
    recentMinutes += g.minutes2Weeks;

    // Tracks the gmaes' playtime and update the top played game
    if (g.minutesTotal > 0) {
      gamesPlayed++;
      if (!topGame || g.minutesTotal > topGame.minutesTotal) {
        topGame = g;
      }
    }
  }

  return {
    //  Profile and Statistics
    profile: {
      steamid: profile.steamid,
      name: profile.personaname || profile.name,
      avatar: profile.avatarfull || profile.avatar,
      profileUrl: profile.profileurl || profile.profileUrl,
    },
    stats: {
      gamesOwned: owned.length,
      gamesPlayed,
      neverPlayed: owned.length - gamesPlayed,
      hoursPlayed: Math.round(totalMinutes / 60),
      hoursLast2Weeks: Math.round(recentMinutes / 60),
    },
    topGame: topGame && {
      name: topGame.name,
      header: topGame.header,
      hours: +(topGame.minutesTotal / 60).toFixed(1),
    },
  };
}

async function getComparison(idA, idB) {
  // Fetch both players' profiles and owned games in parallel
  // Tag errors with which player failed so the UI can say "your friend's library is hidden"
  const load = (id, player) =>
    steam.getLibrary(id).catch((err) => {
      if (err instanceof steam.SteamError) err.extra = { ...err.extra, player };
      throw err;
    });
  const [{ profile: profileA, owned: gamesA }, { profile: profileB, owned: gamesB }] =
    await Promise.all([load(idA, 'a'), load(idB, 'b')]);

  // Convert Player's B games into a map
  const mapB = new Map(gamesB.map((g) => [g.appid, g]));

  // Find shared games between the players
  const shared = [];
  for (const g of gamesA) {
    const matchB = mapB.get(g.appid);
    if (matchB) {
      shared.push({
        appid: g.appid,
        name: g.name,
        header: g.header,
        minutesA: g.minutesTotal,
        minutesB: matchB.minutesTotal,
      });
    }
  }

  // Sort shared games by combined playtime (highest first)
  shared.sort((a, b) => b.minutesA + b.minutesB - (a.minutesA + a.minutesB));

  // Extracts sets of all owned and played game IDs
  const setsA = extractLibrarySets(gamesA);
  const setsB = extractLibrarySets(gamesB);

  // Returns the final similarity response
  return {
    players: [
      summarizePlayer(profileA, gamesA),
      summarizePlayer(profileB, gamesB),
    ],
    sharedCount: shared.length,
    shared: shared.slice(0, 50),
    similarity: {
      owned: getJaccardSimilarity(setsA.all, setsB.all),
      played: getJaccardSimilarity(setsA.played, setsB.played),
    },
  };
}

module.exports = { getComparison };
