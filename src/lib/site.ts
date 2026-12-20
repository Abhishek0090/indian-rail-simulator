import type { Viewport } from "next";

/**
 * Where the site is published, for share previews, the sitemap and robots.txt. Set NEXT_PUBLIC_SITE_URL at build
 * time (see .env.example); without it the links point at the local dev server.
 */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(/\/$/, "");

/** The game page: no pinch zoom (two-thumb play would zoom the page). */
export const GAME_VIEWPORT: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
  themeColor: "#0b1220",
};

export const GAME_DESCRIPTION =
  "Indian train simulator in the browser: drive a WAP-7, WAP-5, WAG-12B or WDP-4D with LHB, ICF or double-decker coaches on six famous routes: Kalyan to CSMT, the Bhor Ghat, Delhi to Agra, the Konkan Railway, the Dudhsagar ghat and the Kasara Ghat. Signals, air brakes, caution orders and station announcements.";
