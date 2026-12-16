"use client";

import { useState, useEffect, useCallback } from "react";
import { Timer, Clock, Target, LayoutGrid, AlertCircle, CheckCircle2, Moon, Sun } from "lucide-react";

export default function StudentFocusStudyTimerView() {
  const [role, setRole] = useState("");
  const [loading, setLoading] = useState(true);
  const [isRunning, setIsRunning] = useState(false);
  const [timeLeft, setTimeLeft] = useState(1500); // 25 minutes in seconds
  const [sessionType, setSessionType] = useState("focus");
  const [sessionsCompleted, setSessionsCompleted] = useState(0);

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

  useEffect(() => {
    if (!isRunning) return;
    if (timeLeft > 0) {
      const timer = setTimeout(() => {
        setTimeLeft((prev) => prev - 1);
      }, 1000);
      return () => clearTimeout(timer);
    }
    // Session finished: settle state in a timer callback (not synchronously
    // in the effect body) so React never re-renders mid-effect.
    const settle = setTimeout(() => {
      setIsRunning(false);
      setSessionsCompleted((s) => s + 1);
      setSessionType("focus");
      setTimeLeft(1500);
    }, 0);
    return () => clearTimeout(settle);
  }, [isRunning, timeLeft]);

  const toggleRun = useCallback(() => {
    setIsRunning((running) => !running);
  }, []);

  const resetSession = useCallback(() => {
    setIsRunning(false);
    setTimeLeft(1500);
    setSessionType("focus");
  }, []);

  const formatTime = useCallback(() => {
    const mins = Math.floor(timeLeft / 60);
    const secs = timeLeft % 60;
    return `${mins}:${secs < 10 ? "0" : ""}${secs}`;
  }, [timeLeft]);

  const sessionLabels: Record<string, string> = {
    focus: "Focus Session",
    break: "Short Break",
    longBreak: "Long Break",
  };

  if (loading) return <p className="p-gutter-xl text-center">Loading…</p>;

  return (
    <main className="flex-1 p-gutter-xl max-w-[1280px] w-full mx-auto flex flex-col gap-gutter-xl">
      <div className="flex items-center justify-between gap-4 px-4">
        <h1 className="font-title text-title-lg text-light-on-surface">
          Focus Timer
        </h1>
        <div className="flex items-center gap-3">
          <span className="text-label-sm text-light-on-surface-variant">
            {sessionLabels[sessionType]}
          </span>
          <span className="font-medium text-lg text-light-on-session">
            {sessionsCompleted}
          </span>
          <span className="text-body-xs text-light-on-session-variant">sessions</span>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-xl items-start">
        <section
          aria-label="Study timer"
          className="lg:col-span-6 bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-6 flex flex-col gap-4 items-center"
        >
          <div className="text-center">
            <span className="material-symbols-outlined text-5xl" aria-hidden="true">
              {isRunning ? "pause" : "timer"}
            </span>
            <div className="text-5xl font-bold text-light-on-surface tabular-nums mt-4">
              {formatTime()}
            </div>
          </div>
          <div className="flex gap-4 mt-6">
            <button
              onClick={toggleRun}
              className="flex-1 px-6 py-3 rounded bg-light-primary text-light-on-primary text-label-lg hover:bg-light-primary-container transition-colors"
            >
              {isRunning ? "Pause" : "Start"}
            </button>
            <button
              onClick={resetSession}
              className="flex-1 px-6 py-3 rounded border border-light-outline-variant text-light-on-surface text-label-lg hover:bg-light-surface-container-high transition-colors"
            >
              Reset
            </button>
          </div>
        </section>

        <section
          aria-label="Session stats"
          className="lg:col-span-6 bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-6 flex flex-col gap-4"
        >
          <h2 className="font-title text-title-lg text-light-on-surface">Session History</h2>
          <div className="space-y-3">
            <div className="p-3 rounded border border-light-outline-variant bg-light-surface-container-low">
              <span className="font-medium text-light-on-surface">Focus Sessions</span>
              <span className="font-large text-light-on-session">{sessionsCompleted}</span>
            </div>
            <div className="p-3 rounded border border-light-outline-variant bg-light-surface-container-low">
              <span className="font-medium text-light-on-surface">Avg. Session</span>
              <span className="font-large text-light-on-session">25 min</span>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <span className="text-label-sm text-light-on-surface">Focus Mode</span>
              <div className="mt-2">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="radio"
                    name="mode"
                    checked
                    className="rounded w-4 h-4 border border-light-outline-variant"
                  />{" "}
                  Auto
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="radio"
                    name="mode"
                    checked={false}
                    className="rounded w-4 h-4 border border-light-outline-variant"
                  />{" "}
                  Manual
                </label>
              </div>
            </div>
            <div>
              <span className="text-label-sm text-light-on-surface">Theme</span>
              <div className="mt-2">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="radio"
                    name="theme"
                    checked
                    className="rounded w-4 h-4 border border-light-outline-variant"
                  />{" "}
                  Light
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="radio"
                    name="theme"
                    checked={false}
                    className="rounded w-4 h-4 border border-light-outline-variant"
                  />{" "}
                  Dark
                </label>
              </div>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}