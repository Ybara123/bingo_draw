"use client";

import { useEffect, useRef, useState } from "react";
import { bingoLetter } from "@/lib/bingo";
import { parsePattern } from "@/lib/pattern";

const ROLL_DURATION = 5000;
const PATTERN_STORAGE_KEY = "bingo-draw-pattern";
const FREE_SPACE = 12;

type GameState = {
  draws: number[];
  remaining: number;
};

function playTone(context: AudioContext, frequency: number, duration = 0.1) {
  const oscillator = context.createOscillator();
  const volume = context.createGain();
  oscillator.type = "triangle";
  oscillator.frequency.value = frequency;
  volume.gain.setValueAtTime(0.12, context.currentTime);
  volume.gain.exponentialRampToValueAtTime(0.001, context.currentTime + duration);
  oscillator.connect(volume);
  volume.connect(context.destination);
  oscillator.start();
  oscillator.stop(context.currentTime + duration);
}

export default function Home() {
  const [game, setGame] = useState<GameState>({ draws: [], remaining: 75 });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [rolling, setRolling] = useState(false);
  const [preview, setPreview] = useState<number | null>(null);
  const [soundOn, setSoundOn] = useState(true);
  const [error, setError] = useState("");
  const [pattern, setPattern] = useState<boolean[]>(Array.from({ length: 25 }, () => false));
  const [patternReady, setPatternReady] = useState(false);
  const audioContext = useRef<AudioContext | null>(null);

  useEffect(() => {
    try {
      setPattern(parsePattern(localStorage.getItem(PATTERN_STORAGE_KEY)));
    } catch {
      setError("Could not load the saved pattern from this browser.");
    }
    setPatternReady(true);
    fetch("/api/draw")
      .then(async (response) => {
        if (!response.ok) throw new Error("Could not load the saved game.");
        setGame((await response.json()) as GameState);
      })
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Something went wrong."))
      .finally(() => setLoading(false));
  }, []);

  function togglePatternCell(index: number) {
    if (index === FREE_SPACE) return;
    const next = pattern.map((selected, cell) => cell === index ? !selected : selected);
    setPattern(next);
    try {
      localStorage.setItem(PATTERN_STORAGE_KEY, JSON.stringify(next));
      setError("");
    } catch {
      setError("Could not save your pattern in this browser.");
    }
  }

  function clearPattern() {
    const blank = Array.from({ length: 25 }, () => false);
    setPattern(blank);
    try {
      localStorage.removeItem(PATTERN_STORAGE_KEY);
      setError("");
    } catch {
      setError("Could not clear the saved pattern in this browser.");
    }
  }

  async function draw() {
    setBusy(true);
    setRolling(true);
    setPreview(Math.floor(Math.random() * 75) + 1);
    setError("");
    if (soundOn) {
      try {
        audioContext.current ??= new window.AudioContext();
        await audioContext.current.resume();
        if (audioContext.current.state !== "running") throw new Error("Audio is unavailable.");
        playTone(audioContext.current, 560);
      } catch {
        setSoundOn(false);
      }
    }
    const startedAt = Date.now();
    const rollTimer = window.setInterval(() => {
      setPreview(Math.floor(Math.random() * 75) + 1);
      if (soundOn && audioContext.current) {
        playTone(audioContext.current, 520 + Math.random() * 360);
      }
    }, 150);
    try {
      const response = await fetch("/api/draw", { method: "POST" });
      const result = (await response.json()) as { number?: number; error?: string };
      if (!response.ok || result.number === undefined) throw new Error(result.error ?? "Could not draw a number.");
      await new Promise((resolve) =>
        window.setTimeout(resolve, Math.max(0, ROLL_DURATION - (Date.now() - startedAt))),
      );
      const number = result.number;
      setGame((current) => ({
        draws: [...current.draws, number],
        remaining: current.remaining - 1,
      }));
      if (soundOn && audioContext.current) {
        playTone(audioContext.current, 660, 0.12);
        window.setTimeout(() => {
          if (audioContext.current) playTone(audioContext.current, 880, 0.16);
        }, 110);
      }
    } catch (cause) {
      await new Promise((resolve) =>
        window.setTimeout(resolve, Math.max(0, ROLL_DURATION - (Date.now() - startedAt))),
      );
      setError(cause instanceof Error ? cause.message : "Something went wrong.");
    } finally {
      window.clearInterval(rollTimer);
      setRolling(false);
      setPreview(null);
      setBusy(false);
    }
  }

  async function reset() {
    if (!window.confirm("Clear all called numbers and start a new game?")) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/draw", { method: "DELETE" });
      if (!response.ok) throw new Error("Could not reset the game.");
      setGame({ draws: [], remaining: 75 });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  const latest = game.draws.at(-1);
  const called = new Set(game.draws);

  return (
    <main className="shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="Bingo Draw home">
          <span className="brand-mark">B</span>
          <span>Bingo Draw</span>
        </a>
        <span className="game-type">75-BALL BINGO</span>
      </header>

      <section className="game">
        <div className="intro">
          <p className="eyebrow">LET’S PLAY</p>
          <h1>Ready for the next number?</h1>
          <p className="subtitle">Every number is drawn once. Your game saves automatically.</p>
        </div>

        <div className="play-card">
          <div className="current-draw" aria-live={rolling ? "off" : "polite"} aria-atomic="true">
            {rolling ? (
              <>
                <span className="draw-label">ROLLING...</span>
                <div className="ball ball-rolling">
                  <span className="ball-letter">{bingoLetter(preview ?? 1)}</span>
                  <span className="ball-number">{preview}</span>
                </div>
                <span className="draw-caption">Here comes your next number</span>
              </>
            ) : latest ? (
              <>
                <span className="draw-label">JUST CALLED</span>
                <div className="ball">
                  <span className="ball-letter">{bingoLetter(latest)}</span>
                  <span className="ball-number">{latest}</span>
                </div>
                <span className="draw-caption">{game.remaining} numbers left</span>
              </>
            ) : (
              <>
                <span className="draw-label">YOUR FIRST DRAW</span>
                <div className="ball ball-empty">
                  <span className="ball-letter">?</span>
                  <span className="ball-number">—</span>
                </div>
                <span className="draw-caption">The first number is waiting</span>
              </>
            )}
          </div>

          <div className="actions">
            <button
              className="draw-button"
              onClick={draw}
              disabled={busy || loading || game.remaining === 0}
            >
              {loading ? "Loading game..." : busy ? "One moment..." : game.remaining === 0 ? "Game complete" : "Draw a number"}
              {game.remaining > 0 && !loading && <span aria-hidden="true">→</span>}
            </button>
            <button className="reset-button" onClick={reset} disabled={busy || loading || game.draws.length === 0}>
              New game
            </button>
          </div>
          <button
            className="sound-button"
            onClick={() => setSoundOn((enabled) => !enabled)}
            disabled={busy}
            aria-pressed={soundOn}
          >
            {soundOn ? "♪ Sound on" : "Sound off"}
          </button>
          {error && <p className="error" role="alert">{error}</p>}
        </div>

        <section className="pattern-card" aria-labelledby="pattern-title">
          <div className="pattern-heading">
            <div>
              <p className="eyebrow">PLAYER GUIDE</p>
              <h2 id="pattern-title">Winning pattern</h2>
            </div>
            <button className="pattern-clear" onClick={clearPattern} disabled={!patternReady}>
              Clear
            </button>
          </div>
          <p className="pattern-help">Select the spaces players need to cover. The center is always free.</p>
          <div className="pattern-grid" role="group" aria-label="Edit winning pattern">
            {["B", "I", "N", "G", "O"].map((letter) => (
              <span className="pattern-column" key={letter}>{letter}</span>
            ))}
            {pattern.map((selected, index) => {
              const isFree = index === FREE_SPACE;
              return (
                <button
                  className={`pattern-cell${selected ? " selected" : ""}${isFree ? " free" : ""}`}
                  key={index}
                  type="button"
                  aria-label={isFree
                    ? "Center space, free"
                    : `${["B", "I", "N", "G", "O"][index % 5]} column, row ${Math.floor(index / 5) + 1}, ${selected ? "in" : "not in"} winning pattern`}
                  aria-pressed={isFree || selected}
                  disabled={isFree || !patternReady}
                  onClick={() => togglePatternCell(index)}
                >
                  {isFree ? "FREE" : selected ? "✓" : ""}
                </button>
              );
            })}
          </div>
          <p className="pattern-caption">Players win by matching the highlighted spaces on their card.</p>
        </section>

        <section className="board" aria-label="Bingo number board">
          <div className="section-heading">
            <div>
              <p className="eyebrow">THE BOARD</p>
              <h2>Called numbers</h2>
            </div>
            <span className="count">{game.draws.length} <span>/ 75</span></span>
          </div>
          <div className="number-grid">
            {Array.from({ length: 75 }, (_, index) => index + 1).map((number) => (
              <div
                className={`number-cell${called.has(number) ? " called" : ""}${number === latest ? " latest" : ""}`}
                key={number}
                aria-label={`${bingoLetter(number)} ${number}${called.has(number) ? ", called" : ""}`}
              >
                <span>{bingoLetter(number)}</span>{number}
                {called.has(number) && <span className="called-check" aria-hidden="true">✓</span>}
              </div>
            ))}
          </div>
          {game.draws.length > 0 && (
            <div className="history">
              <span className="history-label">DRAW ORDER</span>
              <p>{game.draws.map((number) => `${bingoLetter(number)}${number}`).join(" · ")}</p>
            </div>
          )}
        </section>
      </section>
      <footer>Good luck, have fun.</footer>
    </main>
  );
}
