"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

/** Registers /sw.js in production builds so the game loads and plays offline. */
export function ServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker
      .register("/sw.js")
      .then(() => navigator.serviceWorker.ready)
      .then((reg) => {
        // Files loaded before the worker took control are not cached yet: hand it the list.
        const urls = performance
          .getEntriesByType("resource")
          .map((e) => e.name)
          .filter((u) => u.startsWith(location.origin));
        reg.active?.postMessage({ type: "cache", urls: [location.href, ...urls] });
      })
      .catch(() => {});
  }, []);
  return null;
}

/** A phone (not a tablet): touch screen whose short side is under 600 CSS pixels. */
export function isPhone() {
  return window.matchMedia("(pointer: coarse)").matches && Math.min(window.screen.width, window.screen.height) < 600;
}

type Lockable = ScreenOrientation & { lock?: (o: "landscape") => Promise<void> };

/**
 * Phones play in landscape. Installed (fullscreen) the screen locks to landscape straight away where the phone
 * allows it (Android). In the browser the first tap goes fullscreen and locks. Where locking is not possible
 * (iPhone), turning the phone upright shows a "turn your phone" screen (CSS: .rotate-phone). Tablets and laptops
 * are left alone, any way round, which is also why the manifest says "any".
 */
export function PhoneLandscape() {
  useEffect(() => {
    if (!isPhone()) return;
    const orientation = screen.orientation as Lockable | undefined;
    const lock = () => orientation?.lock?.("landscape").catch(() => {});
    lock();
    const onTap = () => {
      const el = document.documentElement;
      const standalone = window.matchMedia("(display-mode: fullscreen), (display-mode: standalone)").matches;
      if (!standalone && !document.fullscreenElement && el.requestFullscreen) {
        el.requestFullscreen({ navigationUI: "hide" }).then(lock, () => {});
      } else lock();
    };
    window.addEventListener("pointerdown", onTap);
    document.addEventListener("fullscreenchange", lock);
    return () => {
      window.removeEventListener("pointerdown", onTap);
      document.removeEventListener("fullscreenchange", lock);
    };
  }, []);
  return (
    <div className="rotate-phone" role="alert" aria-live="polite">
      <div className="rotate-icon" aria-hidden="true" />
      <b>Turn your phone sideways</b>
      <span>Indian Rail Simulator plays in landscape on phones.</span>
    </div>
  );
}

/** Chrome/Edge/Android install prompt. `canInstall` is false on browsers without it (iOS Safari). */
export function useInstallPrompt() {
  const [promptEvent, setPromptEvent] = useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setPromptEvent(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => setPromptEvent(null);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const install = async () => {
    if (!promptEvent) return;
    await promptEvent.prompt();
    await promptEvent.userChoice;
    setPromptEvent(null);
  };

  return { canInstall: promptEvent !== null, install };
}

const noopSubscribe = () => () => {};

/** True on iPhone/iPad Safari when not already running as an installed app. */
export function useIosInstallHint() {
  return useSyncExternalStore(
    noopSubscribe,
    () => {
      const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
      const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
      return ios && !standalone;
    },
    () => false,
  );
}
