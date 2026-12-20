import Link from "next/link";

export default function NotFound() {
  return (
    <main className="hub status-page">
      <div className="status-box">
        <p className="eyebrow">404</p>
        <h1 className="status-title">Page not found</h1>
        <p className="hub-sub">This game or page is not here. It may have moved or been switched off.</p>
        <Link href="/" className="card-play big">
          ‹ All games
        </Link>
      </div>
    </main>
  );
}
