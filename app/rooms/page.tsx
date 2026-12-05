"use client";

import { useState, type FormEvent } from "react";

export default function RoomsPage() {
  const [mode, setMode] = useState<"create" | "login">("create");
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const response = await fetch(mode === "create" ? "/api/rooms" : `/api/rooms/${encodeURIComponent(slug.trim())}/auth`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(mode === "create"
          ? { name, username, password }
          : { username, password }),
      });
      const result = await response.json() as { slug?: string; error?: string };
      if (!response.ok || !result.slug) throw new Error(result.error ?? "Could not open the room.");
      window.location.href = `/room/${result.slug}`;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not open the room.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="Lazy Bingo home">
          <span className="brand-mark">B</span>
          <span>Lazy Bingo</span>
        </a>
      </header>
      <section className="game room-admin-page">
        <div className="intro">
          <p className="eyebrow">PRIVATE GROUP</p>
          <h1>{mode === "create" ? "Create a bingo room" : "Open a bingo room"}</h1>
          <p className="subtitle">Keep your draws, pattern, and players separate from every other group.</p>
        </div>
        <form className="room-form" onSubmit={submit}>
          <div className="room-mode">
            <button type="button" className={mode === "create" ? "active" : ""} onClick={() => setMode("create")}>Create room</button>
            <button type="button" className={mode === "login" ? "active" : ""} onClick={() => setMode("login")}>Room login</button>
          </div>
          {mode === "create" ? (
            <label>Room name
              <input value={name} onChange={(event) => setName(event.target.value)} maxLength={60} required />
            </label>
          ) : (
            <label>Room link name
              <input value={slug} onChange={(event) => setSlug(event.target.value)} placeholder="room-name-ab12cd" required />
            </label>
          )}
          <label>Username
            <input value={username} onChange={(event) => setUsername(event.target.value)} maxLength={40} autoComplete="username" required />
          </label>
          <label>Password
            <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} minLength={6} maxLength={100} autoComplete={mode === "create" ? "new-password" : "current-password"} required />
          </label>
          {error && <p className="error" role="alert">{error}</p>}
          <button className="create-player-button" type="submit" disabled={busy}>
            {busy ? "Opening..." : mode === "create" ? "Create private room" : "Open room"}
          </button>
        </form>
      </section>
    </main>
  );
}
