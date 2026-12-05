"use client";

import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from "react";
import QRCode from "qrcode";
import { bingoLetter } from "@/lib/bingo";
import { parsePattern } from "@/lib/pattern";

const ROLL_DURATION = 5000;
const PATTERN_STORAGE_KEY = "bingo-draw-pattern";
const PLAYER_RECOVERY_KEY = "lazy-bingo-player-recovery";
const FREE_SPACE = 12;
const CELEBRATION_COLORS = ["#f43f5e", "#facc15", "#34d399", "#60a5fa", "#c084fc"];

type GameState = {
  draws: number[];
  remaining: number;
};

type BingoClaim = {
  claimId: number;
  rank: number;
  playerName: string;
  ticketNumber: number;
};

type AdminPanel = "claims" | "pattern" | "board";

type RoomTheme = {
  backgroundColor: string;
  accentColor: string;
};

const DEFAULT_THEME: RoomTheme = { backgroundColor: "#f7f8fb", accentColor: "#3368e8" };
type GameThemeStyle = CSSProperties & { "--blue": string };

type AdminPlayer = {
  id: number;
  playerName: string | null;
  ticketCount: number;
  playerToken?: string;
  tickets: {
    id: number;
    numbers: (number | null)[];
    won: boolean;
    winningNumber: number | null;
    bingoRank: number | null;
  }[];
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

export function BingoHome({
  roomSlug,
  privateRoom = false,
  roomName,
  observerMode = false,
}: { roomSlug?: string; privateRoom?: boolean; roomName?: string; observerMode?: boolean } = {}) {
  const roomQuery = roomSlug ? `?room=${encodeURIComponent(roomSlug)}` : "";
  const patternStorageKey = roomSlug ? `lazy-bingo-pattern-${roomSlug}` : PATTERN_STORAGE_KEY;
  const playerRecoveryKey = `lazy-bingo-player-${roomSlug ?? "demo"}`;
  const [theme, setTheme] = useState<RoomTheme>(DEFAULT_THEME);
  const [themeDraft, setThemeDraft] = useState<RoomTheme>(DEFAULT_THEME);
  const [themeModalOpen, setThemeModalOpen] = useState(false);
  const [themeSaving, setThemeSaving] = useState(false);
  const [crewUsername, setCrewUsername] = useState("");
  const [crewPassword, setCrewPassword] = useState("");
  const [crewSaving, setCrewSaving] = useState(false);
  const [crewAccessUrl, setCrewAccessUrl] = useState("");
  const [crewError, setCrewError] = useState("");
  const [game, setGame] = useState<GameState>({ draws: [], remaining: 75 });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [rolling, setRolling] = useState(false);
  const [preview, setPreview] = useState<number | null>(null);
  const [soundOn, setSoundOn] = useState(true);
  const [error, setError] = useState("");
  const [pattern, setPattern] = useState<boolean[]>(Array.from({ length: 25 }, () => false));
  const [patternReady, setPatternReady] = useState(false);
  const [playerModalOpen, setPlayerModalOpen] = useState(false);
  const [ticketLimit, setTicketLimit] = useState("1");
  const [playerLink, setPlayerLink] = useState("");
  const [qrDataUrl, setQrDataUrl] = useState("");
  const [creatingPlayer, setCreatingPlayer] = useState(false);
  const [playersOpen, setPlayersOpen] = useState(false);
  const [players, setPlayers] = useState<AdminPlayer[]>([]);
  const [playersLoading, setPlayersLoading] = useState(false);
  const [playersError, setPlayersError] = useState("");
  const [claims, setClaims] = useState<BingoClaim[]>([]);
  const [claimsError, setClaimsError] = useState("");
  const [celebrationClaim, setCelebrationClaim] = useState<BingoClaim | null>(null);
  const [adminPanel, setAdminPanel] = useState<AdminPanel | null>(null);
  const [clearModalOpen, setClearModalOpen] = useState(false);
  const [clearPassword, setClearPassword] = useState("");
  const [clearError, setClearError] = useState("");
  const [selectedPlayer, setSelectedPlayer] = useState<number | null>(null);
  const [recoveryToken, setRecoveryToken] = useState<string | null>(null);
  const [recoveryQr, setRecoveryQr] = useState("");
  const [savedPlayerToken, setSavedPlayerToken] = useState<string | null>(null);
  const audioContext = useRef<AudioContext | null>(null);
  const seenClaimIds = useRef<Set<number> | null>(null);
  const celebrationTimer = useRef<number | null>(null);
  const celebrationQueue = useRef<BingoClaim[]>([]);
  const activeCelebrationClaim = useRef<number | null>(null);
  const gameThemeStyle: GameThemeStyle = {
    backgroundColor: theme.backgroundColor,
    "--blue": theme.accentColor,
  };

  useEffect(() => {
    try {
      let saved = roomSlug
        ? localStorage.getItem(playerRecoveryKey) ?? localStorage.getItem(PLAYER_RECOVERY_KEY)
        : localStorage.getItem(PLAYER_RECOVERY_KEY) ?? localStorage.getItem(playerRecoveryKey);
      if (!roomSlug && !saved) {
        for (let index = 0; index < localStorage.length; index += 1) {
          const key = localStorage.key(index);
          if (key?.startsWith("lazy-bingo-player-") && key !== PLAYER_RECOVERY_KEY) {
            saved = localStorage.getItem(key);
          }
        }
      }
      if (saved) {
        const recovery = JSON.parse(saved) as { roomSlug?: string | null; playerToken?: string };
        if ((!roomSlug || recovery.roomSlug === roomSlug) && recovery.playerToken) {
          setSavedPlayerToken(recovery.playerToken);
        }
      }
    } catch {
      localStorage.removeItem(playerRecoveryKey);
      localStorage.removeItem(PLAYER_RECOVERY_KEY);
    }

    Promise.all([
      fetch(`/api/draw${roomQuery}`).then(async (response) => {
        if (!response.ok) throw new Error("Could not load the saved game.");
        return (await response.json()) as GameState;
      }),
      fetch(`/api/pattern${roomQuery}`).then(async (response) => {
        if (!response.ok) throw new Error("Could not load the winning pattern.");
        return (await response.json()) as { pattern: boolean[] };
      }),
    ])
      .then(([gameState, patternState]) => {
        setGame(gameState);
        setPattern(parsePattern(JSON.stringify(patternState.pattern)));
        localStorage.setItem(patternStorageKey, JSON.stringify(patternState.pattern));
      })
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Something went wrong."))
      .finally(() => {
        setPatternReady(true);
        setLoading(false);
      });
  }, [roomQuery, patternStorageKey, playerRecoveryKey, roomSlug]);

  useEffect(() => {
    if (!privateRoom || !roomSlug) return;
    fetch(`/api/rooms/${encodeURIComponent(roomSlug)}/settings`)
      .then(async (response) => {
        const result = await response.json() as RoomTheme & { crewUsername?: string; error?: string };
        if (!response.ok) throw new Error(result.error ?? "Could not load room settings.");
        setTheme(result);
        setCrewUsername(result.crewUsername ?? "");
      })
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Could not load room settings."));
  }, [privateRoom, roomSlug]);

  useEffect(() => {
    let active = true;
    seenClaimIds.current = null;
    celebrationQueue.current = [];
    activeCelebrationClaim.current = null;
    setCelebrationClaim(null);
    const showNextClaim = () => {
      const next = celebrationQueue.current.shift();
      if (!next) {
        activeCelebrationClaim.current = null;
        setCelebrationClaim(null);
        return;
      }

      activeCelebrationClaim.current = next.claimId;
      setCelebrationClaim(next);
      celebrationTimer.current = window.setTimeout(() => {
        celebrationTimer.current = null;
        showNextClaim();
      }, 5000);
    };
    const refreshClaims = async () => {
      try {
        const response = await fetch(`/api/claims${roomQuery}`);
        const result = await response.json() as { claims?: BingoClaim[]; error?: string };
        if (!response.ok || !result.claims) throw new Error(result.error ?? "Could not load BINGO claims.");
        if (active) {
          const previousIds = seenClaimIds.current;
          if (previousIds && privateRoom && !observerMode) {
            const stillHasPriorClaims = result.claims.some((claim) => previousIds.has(claim.claimId));
            if (previousIds.size > 0 && !stillHasPriorClaims) {
              celebrationQueue.current = [];
              activeCelebrationClaim.current = null;
              if (celebrationTimer.current !== null) window.clearTimeout(celebrationTimer.current);
              celebrationTimer.current = null;
              setCelebrationClaim(null);
            }
            const newClaims = result.claims.filter((claim) => !previousIds.has(claim.claimId));
            if (newClaims.length > 0) {
              celebrationQueue.current.push(...newClaims);
              if (activeCelebrationClaim.current === null) showNextClaim();
            }
          }
          seenClaimIds.current = new Set(result.claims.map((claim) => claim.claimId));
          setClaims(result.claims);
          setClaimsError("");
        }
      } catch (cause) {
        if (active) setClaimsError(cause instanceof Error ? cause.message : "Could not load BINGO claims.");
      }
    };
    void refreshClaims();
    const interval = window.setInterval(() => void refreshClaims(), 2500);
    return () => {
      active = false;
      window.clearInterval(interval);
      if (celebrationTimer.current !== null) window.clearTimeout(celebrationTimer.current);
      celebrationTimer.current = null;
      celebrationQueue.current = [];
      activeCelebrationClaim.current = null;
    };
  }, [roomQuery, privateRoom, observerMode]);

  useEffect(() => {
    if (!observerMode) return;
    let active = true;
    const refresh = async () => {
      try {
        const requests = [
          fetch(`/api/draw${roomQuery}`),
          fetch(`/api/pattern${roomQuery}`),
        ];
        if (playersOpen) requests.push(fetch(`/api/player-sessions${roomQuery}`));
        const responses = await Promise.all(requests);
        const [gameResponse, patternResponse, playersResponse] = responses;
        const [gameState, patternState] = await Promise.all([
          gameResponse.json() as Promise<GameState & { error?: string }>,
          patternResponse.json() as Promise<{ pattern?: boolean[]; error?: string }>,
        ]);
        if (!gameResponse.ok || !patternResponse.ok || !patternState.pattern) {
          throw new Error(gameState.error ?? patternState.error ?? "Could not refresh room data.");
        }
        if (!active) return;
        setGame(gameState);
        setPattern(parsePattern(JSON.stringify(patternState.pattern)));
        if (playersResponse) {
          const result = await playersResponse.json() as { players?: AdminPlayer[]; error?: string };
          if (!playersResponse.ok || !result.players) {
            throw new Error(result.error ?? "Could not refresh players.");
          }
          if (active) setPlayers(result.players);
        }
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : "Could not refresh room data.");
      }
    };
    const interval = window.setInterval(() => void refresh(), 2500);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [observerMode, playersOpen, roomQuery]);

  async function savePattern(next: boolean[]) {
    try {
      const response = await fetch(`/api/pattern${roomQuery}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pattern: next }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not save the winning pattern.");
      setPattern(next);
      localStorage.setItem(patternStorageKey, JSON.stringify(next));
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save the winning pattern.");
    }
  }

  function togglePatternCell(index: number) {
    if (observerMode || index === FREE_SPACE || game.draws.length > 0) return;
    const next = pattern.map((selected, cell) => cell === index ? !selected : selected);
    void savePattern(next);
  }

  function clearPattern() {
    if (observerMode || game.draws.length > 0) return;
    const blank = Array.from({ length: 25 }, () => false);
    void savePattern(blank);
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
    const rollTimer = window.setInterval(() => {
      setPreview(Math.floor(Math.random() * 75) + 1);
      if (soundOn && audioContext.current) {
        playTone(audioContext.current, 520 + Math.random() * 360);
      }
    }, 150);
    try {
      await new Promise((resolve) => window.setTimeout(resolve, ROLL_DURATION));
      const response = await fetch(`/api/draw${roomQuery}`, { method: "POST" });
      const result = (await response.json()) as { number?: number; error?: string };
      if (!response.ok || result.number === undefined) throw new Error(result.error ?? "Could not draw a number.");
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
      setError(cause instanceof Error ? cause.message : "Something went wrong.");
    } finally {
      window.clearInterval(rollTimer);
      setRolling(false);
      setPreview(null);
      setBusy(false);
    }
  }

  function reset() {
    if (privateRoom) {
      setClearPassword("");
      setClearError("");
      setClearModalOpen(true);
      return;
    }
    if (!window.confirm("Clear all called numbers and start a new game?")) return;
    void clearGame();
  }

  async function clearGame(password?: string) {
    setBusy(true);
    setClearError("");
    setError("");
    try {
      const response = await fetch(`/api/draw${roomQuery}`, {
        method: "DELETE",
        ...(privateRoom
          ? {
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ password }),
          }
          : {}),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not reset the game.");
      setGame({ draws: [], remaining: 75 });
      setClearModalOpen(false);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Something went wrong.";
      if (privateRoom) setClearError(message);
      else setError(message);
    } finally {
      setBusy(false);
    }
  }

  async function confirmClearGame(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await clearGame(clearPassword);
  }

  function openPlayerModal() {
    setPlayerLink("");
    setQrDataUrl("");
    setTicketLimit("1");
    setPlayerModalOpen(true);
  }

  async function createPlayer() {
    const limit = Number(ticketLimit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 20) {
      setError("Ticket limit must be between 1 and 20.");
      return;
    }

    setCreatingPlayer(true);
    setError("");
    try {
      const response = await fetch(`/api/player-sessions${roomQuery}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ticketLimit: limit }),
      });
      const result = await response.json() as { token?: string; error?: string };
      if (!response.ok || !result.token) throw new Error(result.error ?? "Could not create a player.");

      const link = `${window.location.origin}/player/${result.token}`;
      setPlayerLink(link);
      setQrDataUrl(await QRCode.toDataURL(link, { width: 240, margin: 2 }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not create a player.");
    } finally {
      setCreatingPlayer(false);
    }
  }

  async function openPlayers() {
    setPlayersOpen(true);
    setPlayersLoading(true);
    setPlayersError("");
    setSelectedPlayer(null);
    try {
      const response = await fetch(`/api/player-sessions${roomQuery}`);
      const result = await response.json() as { players?: AdminPlayer[]; error?: string };
      if (!response.ok || !result.players) throw new Error(result.error ?? "Could not load players.");
      setPlayers(result.players);
    } catch (cause) {
      setPlayersError(cause instanceof Error ? cause.message : "Could not load players.");
    } finally {
      setPlayersLoading(false);
    }

  }

  async function showPlayerQr(playerToken: string) {
    setRecoveryToken(playerToken);
    setRecoveryQr("");
    try {
      const link = `${window.location.origin}/player/${playerToken}`;
      setRecoveryQr(await QRCode.toDataURL(link, { width: 240, margin: 2 }));
    } catch (cause) {
      setPlayersError(cause instanceof Error ? cause.message : "Could not generate the player QR code.");
    }
  }

  function openThemeSettings() {
    setThemeDraft(theme);
    setThemeModalOpen(true);
  }

  async function saveTheme() {
    if (!roomSlug) return;
    setThemeSaving(true);
    setError("");
    try {
      const response = await fetch(`/api/rooms/${encodeURIComponent(roomSlug)}/settings`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(themeDraft),
      });
      const result = await response.json() as RoomTheme & { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not save room settings.");
      setTheme(result);
      setThemeModalOpen(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save room settings.");
    } finally {
      setThemeSaving(false);
    }
  }

  async function saveCrewAccess() {
    if (!roomSlug) return;
    setCrewSaving(true);
    setCrewError("");
    setCrewAccessUrl("");
    try {
      const response = await fetch(`/api/rooms/${encodeURIComponent(roomSlug)}/crew`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: crewUsername, password: crewPassword }),
      });
      const result = await response.json() as { username?: string; error?: string };
      if (!response.ok || !result.username) throw new Error(result.error ?? "Could not save crew access.");
      setCrewUsername(result.username);
      setCrewPassword("");
      setCrewAccessUrl(`${window.location.origin}/observe/${encodeURIComponent(roomSlug)}`);
    } catch (cause) {
      setCrewError(cause instanceof Error ? cause.message : "Could not save crew access.");
    } finally {
      setCrewSaving(false);
    }
  }

  const latest = game.draws.at(-1);
  const called = new Set(game.draws);
  const patternLocked = game.draws.length > 0;
  const claimsPanel = (
    <section className="bingo-claims-panel" aria-live="polite" aria-labelledby="bingo-claims-title">
      <div className="section-heading">
        <div>
          <p className="eyebrow">PLAYER CALLS</p>
          <h2 id="bingo-claims-title">BINGO winners</h2>
        </div>
      </div>
      {claimsError ? (
        <p className="error" role="alert">{claimsError}</p>
      ) : claims.length === 0 ? (
        <p className="players-empty">No players have called BINGO yet.</p>
      ) : (
        <ol className="bingo-claims-list">
          {claims.map((claim) => (
            <li key={`${claim.rank}-${claim.ticketNumber}`}>
              <span className="bingo-claim-rank">#{claim.rank}</span>
              <strong>{claim.playerName}</strong>
              <span>Ticket {claim.ticketNumber}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
  const patternPanel = (
    <section className="pattern-card" aria-labelledby="pattern-title">
      <div className="pattern-heading">
        <div>
          <p className="eyebrow">PLAYER GUIDE</p>
          <h2 id="pattern-title">Winning pattern</h2>
        </div>
        {!observerMode && (
          <button className="pattern-clear" onClick={clearPattern} disabled={!patternReady || patternLocked}>
          Clear
          </button>
        )}
      </div>
      {patternLocked && !observerMode && <p className="pattern-lock-note">Clear the current game before changing this pattern.</p>}
      <p className="pattern-help">
        {observerMode ? "View the spaces players need to cover." : "Select the spaces players need to cover."} The center is always free.
      </p>
      <div className="pattern-grid" role="group" aria-label={observerMode ? "Winning pattern" : "Edit winning pattern"}>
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
              disabled={isFree || !patternReady || patternLocked || observerMode}
              onClick={() => togglePatternCell(index)}
            >
              {isFree ? "FREE" : selected ? "✓" : ""}
            </button>
          );
        })}
      </div>
      <p className="pattern-caption">Players win by matching the highlighted spaces on their card.</p>
    </section>
  );
  const boardPanel = (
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
  );

  return (
    <main className={`shell${privateRoom ? " room-admin-shell" : ""}`} style={gameThemeStyle}>
      <header className="topbar">
        <a className="brand" href="/" aria-label="Lazy Bingo home">
          <span className="brand-mark">B</span>
          <span>Lazy Bingo</span>
        </a>
        <div className="topbar-actions">
          {privateRoom ? (
            <span className="game-type">{roomName || "PRIVATE ROOM"} · 75-BALL BINGO</span>
          ) : (
            <>
              <span className="game-type">DEMO ROOM · 75-BALL BINGO</span>
              <a className="players-button" href="/rooms">Create / open room</a>
            </>
          )}
          {privateRoom && !observerMode && (
            <button className="players-button" onClick={openThemeSettings}>Settings</button>
          )}
          <button className="players-button" onClick={openPlayers}>Players</button>
          <button className="new-player-button" onClick={openPlayerModal}>New Player</button>
        </div>
      </header>

      {celebrationClaim && privateRoom && !observerMode && (
        <div className="winner-celebration" key={celebrationClaim.claimId} role="status" aria-live="polite" aria-atomic="true">
          {Array.from({ length: 32 }, (_, index) => (
            <i
              aria-hidden="true"
              className="winner-confetti"
              key={index}
              style={{
                left: `${(index * 37) % 100}%`,
                animationDelay: `${(index % 10) * 0.12}s`,
                backgroundColor: CELEBRATION_COLORS[index % CELEBRATION_COLORS.length],
              }}
            />
          ))}
          <i className="winner-firework winner-firework-left" aria-hidden="true" />
          <i className="winner-firework winner-firework-right" aria-hidden="true" />
          <section className="winner-celebration-card">
            <p className="winner-celebration-title">BINGO!</p>
            <strong className="winner-celebration-name">{celebrationClaim.playerName}</strong>
            <p className="winner-celebration-ticket">
              Ticket {celebrationClaim.ticketNumber} · Winner #{celebrationClaim.rank}
            </p>
          </section>
        </div>
      )}

      <section className="game">
        {observerMode && (
          <p className="observer-banner" role="status">Observer access · room controls are disabled</p>
        )}
        <div className="intro">
          <p className="eyebrow">LET’S PLAY</p>
          <h1>Ready for the next number?</h1>
          <p className="subtitle">Every number is drawn once. Your game saves automatically.</p>
        </div>
        {!privateRoom && savedPlayerToken && (
          <div className="rejoin-player">
            <p>Your tickets are saved for this game.</p>
            <a className="draw-button" href={`/player/${savedPlayerToken}`}>Rejoin my tickets</a>
          </div>
        )}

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
                <div className={`ball${privateRoom ? " ball-revealed" : ""}`}>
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
            {observerMode ? (
              <button className="draw-button observer-disabled-button" disabled>
                {loading ? "Loading room..." : "Observer mode · drawing disabled"}
              </button>
            ) : (
              <>
                <button
                  className="draw-button"
                  onClick={draw}
                  disabled={busy || loading || game.remaining === 0}
                >
                  {loading ? "Loading game..." : busy ? "One moment..." : game.remaining === 0 ? "Game complete" : "Draw a number"}
                  {game.remaining > 0 && !loading && <span aria-hidden="true">→</span>}
                </button>
                <button className="reset-button" onClick={reset} disabled={busy || loading || game.draws.length === 0}>
                  {privateRoom ? "Clear game" : "New game"}
                </button>
              </>
            )}
          </div>
          {!observerMode && (
            <button
              className="sound-button"
              onClick={() => setSoundOn((enabled) => !enabled)}
              disabled={busy}
              aria-pressed={soundOn}
            >
              {soundOn ? "♪ Sound on" : "Sound off"}
            </button>
          )}
          {error && <p className="error" role="alert">{error}</p>}
        </div>

        {privateRoom ? (
          <nav className="admin-panel-launchers" aria-label="Room information">
            <button type="button" onClick={() => setAdminPanel("pattern")}>Winning pattern</button>
            <button type="button" onClick={() => setAdminPanel("board")}>Number board</button>
            <button type="button" onClick={() => setAdminPanel("claims")}>
              BINGO winners{claims.length > 0 ? ` (${claims.length})` : ""}
            </button>
          </nav>
        ) : (
          <>
            {claimsPanel}
            {patternPanel}
            {boardPanel}
          </>
        )}
      </section>
      {!privateRoom && <footer>Good luck, have fun.</footer>}
      {privateRoom && adminPanel && (
        <div className="modal-backdrop admin-panel-backdrop" role="presentation" onMouseDown={() => setAdminPanel(null)}>
          <section
            className="admin-panel-modal"
            role="dialog"
            aria-modal="true"
            aria-label={adminPanel === "claims" ? "BINGO winners" : adminPanel === "pattern" ? "Winning pattern" : "Called number board"}
            onMouseDown={(event) => event.stopPropagation()}
          >
            <button className="modal-close" type="button" aria-label="Close panel" onClick={() => setAdminPanel(null)}>
              ×
            </button>
            {adminPanel === "claims" ? claimsPanel : adminPanel === "pattern" ? patternPanel : boardPanel}
          </section>
        </div>
      )}
      {clearModalOpen && (
        <div className="modal-backdrop" role="presentation" onMouseDown={() => setClearModalOpen(false)}>
          <section
            className="player-modal clear-game-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="clear-game-title"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <button
              className="modal-close"
              type="button"
              aria-label="Close"
              onClick={() => setClearModalOpen(false)}
            >
              ×
            </button>
            <p className="eyebrow">CLEAR ROOM GAME</p>
            <h2 id="clear-game-title">Start a new game?</h2>
            <p className="theme-help">This clears the called numbers and unlocks the winning pattern. Enter the room password to continue.</p>
            <form onSubmit={confirmClearGame}>
              <label className="clear-game-password" htmlFor="clear-game-password">Room password</label>
              <input
                id="clear-game-password"
                type="password"
                autoComplete="current-password"
                required
                value={clearPassword}
                onChange={(event) => setClearPassword(event.target.value)}
              />
              {clearError && <p className="error" role="alert">{clearError}</p>}
              <button className="create-player-button" type="submit" disabled={busy || !clearPassword}>
                {busy ? "Clearing..." : "Clear game"}
              </button>
            </form>
          </section>
        </div>
      )}
      {playerModalOpen && (
        <div className="modal-backdrop" role="presentation" onMouseDown={() => setPlayerModalOpen(false)}>
          <section
            className="player-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="player-modal-title"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <button
              className="modal-close"
              type="button"
              aria-label="Close"
              onClick={() => setPlayerModalOpen(false)}
            >
              ×
            </button>
            <p className="eyebrow">NEW PLAYER</p>
            <h2 id="player-modal-title">Create tickets</h2>

            {!playerLink ? (
              <>
                <label className="ticket-limit-label" htmlFor="ticket-limit">Number of tickets</label>
                <input
                  id="ticket-limit"
                  className="ticket-limit-input"
                  type="number"
                  min="1"
                  max="20"
                  value={ticketLimit}
                  onChange={(event) => setTicketLimit(event.target.value)}
                />
                <button className="create-player-button" onClick={createPlayer} disabled={creatingPlayer}>
                  {creatingPlayer ? "Creating..." : "Generate player QR"}
                </button>
              </>
            ) : (
              <div className="qr-result">
                {qrDataUrl && <img src={qrDataUrl} alt="QR code for the player ticket page" />}
                <p>Scan with a phone to create up to {ticketLimit} ticket{ticketLimit === "1" ? "" : "s"}.</p>
                <a href={playerLink} target="_blank" rel="noreferrer">Open player page</a>
                <button
                  className="create-another-button"
                  type="button"
                  onClick={() => {
                    setPlayerLink("");
                    setQrDataUrl("");
                  }}
                >
                  Create another player
                </button>
              </div>
            )}
          </section>
        </div>
      )}
      {themeModalOpen && (
        <div className="modal-backdrop" role="presentation" onMouseDown={() => setThemeModalOpen(false)}>
          <section
            className="player-modal theme-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="theme-modal-title"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <button
              className="modal-close"
              type="button"
              aria-label="Close"
              onClick={() => setThemeModalOpen(false)}
            >
              ×
            </button>
            <p className="eyebrow">ROOM SETTINGS</p>
            <h2 id="theme-modal-title">Game appearance</h2>
            <div className="theme-colors">
              <label>
                <span>Page background</span>
                <input
                  type="color"
                  value={themeDraft.backgroundColor}
                  onChange={(event) => setThemeDraft((current) => ({ ...current, backgroundColor: event.target.value }))}
                />
              </label>
              <label>
                <span>Game theme color</span>
                <input
                  type="color"
                  value={themeDraft.accentColor}
                  onChange={(event) => setThemeDraft((current) => ({ ...current, accentColor: event.target.value }))}
                />
              </label>
            </div>
            <p className="theme-help">Changes apply to this room and its players.</p>
            <button className="create-player-button" type="button" onClick={saveTheme} disabled={themeSaving}>
              {themeSaving ? "Saving..." : "Save appearance"}
            </button>
            <form
              className="crew-access-form"
              onSubmit={(event) => {
                event.preventDefault();
                void saveCrewAccess();
              }}
            >
              <h3>Crew observer access</h3>
              <label>
                Crew username
                <input
                  value={crewUsername}
                  onChange={(event) => setCrewUsername(event.target.value)}
                  maxLength={40}
                  autoComplete="off"
                  required
                />
              </label>
              <label>
                Crew password
                <input
                  type="password"
                  value={crewPassword}
                  onChange={(event) => setCrewPassword(event.target.value)}
                  minLength={6}
                  maxLength={100}
                  autoComplete="new-password"
                  required
                />
              </label>
              <p className="theme-help">Saving replaces the current crew login and signs out existing crew sessions.</p>
              {crewError && <p className="error" role="alert">{crewError}</p>}
              <button className="create-player-button" type="submit" disabled={crewSaving || !crewPassword}>
                {crewSaving ? "Saving..." : "Save crew access"}
              </button>
              {crewAccessUrl && (
                <p className="crew-access-link">
                  Share this observer link with the crew: <a href={crewAccessUrl}>{crewAccessUrl}</a>
                </p>
              )}
            </form>
          </section>
        </div>
      )}
      {playersOpen && (
        <div className="modal-backdrop" role="presentation" onMouseDown={() => setPlayersOpen(false)}>
          <section
            className="players-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="players-modal-title"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <button
              className="modal-close"
              type="button"
              aria-label="Close"
              onClick={() => setPlayersOpen(false)}
            >
              ×
            </button>
            <p className="eyebrow">{observerMode ? "OBSERVER" : "ADMIN"}</p>
            <h2 id="players-modal-title">Players</h2>
            <p className="players-legend">Blue numbers have been called; green outlines show the winning pattern.</p>
            {playersLoading ? (
              <p className="players-empty">Loading players...</p>
            ) : playersError ? (
              <p className="error" role="alert">{playersError}</p>
            ) : players.length === 0 ? (
              <p className="players-empty">No players yet.</p>
            ) : (
              <div className="admin-player-list">
                {players.map((player) => (
                  <section className="admin-player" key={player.id}>
                    <button
                      className="admin-player-toggle"
                      type="button"
                      aria-expanded={selectedPlayer === player.id}
                      onClick={() => setSelectedPlayer((current) => current === player.id ? null : player.id)}
                    >
                      <span>{player.playerName || "Name not set"}</span>
                      <span>{player.ticketCount} {player.ticketCount === 1 ? "ticket" : "tickets"}</span>
                    </button>
                    {selectedPlayer === player.id && (
                      <>
                        {player.playerToken && (
                          <div className="admin-player-recovery">
                            <button
                              className="players-button"
                              type="button"
                              onClick={() => player.playerToken && void showPlayerQr(player.playerToken)}
                            >
                              Show player QR
                            </button>
                            {recoveryToken === player.playerToken && recoveryQr && (
                              <div className="qr-result">
                                <img src={recoveryQr} alt={`Player access QR for ${player.playerName || "player"}`} />
                                <a href={`${window.location.origin}/player/${player.playerToken}`} target="_blank" rel="noreferrer">
                                  Open player page
                                </a>
                              </div>
                            )}
                          </div>
                        )}
                        {player.tickets.length > 0 ? (
                          <div className="admin-ticket-list">
                          {player.tickets.map((ticket, index) => (
                            <section className="ticket-card" key={ticket.id}>
                              <div className="ticket-card-heading">
                                <h2>Ticket {index + 1}</h2>
                                {ticket.won && (
                                  <span className="ticket-winner">
                                    WINNER · {ticket.winningNumber === null
                                      ? "—"
                                      : `${bingoLetter(ticket.winningNumber)}${ticket.winningNumber}`}
                                  </span>
                                )}
                              </div>
                              <div className="ticket-grid">
                                {["B", "I", "N", "G", "O"].map((letter) => (
                                  <span className="ticket-column" key={letter}>{letter}</span>
                                ))}
                                {ticket.numbers.map((number, cell) => (
                                  <div
                                    className={[
                                      "ticket-cell",
                                      number === null ? "ticket-free" : "",
                                      number !== null && called.has(number) ? "ticket-called" : "",
                                      pattern[cell] ? "ticket-pattern" : "",
                                    ].filter(Boolean).join(" ")}
                                    key={cell}
                                  >
                                    {number === null ? "FREE" : number}
                                  </div>
                                ))}
                              </div>
                              {ticket.winningNumber !== null && (
                                <p className="winning-number">
                                  Winning draw: <strong>{bingoLetter(ticket.winningNumber)}{ticket.winningNumber}</strong>
                                </p>
                              )}
                            </section>
                          ))}
                          </div>
                        ) : (
                          <p className="players-empty">No tickets created.</p>
                        )}
                      </>
                    )}
                  </section>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </main>
  );
}
