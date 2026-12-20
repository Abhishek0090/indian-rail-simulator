import type { Viewport } from "next";

import PlayLocal from "@/games/local/play";
import { GAME_VIEWPORT } from "@/lib/site";

export const viewport: Viewport = GAME_VIEWPORT;

export default function Home() {
  return <PlayLocal />;
}
