"use client";

/** Last resort when the whole page fails, including the layout. Keeps its own minimal styling. */
export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, minHeight: "100vh", display: "grid", placeItems: "center", background: "#140c29", color: "#fff8ee", fontFamily: "system-ui, sans-serif", textAlign: "center" }}>
        <div>
          <h1>Something went wrong</h1>
          <p>Reload the page to start again.</p>
          <button type="button" onClick={reset} style={{ padding: "10px 20px", borderRadius: 999, border: "none", background: "#ffcc00", fontWeight: 800 }}>
            Try again
          </button>
        </div>
      </body>
    </html>
  );
}
