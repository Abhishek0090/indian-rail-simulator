import type { Metadata, Viewport } from "next";

import { BootLoader } from "@/components/boot-loader";
import { PhoneLandscape, ServiceWorker } from "@/components/pwa";
import { ARCADE_NAME, AUTHOR } from "@/games/shared/constants";
import { GAME_DESCRIPTION, SITE_URL } from "@/lib/site";

import "./globals.css";

const description = `${GAME_DESCRIPTION} Plays on laptop and mobile, works offline.`;

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: ARCADE_NAME, template: `%s • ${ARCADE_NAME}` },
  description,
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    siteName: ARCADE_NAME,
    title: ARCADE_NAME,
    description,
    images: [{ url: "/previews/local.jpg", width: 718, height: 449, alt: "Driving a train in Indian Rail Simulator" }],
  },
  twitter: { card: "summary_large_image", title: ARCADE_NAME, description, images: ["/previews/local.jpg"] },
  applicationName: ARCADE_NAME,
  authors: [{ name: AUTHOR }],
  creator: AUTHOR,
  appleWebApp: {
    capable: true,
    title: ARCADE_NAME,
    statusBarStyle: "black-translucent",
  },
  formatDetection: { telephone: false },
};

/** Pages can be zoomed; the game page turns zoom off with GAME_VIEWPORT. */
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#0b1220",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <BootLoader />
        {children}
        <ServiceWorker />
        <PhoneLandscape />
      </body>
    </html>
  );
}
