"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useParams } from "next/navigation";
import { BingoHome } from "@/components/bingo-home";

export default function ObserveRoomPage() {
  const { slug } = useParams<{ slug: string }>();
  const [authorized, setAuthorized] = useState(false);
  const [checking, setChecking] = useState(true);
  const [roomName, setRoomName] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    fetch(`/api/rooms/${encodeURIComponent(slug)}/crew-auth`)
      .then(async (response) => {
        const result = await response.json() as { name?: string };
        if (response.ok) {
          setRoomName(result.name || "Private bingo room");
          setAuthorized(true);
        }
      })
      .finally(() => setChecking(false));
  }, [slug]);

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    const response = await fetch(`/api/rooms/${encodeURIComponent(slug)}/crew-auth`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
    });
    const result = await response.json() as { name?: string; error?: string };
    if (!response.ok) {
      setError(result.error || "Could not open observer page.");
      return;
    }
    setRoomName(result.name || "Private bingo room");
    setAuthorized(true);
  }

  if (checking) return <main className="shell player-shell"><p className="player-status">Loading observer access...</p></main>;
  if (!authorized) {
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
            <p className="eyebrow">ROOM CREW</p>
            <h1>Observer sign in</h1>
            <p className="subtitle">View the room without drawing numbers or changing settings.</p>
          </div>
          <form className="room-form" onSubmit={login}>
            <label>Username
              <input value={username} onChange={(event) => setUsername(event.target.value)} autoComplete="username" required />
            </label>
            <label>Password
              <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" required />
            </label>
            {error && <p className="error" role="alert">{error}</p>}
            <button className="create-player-button" type="submit">Open observer page</button>
          </form>
        </section>
      </main>
    );
  }

  return <BingoHome roomSlug={slug} privateRoom roomName={roomName} observerMode />;
}
