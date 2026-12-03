"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { FaArrowLeft, FaSteam, FaExclamationCircle } from "react-icons/fa";

type Player = {
  profile: {
    steamid: string;
    name: string;
    avatar: string;
    profileUrl: string;
  };
  stats: {
    gamesOwned: number;
    gamesPlayed: number;
    neverPlayed: number;
    hoursPlayed: number;
    hoursLast2Weeks: number;
  };
  topGame: { name: string; header: string; hours: number } | null;
};

type ComparisonData = {
  players: [Player, Player];
  sharedCount: number;
  shared: {
    appid: number;
    name: string;
    header: string;
    minutesA: number;
    minutesB: number;
  }[];
  similarity: { owned: number; played: number };
};

type StatConfig = {
  label: string;
  key: keyof Player["stats"];
  lowerWins?: boolean;
};

const STATS: StatConfig[] = [
  { label: "Games owned", key: "gamesOwned" },
  { label: "Games played", key: "gamesPlayed" },
  { label: "Never played", key: "neverPlayed", lowerWins: true },
  { label: "Total hours", key: "hoursPlayed" },
  { label: "Hours (last 2 weeks)", key: "hoursLast2Weeks" },
];

// Generayes a string based on Jaccard similarity score
const getVerdict = (s: number) =>
  s >= 0.5
    ? "Gaming twins"
    : s >= 0.25
      ? "Plenty in common"
      : s >= 0.1
        ? "Some overlap"
        : "Completely different";

export default function Compare({ steamid }: { steamid: string }) {
  const [friend, setFriend] = useState("");
  const [data, setData] = useState<ComparisonData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  // Handles form submissiion
  const handleCompare = async (e: FormEvent) => {
    e.preventDefault();
    if (!friend.trim()) return;
    setLoading(true);
    setError("");

    try {
      const res = await fetch(`/api/compare?a=${steamid}&b=${friend.trim()}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Comparison failed");
      setData(json);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="min-h-screen bg-[#0b1220] px-4 py-6 text-slate-100 sm:px-6 lg:px-10">
      <div className="mx-auto max-w-6xl">
        <Link
          href={`/dashboard/${steamid}`}
          className="inline-flex items-center gap-2 text-sm text-slate-300 hover:text-white"
        >
          <FaArrowLeft /> <FaSteam className="text-sky-400" /> Back to Steam
          Wrapped
        </Link>

        <h1 className="mt-4 text-3xl font-extrabold">Compare Libraries</h1>

        <form onSubmit={handleCompare} className="mt-4 flex gap-3">
          <input
            value={friend}
            onChange={(e) => setFriend(e.target.value)}
            placeholder="Friend's SteamID64, vanity name or URL"
            className="flex-1 rounded-xl border border-slate-700 bg-[#162235] px-4 py-2.5 text-sm focus:border-sky-400 focus:outline-none"
          />
          <button
            disabled={loading || !friend.trim()}
            className="rounded-xl bg-sky-500 px-6 py-2.5 font-bold hover:bg-sky-400 disabled:opacity-50"
          >
            {loading ? "Comparing..." : "Compare"}
          </button>
        </form>

        {error && (
          <div
            role="alert"
            className="mt-3 flex items-start gap-2 rounded-lg border border-red-500/20 bg-red-500/5 px-3 py-2 text-left text-sm text-red-400"
          >
            <FaExclamationCircle
              aria-hidden="true"
              className="mt-0.5 shrink-0"
            />
            <span className="min-w-0 break-words">{error}</span>
          </div>
        )}
        {data && <ResultsView data={data} />}
      </div>
    </main>
  );
}

function ResultsView({ data }: { data: ComparisonData }) {
  const [a, b] = data.players;
  const { owned, played } = data.similarity;

  return (
    <div className="mt-6 space-y-6">
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="rounded-2xl border border-slate-700 bg-[#162235] p-5 text-center">
          <p className="text-xs font-bold uppercase tracking-widest text-sky-400">
            Library Similarity
          </p>
          <p className="mt-2 text-5xl font-extrabold">
            {Math.round(owned * 100)}%
          </p>
          <p className="mt-1 text-sm font-semibold">{getVerdict(owned)}</p>
          <p className="mt-3 text-xs text-slate-400">
            Played match: {Math.round(played * 100)}% ({data.sharedCount}{" "}
            shared)
          </p>
        </div>

        <div className="rounded-2xl border border-slate-700 bg-[#162235] p-5 lg:col-span-2">
          <div className="grid grid-cols-[1fr_auto_1fr] items-center text-center">
            <ProfileSummary player={a} />
            <span className="text-xs font-bold text-slate-500">VS</span>
            <ProfileSummary player={b} />
          </div>

          <dl className="mt-4 divide-y divide-slate-700">
            {STATS.map(({ label, key, lowerWins }) => {
              const valA = a.stats[key];
              const valB = b.stats[key];
              const aWins = lowerWins ? valA < valB : valA > valB;
              const bWins = lowerWins ? valB < valA : valB > valA;
              return (
                <div
                  key={key}
                  className="grid grid-cols-[1fr_auto_1fr] items-center py-2 text-sm"
                >
                  <dd
                    className={`text-right font-bold ${aWins ? "text-emerald-400" : ""}`}
                  >
                    {valA.toLocaleString()}
                  </dd>
                  <dt className="text-center text-xs text-slate-400 px-4">
                    {label}
                  </dt>
                  <dd
                    className={`text-left font-bold ${bWins ? "text-emerald-400" : ""}`}
                  >
                    {valB.toLocaleString()}
                  </dd>
                </div>
              );
            })}
          </dl>
        </div>
      </div>

      <div>
        <h2 className="text-xl font-bold">Shared Games ({data.sharedCount})</h2>
        <ul className="mt-3 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {data.shared.map((g) => (
            <li
              key={g.appid}
              className="flex items-center gap-3 rounded-xl border border-slate-700 bg-[#162235] p-2"
            >
              <img
                src={g.header}
                className="h-12 w-24 rounded-lg object-cover shrink-0"
                alt=""
              />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{g.name}</p>
                <p className="truncate text-xs text-slate-400">
                  {Math.round(g.minutesA / 60)}h vs{" "}
                  {Math.round(g.minutesB / 60)}h
                </p>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function ProfileSummary({ player }: { player: Player }) {
  const { profile } = player;
  return (
    <a
      href={profile.profileUrl}
      target="_blank"
      rel="noreferrer"
      className="flex flex-col items-center gap-1"
    >
      <img
        src={profile.avatar}
        className="h-12 w-12 rounded-xl border border-slate-600"
        alt=""
      />
      <span className="text-sm font-bold truncate max-w-[120px]">
        {profile.name}
      </span>
    </a>
  );
}
