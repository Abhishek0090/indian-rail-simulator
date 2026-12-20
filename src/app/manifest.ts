import type { MetadataRoute } from "next";

import { ARCADE_NAME } from "@/games/shared/constants";
import { GAME_DESCRIPTION } from "@/lib/site";

export const dynamic = "force-static";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: ARCADE_NAME,
    short_name: "Rail Simulator",
    description: GAME_DESCRIPTION,
    start_url: "/",
    scope: "/",
    display: "fullscreen",
    orientation: "landscape",
    background_color: "#0b1220",
    theme_color: "#0b1220",
    categories: ["games"],
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
