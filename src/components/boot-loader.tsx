/**
 * Loading screens with a running train: the game's white WAP-7 and its coaches, over rails running past. Plain
 * markup and CSS (no script), so the full-screen one is in the page's HTML and shows at once, before the game's
 * code has loaded; the game removes it when it is ready (hideBootLoader).
 */

/**
 * The running train: a picture of the game's own 3D WAP-7 and LHB coaches (public/loader-train-side.webp, 6 KB, rendered
 * from the models), riding gently over rails whose sleepers run past underneath. CSS only (globals.css, .rt-*).
 */
export function RunningTrain({ className = "" }: { className?: string }) {
  return (
    <span className={`rt ${className}`} role="img" aria-label="A train running">
      {/* A plain image: the static export serves it as it is, and it must show before any script runs. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="rt-img" src="loader-train-side.webp" alt="" width={760} height={78} decoding="async" />
      <span className="rt-rails" aria-hidden="true" />
    </span>
  );
}

/** The full-screen loading screen shown while the game first loads. */
export function BootLoader() {
  return (
    <div id="boot-loader" className="boot-loader" aria-live="polite">
      <RunningTrain />
      <p className="boot-title">Indian Rail Simulator</p>
      <p className="boot-sub">
        Loading the line<span className="boot-dots" />
      </p>
    </div>
  );
}

/** Fades the full-screen loading screen out and removes it (safe to call more than once, or with none). */
export function hideBootLoader() {
  if (typeof document === "undefined") return;
  const el = document.getElementById("boot-loader");
  if (!el || el.classList.contains("done")) return;
  el.classList.add("done");
  setTimeout(() => el.remove(), 600);
}
