"use client";

import { useState, useEffect, useCallback } from "react";
import { Trophy, Sparkles, Medal, LayoutGrid, Users, Award, Shield, CheckCircle2 } from "lucide-react";

export default function StudentChallengesLeaderboardView() {
  const [role, setRole] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    fetch("/api/v1/auth/me", { credentials: "include" })
      .then((r) => r.json())
      .then((d) => {
        if (alive) setRole(d.role ?? "");
      })
      .catch(() => {})
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  // Mock challenges data
  const challenges = [
    {
      id: "1",
      title: "Weekly Study Streak",
      description: "Study 30 min daily for 7 days",
      reward: "500 XP + Badge",
      progress: 7 / 7,
      target: "7/7 days",
      completed: true,
      category: "Study",
    },
    {
      id: "2",
      title: "Quiz Champion",
      description: "Score 90%+ on 5 quizzes",
      reward: "1,000 XP + Trophy",
      progress: 3 / 5,
      target: "5/5 quizzes",
      completed: false,
      category: "Quiz",
    },
    {
      id: "3",
      title: "Group Study Session",
      description: "Join 3 study rooms this week",
      reward: "300 XP + Certificate",
      progress: 2 / 3,
      target: "3/3 sessions",
      completed: false,
      category: "Collaborative",
    },
    {
      id: "4",
      title: "Perfect Attendance",
      description: "No absences this month",
      reward: "2,000 XP + Medal",
      progress: 25 / 25,
      target: "25/25 days",
      completed: true,
      category: "Attendance",
    },
    {
      id: "5",
      title: "Code Challenge",
      description: "Solve 3 coding problems",
      reward: "1,500 XP + Rank",
      progress: 1 / 3,
      target: "3/3 problems",
      completed: false,
      category: "Coding",
    },
  ];

  const completedCount = useCallback(() => {
    return challenges.filter((c) => c.completed).length;
  }, [challenges]);

  if (loading) return <p className="p-gutter-xl text-center">Loading…</p>;

  return (
    <main className="flex-1 p-gutter-xl max-w-[1280px] w-full mx-auto flex flex-col gap-gutter-xl">
      <div className="flex items-center justify-between gap-4 px-4">
        <h1 className="font-title text-title-lg text-light-on-surface">
          Challenges &amp; Leaderboard
        </h1>
        <div className="flex items-center gap-3">
          <span className="text-label-sm text-light-on-surface-variant">Streak</span>
          <span className="font-medium text-lg text-light-on-surface">{completedCount()}</span>
          <span className="text-body-xs text-light-on-surface-variant">challenges completed</span>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-xl items-start">
        <section
          aria-label="Active challenges"
          className="lg:col-span-8 bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-6 flex flex-col gap-4"
        >
          <h2 className="font-title text-title-lg text-light-on-surface">Active Challenges</h2>
          <div className="space-y-3">
            {challenges.map((challenge) => (
              <div
                key={challenge.id}
                className="p-4 rounded border border-light-outline-variant flex items-start justify-between gap-3 hover:bg-light-surface-container-high transition-colors"
              >
                <div className="flex items-start gap-3">
                  <span className="material-symbols-outlined text-lg" aria-hidden="true">
                    {challenge.category === "Study" ? "science" : challenge.category === "Quiz" ? "trivia" : challenge.category === "Collaborative" ? "group_work" : "code"}
                  </span>
                  <div>
                    <h3 className="font-title text-title-sm text-light-on-surface">{challenge.title}</h3>
                    <p className="text-body-sm text-light-on-surface-variant">{challenge.description}</p>
                  </div>
                </div>
                <div className="text-right">
                  <span className="font-mono text-md text-light-on-surface tabular-nums">
                    {challenge.progress}
                  </span> / {challenge.target}
                  <br />
                  <span className="text-xs text-light-on-surface-variant">
                    {challenge.reward}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section
          aria-label="Leaderboard"
          className="lg:col-span-4 bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-6 flex flex-col gap-4"
        >
          <h2 className="font-title text-title-lg text-light-on-surface">Leaderboard</h2>
          <div className="space-y-3">
            <div className="p-3 rounded border border-light-outline-variant bg-light-surface-container-low">
              <span className="font-medium text-light-on-surface">1. Aarav Sharma</span>
              <span className="text-body-sm text-light-on-surface-variant">3,250 XP</span>
            </div>
            <div className="p-3 rounded border border-light-outline-variant bg-light-surface-container-low">
              <span className="font-medium text-light-on-surface">2. Shaurya Sharma</span>
              <span className="text-body-sm text-light-on-surface-variant">2,800 XP</span>
            </div>
            <div className="p-3 rounded border border-light-outline-variant bg-light-surface-container-low">
              <span className="font-medium text-light-on-surface">3. Ansh Sharma</span>
              <span className="text-body-sm text-light-on-surface-variant">2,100 XP</span>
            </div>
            <div className="p-3 rounded border border-light-outline-variant bg-light-surface-container-low">
              <span className="font-medium text-light-on-surface">4. Student</span>
              <span className="text-body-sm text-light-on-surface-variant">1,500 XP</span>
            </div>
            <div className="p-3 rounded border border-light-outline-variant bg-light-surface-container-low">
              <span className="font-medium text-light-on-surface">5. Student</span>
              <span className="text-body-sm text-light-on-surface-variant">1,200 XP</span>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}