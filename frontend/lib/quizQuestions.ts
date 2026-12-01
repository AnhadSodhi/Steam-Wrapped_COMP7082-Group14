export type Game = {
  appid: number;
  name: string;
  minutesTotal: number;
  minutes2Weeks: number;
  lastPlayed: string | null;
  header: string;
};

export type AchievementStats = {
  gamesChecked: number;
  totals: { unlocked: number; total: number; perfectGames: number };
  games: { appid: number; name: string; header: string; unlocked: number }[];
  rarestUnlocked: {
    apiName: string;
    name: string;
    globalPercent: number | null;
    game: { appid: number; name: string };
  }[];
};

export type SteamStats = {
  allPlayed: Game[];
  totals: {
    gamesOwned?: number;
    gamesPlayed?: number;
    neverPlayed: number;
    hoursPlayed?: number;
    hoursLast2Weeks?: number;
  };
  achievements?: AchievementStats | null;
};

export type Question = {
  id: string;
  category: string;
  title: string;
  question: string;
  options: { id: string; label: string; image?: string }[];
  correctAnswer: string;
  reveal: string;
};

// Formats game minutes into hour
const formatHours = (g: Game) => `${(g.minutesTotal / 60).toFixed(1)} hours`;

// Randomize quiz questions and choices
const shuffle = <T>(items: T[]): T[] => {
  const res = [...items];
  for (let i = res.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [res[i], res[j]] = [res[j], res[i]];
  }
  return res;
};

// Selects a mix of fresh questions
const pick = (pool: Question[], count: number, prevIds: string[]) => {
  const fresh = shuffle(pool.filter((q) => !prevIds.includes(q.id)));
  const old = shuffle(pool.filter((q) => prevIds.includes(q.id)));
  return [...fresh, ...old].slice(0, count);
};

export function generateQuestions(
  stats: SteamStats,
  prevIds: string[] = [],
): Question[] {
  // Filter out unplayed games and sort by lifetime playtime descending
  const played = (stats.allPlayed || [])
    .filter((g) => g.minutesTotal > 0)
    .sort((a, b) => b.minutesTotal - a.minutesTotal);

  // Require at least 4 played games to generate quiz questions
  if (played.length < 4) return [];

  const recent = played.filter((g) => g.minutes2Weeks > 0);
  const top = played[0];
  const neverPlayed = stats.totals?.neverPlayed ?? 0;

  const data = {
    played,
    recent,
    top,
    neverPlayed,
    gamesOwned: stats.totals?.gamesOwned ?? played.length + neverPlayed,
    gamesPlayed: stats.totals?.gamesPlayed ?? played.length,
    hoursPlayed:
      stats.totals?.hoursPlayed ??
      Math.round(played.reduce((s, g) => s + g.minutesTotal, 0) / 60),
    hoursLast2Weeks:
      stats.totals?.hoursLast2Weeks ??
      Math.round(recent.reduce((s, g) => s + g.minutes2Weeks, 0) / 60),
  };

  // Number-based questions
  const numberItems = [
    {
      id: "hour-guess",
      cat: "NUMBER CHALLENGE",
      title: "The Hour Guess",
      q: `How many lifetime hours have you spent playing ${top.name}?`,
      ans: Math.round(top.minutesTotal / 60),
      unit: "hours",
    },
    {
      id: "backlog",
      cat: "BACKLOG GRAVEYARD",
      title: "The Backlog Graveyard",
      q: "How many games in your library have you never played?",
      ans: neverPlayed,
      unit: "games",
    },
    {
      id: "total-playtime",
      cat: "LIFETIME STATS",
      title: "The Big Total",
      q: "How many total hours have you played across your Steam library?",
      ans: data.hoursPlayed,
      unit: "hours",
    },
    {
      id: "games-owned",
      cat: "LIBRARY CHECK",
      title: "The Collector",
      q: "How many games do you own on Steam?",
      ans: data.gamesOwned,
      unit: "games",
    },
    {
      id: "recent-hours",
      cat: "YOUR CURRENT ERA",
      title: "Two-Week Grind",
      q: "How many total hours have you played in the last two weeks?",
      ans: data.hoursLast2Weeks,
      unit: "hours",
    },
  ];

  const numbers: Question[] = numberItems.map((item) => {
    // Generate multiple-choice offsets around the correct answer
    const gap = Math.max(3, Math.round(item.ans * 0.25));
    const choices = new Set([
      item.ans,
      Math.max(0, item.ans - gap),
      item.ans + gap,
      item.ans + gap * 2,
    ]);
    for (let n = item.ans + 1; choices.size < 4; n++) choices.add(n);

    return {
      id: item.id,
      category: item.cat,
      title: item.title,
      question: item.q,
      options: shuffle([...choices]).map((n) => ({
        id: String(n),
        label: `${n.toLocaleString()} ${item.unit}`,
      })),
      correctAnswer: String(item.ans),
      reveal: `The actual number is ${item.ans.toLocaleString()} ${item.unit}!`,
    };
  });

  // Game-specific trivia questions
  const gameItems = [
    {
      id: "time-thief",
      cat: "THE BIG REVEAL",
      title: "The Time Thief",
      q: "Which game has stolen the most hours of your life?",
      src: played,
      metric: (g: Game) => g.minutesTotal,
      reveal: (g: Game) => `${g.name}: ${formatHours(g)} of lifetime playtime`,
    },
    {
      id: "recent",
      cat: "YOUR CURRENT ERA",
      title: "Current Obsession",
      q: "Which game dominated your last two weeks?",
      src: recent.length ? recent : played,
      metric: (g: Game) => g.minutes2Weeks || g.minutesTotal,
      reveal: (g: Game) =>
        `${g.name}: ${(g.minutes2Weeks / 60).toFixed(1)} hours recently`,
    },
    {
      id: "versus",
      cat: "HEAD TO HEAD",
      title: "The Ultimate Showdown",
      q: "Which of these two games have you played more?",
      src: played,
      metric: (g: Game) => g.minutesTotal,
      choices: 2,
      reveal: (g: Game, others: Game[]) =>
        `${g.name}: ${formatHours(g)} vs. ${others[0].name}: ${formatHours(others[0])}`,
    },
    {
      id: "forgotten",
      cat: "THE HIDDEN GEM",
      title: "The Forgotten Favorite",
      q: "Which of these games has the fewest lifetime hours?",
      src: played,
      metric: (g: Game) => g.minutesTotal,
      lowest: true,
      reveal: (g: Game) => `${g.name}: ${formatHours(g)} of lifetime playtime`,
    },
  ];

  const games: Question[] = gameItems
    .map((item) => {
      const sorted = [...item.src].sort((a, b) =>
        item.lowest
          ? item.metric(a) - item.metric(b)
          : item.metric(b) - item.metric(a),
      );
      const winner = sorted[0];
      const others = sorted
        .slice(1)
        .filter((g) => item.metric(g) !== item.metric(winner))
        .slice(0, (item.choices ?? 4) - 1);

      return {
        id: item.id,
        category: item.cat,
        title: item.title,
        question: item.q,
        options: shuffle([winner, ...others]).map((g) => ({
          id: String(g.appid),
          label: g.name,
          image: g.header,
        })),
        correctAnswer: String(winner.appid),
        reveal: item.reveal(winner, others),
      };
    })
    .filter(Boolean);

  // Achievement milestone questions
  const ach = stats.achievements;
  const achQuestions: Question[] = [];
  if (ach && ach.games.length) {
    achQuestions.push({
      id: "ach-total",
      category: "TROPHY SHELF",
      title: "The Trophy Shelf",
      question: `How many achievements have you unlocked across your ${ach.gamesChecked} most-played games?`,
      options: shuffle([
        ach.totals.unlocked,
        ach.totals.unlocked + 50,
        Math.max(0, ach.totals.unlocked - 40),
        ach.totals.unlocked + 120,
      ]).map((n) => ({
        id: String(n),
        label: `${n.toLocaleString()} achievements`,
      })),
      correctAnswer: String(ach.totals.unlocked),
      reveal: `You have unlocked ${ach.totals.unlocked.toLocaleString()} achievements!`,
    });
  }

  // Combine and pick a randomized selection of questions
  const selected = [
    ...pick(numbers, 2, prevIds),
    ...pick(games, 2, prevIds),
    ...pick(achQuestions, 1, prevIds),
  ];
  return shuffle(selected);
}
