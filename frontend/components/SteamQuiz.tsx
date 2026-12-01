"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  FaArrowLeft,
  FaArrowRight,
  FaCheck,
  FaCrown,
  FaFire,
  FaGamepad,
  FaGhost,
  FaStar,
  FaSteam,
  FaTimes,
  FaTrophy,
} from "react-icons/fa";
import {
  generateQuestions,
  type Question,
  type SteamStats,
} from "@/lib/quizQuestions";

// Assigns a gamer title and icon based on quiz accuracy percentage
const getRank = (acc: number) => {
  if (acc >= 90)
    return {
      name: "Steam Legend",
      icon: FaCrown,
      desc: "You know your gaming history better than anyone.",
    };
  if (acc >= 70)
    return {
      name: "Library Master",
      icon: FaTrophy,
      desc: "Your Steam library holds very few secrets.",
    };
  if (acc >= 40)
    return {
      name: "Casual Explorer",
      icon: FaGamepad,
      desc: "You've discovered a few surprises about your habits.",
    };
  return {
    name: "Who Owns This Account?",
    icon: FaGhost,
    desc: "Your Steam history has serious plot twists.",
  };
};

export default function SteamQuiz({ steamid }: { steamid: string }) {
  const [questions, setQuestions] = useState<Question[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [current, setCurrent] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [points, setPoints] = useState<number[]>([]);

  // Fetch player profile and achievement stats on load, then build quiz questions
  useEffect(() => {
    async function load() {
      try {
        const [profileRes, achRes] = await Promise.all([
          fetch(`/api/profile/${steamid}`),
          fetch(`/api/achievements/${steamid}`).catch(() => null),
        ]);
        if (!profileRes.ok) throw new Error();
        const profile: SteamStats = await profileRes.json();
        const achievements = achRes?.ok
          ? await achRes.json().catch(() => null)
          : null;

        setQuestions(generateQuestions({ ...profile, achievements }));
      } catch {
        setError("Unable to load your Steam gaming history.");
      } finally {
        setLoading(false);
      }
    }
    load();
  }, [steamid]);

  // Calculated game metrics from user point answers
  const score = points.filter((p) => p > 0).length;
  const xp = points.reduce((a, b) => a + b, 0);
  const streak = points.reduce((acc, p) => (p > 0 ? acc + 1 : 0), 0);

  // Handles user answer selection, awarding XP and updating streaks
  const handleAnswer = (id: string) => {
    if (selected !== null) return;
    const correct = id === questions[current].correctAnswer;
    setSelected(id);
    setPoints((prev) => [
      ...prev,
      correct ? 100 + Math.min(streak * 25, 100) : 0,
    ]);
  };

  if (loading || error || questions.length === 0) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-4 bg-[#0b1220] px-6 text-center text-slate-100">
        <FaSteam className="text-5xl text-sky-400" />
        <h1 className="text-2xl font-bold">
          {loading ? "Loading your quiz" : error || "Not enough data"}
        </h1>
        <p className="text-sm text-slate-400">
          {loading
            ? "Analyzing gaming history..."
            : "Requires at least 4 played games."}
        </p>
        {!loading && (
          <Link
            href={`/dashboard/${steamid}`}
            className="inline-flex items-center gap-2 text-sm font-semibold text-sky-400"
          >
            View Wrapped Instead <FaArrowRight />
          </Link>
        )}
      </main>
    );
  }

  // Quiz Result screen
  if (current >= questions.length) {
    const accuracy = Math.round((score / questions.length) * 100);
    const rank = getRank(accuracy);
    const RankIcon = rank.icon;

    return (
      <main className="flex min-h-screen items-center justify-center bg-[#0b1220] px-4 py-10 text-slate-100">
        <section className="w-full max-w-lg rounded-3xl border border-slate-700 bg-[#162235] p-6 text-center shadow-2xl sm:p-9">
          <p className="mb-5 text-xs font-bold uppercase tracking-widest text-sky-400">
            Your Gamer Identity
          </p>
          <div className="mx-auto mb-5 flex h-24 w-24 items-center justify-center rounded-3xl border border-sky-500/30 bg-sky-500/10">
            <RankIcon className="text-5xl text-sky-400" />
          </div>
          <h1 className="text-3xl font-extrabold">{rank.name}</h1>
          <p className="mx-auto mt-3 max-w-sm text-sm text-slate-400">
            {rank.desc}
          </p>
          <div className="mt-7 grid grid-cols-3 gap-3">
            {[
              ["Correct", `${score}/${questions.length}`],
              ["Total XP", xp],
              ["Accuracy", `${accuracy}%`],
            ].map(([l, v]) => (
              <div
                key={l}
                className="rounded-xl border border-slate-700 bg-[#0f1a2b] py-4"
              >
                <p className="text-xl font-bold">{v}</p>
                <p className="mt-1 text-xs text-slate-400">{l}</p>
              </div>
            ))}
          </div>
          <Link
            href={`/dashboard/${steamid}`}
            className="mt-6 flex items-center justify-center gap-2 rounded-xl bg-sky-500 py-3.5 font-bold text-white transition hover:bg-sky-400"
          >
            Reveal My Steam Wrapped <FaArrowRight />
          </Link>
        </section>
      </main>
    );
  }

  const q = questions[current];
  const answered = selected !== null;
  const isCorrect = selected === q.correctAnswer;

  return (
    <main className="min-h-screen bg-[#0b1220] px-4 py-7 text-slate-100 sm:px-6 sm:py-10">
      <div className="mx-auto max-w-4xl">
        <header className="flex items-center justify-between">
          <Link
            href={`/dashboard/${steamid}`}
            className="inline-flex items-center gap-2 text-sm text-slate-300"
          >
            <FaArrowLeft /> <FaSteam className="text-xl text-sky-400" /> Steam
            Wrapped
          </Link>
          <span className="rounded-full bg-[#1d2c45] px-3 py-1.5 text-xs font-bold text-sky-300">
            CHALLENGE {current + 1} / {questions.length}
          </span>
        </header>

        <div className="mt-4 flex justify-center gap-6 text-sm font-semibold">
          <span className="flex items-center gap-2">
            <FaStar className="text-amber-400" /> {xp} XP
          </span>
          <span className="flex items-center gap-2">
            <FaFire className="text-orange-400" /> {streak} Streak
          </span>
        </div>

        <section className="mx-auto max-w-2xl py-8 text-center">
          <p className="text-xs font-bold uppercase tracking-widest text-sky-400">
            {q.category}
          </p>
          <h2 className="mt-2 text-xl font-bold text-white">{q.title}</h2>
          <p className="mt-3 text-lg font-medium text-slate-200">
            {q.question}
          </p>
        </section>

        <div className="mx-auto grid max-w-3xl grid-cols-2 gap-4">
          {q.options.map((opt, i) => {
            const correct = opt.id === q.correctAnswer;
            const picked = opt.id === selected;
            const style = !answered
              ? "border-slate-700 bg-[#162235] hover:border-sky-400"
              : correct
                ? "border-emerald-400 bg-emerald-950/40"
                : picked
                  ? "border-rose-400 bg-rose-950/40"
                  : "border-slate-800 bg-[#111a2b] opacity-60";

            return (
              <button
                key={opt.id}
                type="button"
                disabled={answered}
                onClick={() => handleAnswer(opt.id)}
                className={`overflow-hidden rounded-xl border-2 text-left transition ${style}`}
              >
                {opt.image && (
                  <img
                    src={opt.image}
                    alt=""
                    className="aspect-[460/215] w-full object-cover"
                  />
                )}
                <div className="flex items-center gap-3 p-4">
                  <span className="flex h-7 w-7 items-center justify-center rounded-md bg-slate-700 text-xs font-bold">
                    {String.fromCharCode(65 + i)}
                  </span>
                  <span className="text-sm font-semibold">{opt.label}</span>
                </div>
              </button>
            );
          })}
        </div>

        {answered && (
          <section className="mx-auto mt-6 flex max-w-3xl items-center justify-between rounded-xl border border-slate-700 bg-[#162235] p-5">
            <div>
              <h3 className="font-bold text-white">
                {isCorrect ? "You nailed it!" : "Wrong!"}
              </h3>
              <p className="mt-1 text-sm text-slate-300">{q.reveal}</p>
            </div>
            <button
              type="button"
              onClick={() => {
                setSelected(null);
                setCurrent((c) => c + 1);
              }}
              className="rounded-lg bg-sky-500 px-5 py-3 text-sm font-bold text-white"
            >
              {current === questions.length - 1 ? "See Results" : "Next"}{" "}
              <FaArrowRight className="inline ml-1" />
            </button>
          </section>
        )}
      </div>
    </main>
  );
}
