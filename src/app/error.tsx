"use client";

import Link from "next/link";
import { useEffect } from "react";

/** Shown when a page crashes while running; the rest of the arcade keeps working. */
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <main className="hub status-page">
      <div className="status-box">
        <p className="eyebrow">Something went wrong</p>
        <h1 className="status-title">The game stopped</h1>
        <p className="hub-sub">Try again. If it keeps happening, reload the page or pick another game.</p>
        <div className="status-actions">
          <button type="button" className="card-play big" onClick={reset}>
            ↻ Try again
          </button>
          <Link href="/" className="nav-btn status-link">
            All games
          </Link>
        </div>
      </div>
    </main>
  );
}
