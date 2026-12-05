"use client";

import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { useParams } from "next/navigation";
import { bingoLetter } from "@/lib/bingo";

type Ticket = {
  id: number;
  numbers: (number | null)[];
  won: boolean;
  winningNumber: number | null;
  bingoRank: number | null;
};
type Session = {
  ticketLimit: number;
  playerName: string | null;
  roomSlug: string | null;
  lateJoin: boolean;
  theme: {
    backgroundColor: string;
    accentColor: string;
  };
  locked: boolean;
  tickets: Ticket[];
  calledDraws: number[];
  pattern: boolean[];
};

const COLUMN_RANGES = [
  [1, 15],
  [16, 30],
  [31, 45],
  [46, 60],
  [61, 75],
] as const;
const PLAYER_RECOVERY_KEY = "lazy-bingo-player-recovery";
type PlayerThemeStyle = CSSProperties & { "--blue": string };

function blankTicket(): string[] {
  return Array.from({ length: 25 }, (_, index) => index === 12 ? "" : "");
}

function TicketCard({
  ticket,
  ticketIndex,
  pattern,
  calledDraws,
  onClick,
  onClaim,
  claiming = false,
  zoomed = false,
}: {
  ticket: Ticket;
  ticketIndex: number;
  pattern: boolean[];
  calledDraws: number[];
  onClick?: () => void;
  onClaim?: () => void;
  claiming?: boolean;
  zoomed?: boolean;
}) {
  const content = (
    <>
      <div className="ticket-card-heading">
        <h2>Ticket {ticketIndex + 1}</h2>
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
              number !== null && cell !== 12 && calledDraws.includes(number) && !pattern[cell]
                ? "ticket-not-pattern"
                : "",
              number !== null && calledDraws.includes(number) ? "ticket-called" : "",
              pattern[cell] ? "ticket-pattern" : "",
            ].filter(Boolean).join(" ")}
            key={cell}
          >
            {number === null ? "FREE" : number}
          </div>
        ))}
      </div>
    </>
  );

  return (
    <section className={`ticket-card${zoomed ? " ticket-zoom-card" : ""}`}>
      {onClick ? (
        <button
          className="player-ticket-button"
          type="button"
          aria-label={`View ticket ${ticketIndex + 1}${ticket.won ? ", winner" : ""}`}
          onClick={onClick}
        >
          {content}
        </button>
      ) : content}
      {ticket.won && (
        <button
          className={`bingo-claim-button${ticket.bingoRank ? " claimed" : ""}`}
          type="button"
          disabled={claiming || Boolean(ticket.bingoRank) || !onClaim}
          onClick={onClaim}
        >
          {ticket.bingoRank
            ? `BINGO · RANK ${ticket.bingoRank}`
            : claiming ? "CLAIMING..." : "BINGO"}
        </button>
      )}
    </section>
  );
}

export default function PlayerPage() {
  const { token } = useParams<{ token: string }>();
  const [session, setSession] = useState<Session | null>(null);
  const [manual, setManual] = useState<string[]>(blankTicket());
  const [mode, setMode] = useState<"choose" | "manual">("choose");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [playerName, setPlayerName] = useState("");
  const [ticketSize, setTicketSize] = useState<"small" | "normal" | "large">("small");
  const [zoomedTicketId, setZoomedTicketId] = useState<number | null>(null);
  const [claimingTicketId, setClaimingTicketId] = useState<number | null>(null);
  const savedRecoveryToken = useRef<string | null>(null);

  async function loadSession() {
    const response = await fetch(`/api/player-sessions/${token}`);
    const result = await response.json() as Session & { error?: string };
    if (!response.ok) throw new Error(result.error ?? "Could not load player tickets.");
    setSession(result);
    setPlayerName((current) => current || result.playerName || "");
    if (savedRecoveryToken.current !== token) {
      const recovery = JSON.stringify({ roomSlug: result.roomSlug, playerToken: token });
      localStorage.setItem(PLAYER_RECOVERY_KEY, recovery);
      localStorage.setItem(`lazy-bingo-player-${result.roomSlug ?? "demo"}`, recovery);
      savedRecoveryToken.current = token;
    }
  }

  useEffect(() => {
    loadSession().catch((cause) => setError(cause instanceof Error ? cause.message : "Something went wrong."));
    const poll = window.setInterval(() => {
      loadSession().catch((cause) => setError(cause instanceof Error ? cause.message : "Something went wrong."));
    }, 2000);
    return () => window.clearInterval(poll);
  }, [token]);

  async function createTicket(ticketMode: "random" | "manual") {
    setBusy(true);
    setError("");
    try {
      const ticket = ticketMode === "manual"
        ? manual.map((value, index) => index === 12 ? null : Number(value))
        : undefined;
      const response = await fetch(`/api/player-sessions/${token}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: ticketMode, ticket }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not create ticket.");
      await loadSession();
      setMode("choose");
      setManual(blankTicket());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not create ticket.");
    } finally {
      setBusy(false);
    }
  }

  async function savePlayerName(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/player-sessions/${token}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: playerName }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not save your name.");
      await loadSession();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save your name.");
    } finally {
      setBusy(false);
    }
  }

  async function claimBingo(ticketId: number) {
    setClaimingTicketId(ticketId);
    setError("");
    try {
      const response = await fetch(`/api/player-sessions/${token}/claim`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ticketId }),
      });
      const result = await response.json() as { rank?: number; error?: string };
      if (!response.ok || result.rank === undefined) {
        throw new Error(result.error ?? "Could not claim BINGO.");
      }
      const rank = result.rank;
      setSession((current) => current && ({
        ...current,
        tickets: current.tickets.map((ticket) => ticket.id === ticketId
          ? { ...ticket, bingoRank: rank }
          : ticket),
      }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not claim BINGO.");
    } finally {
      setClaimingTicketId(null);
    }
  }

  function updateManual(index: number, value: string) {
    setManual((current) => current.map((entry, cell) => cell === index ? value : entry));
  }

  const theme = session?.theme ?? { backgroundColor: "#f7f8fb", accentColor: "#3368e8" };
  const themeStyle: PlayerThemeStyle = {
    backgroundColor: theme.backgroundColor,
    "--blue": theme.accentColor,
  };

  if (!session) {
    return <main className="shell player-shell" style={themeStyle}><p className="player-status">{error || "Loading player page..."}</p></main>;
  }

  const limitReached = session.tickets.length >= session.ticketLimit;
  const zoomedTicketIndex = session.tickets.findIndex((ticket) => ticket.id === zoomedTicketId);
  const zoomedTicket = session.tickets[zoomedTicketIndex];

  return (
    <main className="shell player-shell" style={themeStyle}>
      <header className="topbar player-topbar">
        <a className="brand" href="/" aria-label="Lazy Bingo home">
          <span className="brand-mark">B</span>
          <span>Lazy Bingo</span>
        </a>
      </header>
      <section className="player-page">
        <div className="intro">
          <p className="eyebrow">YOUR TICKETS</p>
          <h1>{session.locked && !session.lateJoin ? "Tickets locked" : "Create your bingo tickets"}</h1>
          <p className="subtitle">
            {session.tickets.length} of {session.ticketLimit} tickets created
          </p>
        </div>

        {session.locked && (
          <p className="locked-message">
            {session.lateJoin
              ? "The game is in progress. Late joiners can create random tickets only."
              : "The game has started. Your tickets can no longer be changed."}
          </p>
        )}

        {(!session.locked || session.lateJoin) && !session.playerName && (
          <form className="player-name-form" onSubmit={savePlayerName}>
            <label htmlFor="player-name">Enter your name before creating tickets</label>
            <input
              id="player-name"
              type="text"
              autoComplete="name"
              maxLength={40}
              required
              value={playerName}
              onChange={(event) => setPlayerName(event.target.value)}
              placeholder="Your name"
            />
            <button className="draw-button" type="submit" disabled={busy || !playerName.trim()}>
              {busy ? "Saving..." : "Continue"}
            </button>
          </form>
        )}

        {(!session.locked || session.lateJoin) && session.playerName && (
          <p className="player-greeting">Playing as <strong>{session.playerName}</strong></p>
        )}

        {(!session.locked || session.lateJoin) && session.playerName && mode === "choose" && (
          <div className="ticket-actions">
            <button className="draw-button" onClick={() => createTicket("random")} disabled={busy || limitReached}>
              Random ticket
            </button>
            {!session.locked && (
              <button className="manual-button" onClick={() => setMode("manual")} disabled={busy || limitReached}>
                Pick numbers
              </button>
            )}
          </div>
        )}

        {!session.locked && session.playerName && mode === "manual" && (
          <div className="manual-card">
            <div className="manual-heading">
              <h2>Pick your numbers</h2>
              <button className="pattern-clear" type="button" onClick={() => setMode("choose")}>Cancel</button>
            </div>
            <div className="manual-grid">
              {["B", "I", "N", "G", "O"].map((letter) => <span className="manual-column" key={letter}>{letter}</span>)}
              {manual.map((value, index) => {
                if (index === 12) return <div className="manual-cell manual-free" key={index}>FREE</div>;
                const column = index % 5;
                const [minimum, maximum] = COLUMN_RANGES[column];
                return (
                  <input
                    className="manual-cell"
                    key={index}
                    type="number"
                    min={minimum}
                    max={maximum}
                    value={value}
                    aria-label={`${bingoLetter(index + 1)} column number`}
                    onChange={(event) => updateManual(index, event.target.value)}
                  />
                );
              })}
            </div>
            <button className="create-player-button" onClick={() => createTicket("manual")} disabled={busy}>
              {busy ? "Creating..." : "Add this ticket"}
            </button>
          </div>
        )}

        {error && <p className="error" role="alert">{error}</p>}

        {session.tickets.length > 0 && (
          <>
            <div className="ticket-size-control" role="group" aria-label="Ticket size">
              <span>Ticket size</span>
              {(["small", "normal", "large"] as const).map((size) => (
                <button
                  type="button"
                  key={size}
                  aria-pressed={ticketSize === size}
                  onClick={() => setTicketSize(size)}
                >
                  {size === "normal" ? "Medium" : size[0].toUpperCase() + size.slice(1)}
                </button>
              ))}
            </div>
            <div className="ticket-list" data-size={ticketSize}>
            {session.tickets.map((ticket, ticketIndex) => (
              <TicketCard
                key={ticket.id}
                ticket={ticket}
                ticketIndex={ticketIndex}
                pattern={session.pattern}
                calledDraws={session.calledDraws}
                onClick={() => setZoomedTicketId(ticket.id)}
                onClaim={() => void claimBingo(ticket.id)}
                claiming={claimingTicketId === ticket.id}
              />
            ))}
            </div>
          </>
        )}
      </section>
      {zoomedTicket && (
        <div className="modal-backdrop ticket-zoom-backdrop" role="presentation" onMouseDown={() => setZoomedTicketId(null)}>
          <section
            className="ticket-zoom-modal"
            role="dialog"
            aria-modal="true"
            aria-label={`Ticket ${zoomedTicketIndex + 1}`}
            onMouseDown={(event) => event.stopPropagation()}
          >
            <button
              className="modal-close"
              type="button"
              aria-label="Close enlarged ticket"
              onClick={() => setZoomedTicketId(null)}
            >
              ×
            </button>
            <TicketCard
              ticket={zoomedTicket}
              ticketIndex={zoomedTicketIndex}
              pattern={session.pattern}
              calledDraws={session.calledDraws}
              onClaim={() => void claimBingo(zoomedTicket.id)}
              claiming={claimingTicketId === zoomedTicket.id}
              zoomed
            />
          </section>
        </div>
      )}
    </main>
  );
}
