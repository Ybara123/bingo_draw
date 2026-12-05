"use client";

import { useEffect, useState, type FormEvent } from "react";
import { bingoLetter } from "@/lib/bingo";

type SuperAdminTicket = {
  id: number;
  numbers: (number | null)[];
  won: boolean;
  winningNumber: number | null;
};

type SuperAdminRoom = {
  id: number;
  name: string;
  slug: string;
  createdAt: string;
  playerCount: number;
  ticketCount: number;
  players: {
    id: number;
    name: string | null;
    tickets: SuperAdminTicket[];
  }[];
};

const TICKET_COLUMNS = ["B", "I", "N", "G", "O"];

export default function SuperAdminPage() {
  const [checking, setChecking] = useState(true);
  const [authenticated, setAuthenticated] = useState(false);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [rooms, setRooms] = useState<SuperAdminRoom[]>([]);
  const [loadingRooms, setLoadingRooms] = useState(false);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [roomToDelete, setRoomToDelete] = useState<SuperAdminRoom | null>(null);
  const [deleteConfirmation, setDeleteConfirmation] = useState("");
  const [deletingRoom, setDeletingRoom] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  useEffect(() => {
    let active = true;
    fetch("/api/super-admin/auth")
      .then(async (response) => {
        if (active && response.ok) setAuthenticated(true);
      })
      .catch(() => {
        if (active) setError("Could not check super-admin access.");
      })
      .finally(() => {
        if (active) setChecking(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!authenticated) return;
    let active = true;
    setLoadingRooms(true);
    setError("");
    fetch("/api/super-admin/dashboard")
      .then(async (response) => {
        const result = await response.json() as { rooms?: SuperAdminRoom[]; error?: string };
        if (!response.ok || !result.rooms) throw new Error(result.error ?? "Could not load rooms.");
        if (active) setRooms(result.rooms);
      })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : "Could not load rooms.");
      })
      .finally(() => {
        if (active) setLoadingRooms(false);
      });
    return () => {
      active = false;
    };
  }, [authenticated, refreshVersion]);

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/super-admin/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not sign in.");
      setPassword("");
      setAuthenticated(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not sign in.");
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/super-admin/auth", { method: "DELETE" });
      if (!response.ok) throw new Error("Could not sign out.");
      setAuthenticated(false);
      setRooms([]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not sign out.");
    } finally {
      setBusy(false);
    }
  }

  function openDeleteRoom(room: SuperAdminRoom) {
    setRoomToDelete(room);
    setDeleteConfirmation("");
    setDeleteError("");
  }

  async function confirmDeleteRoom(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!roomToDelete || deleteConfirmation !== roomToDelete.slug) return;

    setDeletingRoom(true);
    setDeleteError("");
    try {
      const response = await fetch(`/api/super-admin/rooms/${encodeURIComponent(roomToDelete.slug)}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmSlug: deleteConfirmation }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not delete the room.");
      setRooms((current) => current.filter((room) => room.id !== roomToDelete.id));
      setRoomToDelete(null);
    } catch (cause) {
      setDeleteError(cause instanceof Error ? cause.message : "Could not delete the room.");
    } finally {
      setDeletingRoom(false);
    }
  }

  if (checking) {
    return <main className="shell"><p className="super-admin-status">Checking access...</p></main>;
  }

  return (
    <main className="shell super-admin-shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="Lazy Bingo home">
          <span className="brand-mark">B</span>
          <span>Lazy Bingo</span>
        </a>
        {authenticated && (
          <button className="players-button" type="button" onClick={logout} disabled={busy}>
            {busy ? "Signing out..." : "Sign out"}
          </button>
        )}
      </header>

      {!authenticated ? (
        <section className="game room-admin-page">
          <div className="intro">
            <p className="eyebrow">PRIVATE DASHBOARD</p>
            <h1>Super admin sign in</h1>
            <p className="subtitle">Manage visibility across all private bingo rooms.</p>
          </div>
          <form className="room-form" onSubmit={login}>
            <label>Username
              <input
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                autoComplete="username"
                required
              />
            </label>
            <label>Password
              <input
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="current-password"
                required
              />
            </label>
            {error && <p className="error" role="alert">{error}</p>}
            <button className="create-player-button" type="submit" disabled={busy}>
              {busy ? "Signing in..." : "Sign in"}
            </button>
          </form>
        </section>
      ) : (
        <section className="super-admin-dashboard">
          <div className="super-admin-heading">
            <div>
              <p className="eyebrow">ALL PRIVATE ROOMS</p>
              <h1>Super admin dashboard</h1>
            </div>
            <button
              className="players-button"
              type="button"
              onClick={() => setRefreshVersion((version) => version + 1)}
              disabled={loadingRooms}
            >
              {loadingRooms ? "Refreshing..." : "Refresh"}
            </button>
          </div>

          {error && <p className="error" role="alert">{error}</p>}
          {loadingRooms ? (
            <p className="super-admin-status">Loading rooms...</p>
          ) : rooms.length === 0 ? (
            <p className="super-admin-empty">No private rooms have been created.</p>
          ) : (
            <div className="super-admin-room-list">
              {rooms.map((room) => (
                <div className="super-admin-room-item" key={room.id}>
                  <details className="super-admin-room">
                    <summary className="super-admin-room-summary">
                      <span className="super-admin-room-name">
                        <strong>{room.name}</strong>
                        <span>{room.slug}</span>
                        <time dateTime={room.createdAt}>Created {new Date(room.createdAt).toLocaleDateString()}</time>
                      </span>
                      <span className="super-admin-counts">
                        <span>{room.playerCount} {room.playerCount === 1 ? "player" : "players"}</span>
                        <span>{room.ticketCount} {room.ticketCount === 1 ? "ticket" : "tickets"}</span>
                      </span>
                    </summary>
                    {room.players.length === 0 ? (
                      <p className="super-admin-empty">No players in this room.</p>
                    ) : (
                      <div className="super-admin-player-list">
                        {room.players.map((player) => (
                          <details className="super-admin-player" key={player.id}>
                            <summary>
                              <strong>{player.name || "Name not set"}</strong>
                              <span>{player.tickets.length} {player.tickets.length === 1 ? "ticket" : "tickets"}</span>
                            </summary>
                            {player.tickets.length === 0 ? (
                              <p className="super-admin-empty">No ticket cards yet.</p>
                            ) : (
                              <div className="super-admin-ticket-list">
                                {player.tickets.map((ticket, index) => (
                                  <section className="ticket-card" key={ticket.id}>
                                    <div className="ticket-card-heading">
                                      <h2>Ticket {index + 1}</h2>
                                      {ticket.won && <span className="ticket-winner">WINNER</span>}
                                    </div>
                                    <div className="ticket-grid">
                                      {TICKET_COLUMNS.map((column) => (
                                        <span className="ticket-column" key={column}>{column}</span>
                                      ))}
                                      {ticket.numbers.map((number, cell) => (
                                        <div
                                          className={`ticket-cell${number === null ? " ticket-free" : ""}`}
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
                            )}
                          </details>
                        ))}
                      </div>
                    )}
                  </details>
                  <button
                    className="super-admin-delete-room"
                    type="button"
                    onClick={() => openDeleteRoom(room)}
                  >
                    Delete room
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {authenticated && roomToDelete && (
        <div
          className="modal-backdrop"
          role="presentation"
          onMouseDown={() => {
            if (!deletingRoom) setRoomToDelete(null);
          }}
        >
          <section
            className="player-modal super-admin-delete-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-room-title"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <button
              className="modal-close"
              type="button"
              aria-label="Close"
              disabled={deletingRoom}
              onClick={() => setRoomToDelete(null)}
            >
              ×
            </button>
            <p className="eyebrow">PERMANENT ACTION</p>
            <h2 id="delete-room-title">Delete {roomToDelete.name}?</h2>
            <p className="super-admin-delete-warning">
              This permanently removes the room, all players and tickets, draws, claims, settings, and crew access.
              Type <code>{roomToDelete.slug}</code> to confirm.
            </p>
            <form onSubmit={confirmDeleteRoom}>
              <label className="super-admin-delete-label" htmlFor="delete-room-confirmation">Room slug</label>
              <input
                id="delete-room-confirmation"
                autoComplete="off"
                value={deleteConfirmation}
                onChange={(event) => setDeleteConfirmation(event.target.value)}
                required
              />
              {deleteError && <p className="error" role="alert">{deleteError}</p>}
              <button
                className="super-admin-delete-confirm"
                type="submit"
                disabled={deletingRoom || deleteConfirmation !== roomToDelete.slug}
              >
                {deletingRoom ? "Deleting room..." : "Permanently delete room"}
              </button>
            </form>
          </section>
        </div>
      )}
    </main>
  );
}
