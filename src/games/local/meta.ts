import { localBest } from "@/lib/stored";

import type { GameMeta } from "../shared/types";

/** What the hub shows for this game. Kept apart from def.ts so the hub loads no game code. */
export const localMeta: GameMeta = {
  id: "local",
  title: "INDIAN RAIL",
  titleAccent: "SIMULATOR",
  eyebrow: "Indian train simulator • Engines • Coaches • Famous routes",
  tagline:
    "Drive Indian trains on famous routes: the Mumbai local from Kalyan to CSMT, a superfast up the Bhor Ghat to Pune with bankers pushing, Delhi to Agra flat out, the Konkan Railway to Goa through tunnels and over river bridges, up the Braganza Ghat past the Dudhsagar falls, and over the Kasara Ghat to Nashik. Drive real trains: the Godan, Tulsi and Saket Expresses, the Deccan Queen, Gatimaan, Mandovi, Konkan Kanya and Vande Bharat. Pick a WAP-7 electric or a WDM-3A diesel, couple your own LHB or ICF coaches, then obey the signals, respect the grades and stop on the marker. Announcements in Marathi, Hindi and English.",
  blurb: "Indian train sim: real trains like Godan, Tulsi and Vande Bharat on six famous routes.",
  color: "#2ec4b6",
  best: localBest,
};
