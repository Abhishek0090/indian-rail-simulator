import { useSyncExternalStore } from "react";

import { cloudGet, cloudSet, onSaveLoaded, usesCloudSave } from "@/platform/host";

/**
 * Saves from when this game was Rail Yatra inside Barricade Arcade. Both ran at the same address in development
 * (localhost), so the old progress is in this browser: copy it to this game's names once, leaving the old saves alone.
 */
const OLD_PREFIX = "barricade-run:";
const PREFIX = "indian-train-yatra:";
const CARRIED = ["player", "avatar", "muted", "local-best"];
if (typeof window !== "undefined") {
  try {
    const ls = window.localStorage;
    if (ls.getItem(PREFIX + "migrated") === null) {
      for (let i = 0; i < ls.length; i++) {
        const key = ls.key(i);
        if (!key?.startsWith(OLD_PREFIX)) continue;
        const name = key.slice(OLD_PREFIX.length);
        if (!name.startsWith("yatra-") && !CARRIED.includes(name)) continue;
        const value = ls.getItem(key);
        if (value !== null && ls.getItem(PREFIX + name) === null) ls.setItem(PREFIX + name, value);
      }
      ls.setItem(PREFIX + "migrated", "1");
    }
  } catch {
    // Storage blocked (private mode): nothing to carry over.
  }
}

/**
 * A number that components can subscribe to. Kept in localStorage on the website and in the
 * YouTube Playables save inside YouTube. Server render sees `fallback`.
 */
export function storedNumber(key: string, fallback = 0) {
  const listeners = new Set<() => void>();

  const get = () => {
    if (usesCloudSave()) return cloudGet(key) ?? fallback;
    try {
      const raw = window.localStorage.getItem(key);
      return raw === null ? fallback : Number(raw) || 0;
    } catch {
      return fallback;
    }
  };

  const set = (value: number) => {
    if (usesCloudSave()) cloudSet(key, value);
    else {
      try {
        window.localStorage.setItem(key, String(value));
      } catch {
        // Private mode or storage full: keep playing without saving.
      }
    }
    listeners.forEach((l) => l());
  };

  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    window.addEventListener("storage", listener);
    const offLoad = onSaveLoaded(listener);
    return () => {
      listeners.delete(listener);
      window.removeEventListener("storage", listener);
      offLoad();
    };
  };

  const useValue = () => useSyncExternalStore(subscribe, get, () => fallback);

  return { get, set, useValue };
}

/** A short text kept on the device (a player name). Not part of the YouTube cloud save, which holds numbers. */
export function storedText(key: string, fallback = "") {
  const listeners = new Set<() => void>();
  const get = () => {
    try {
      return window.localStorage.getItem(key) ?? fallback;
    } catch {
      return fallback;
    }
  };
  const set = (value: string) => {
    try {
      window.localStorage.setItem(key, value);
    } catch {
      // Private mode or storage full: keep the name for this visit only.
    }
    listeners.forEach((l) => l());
  };
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    window.addEventListener("storage", listener);
    return () => {
      listeners.delete(listener);
      window.removeEventListener("storage", listener);
    };
  };
  const useValue = () => useSyncExternalStore(subscribe, get, () => fallback);
  return { get, set, useValue };
}

/** Barricade Run keeps its original key so best scores from older versions survive. */
export const bestScore = storedNumber("indian-train-yatra:best");
export const driveBest = storedNumber("indian-train-yatra:drive-best");
export const railBest = storedNumber("indian-train-yatra:rail-best");
export const localBest = storedNumber("indian-train-yatra:local-best");
export const dangalBest = storedNumber("indian-train-yatra:dangal-best");
export const cityBest = storedNumber("indian-train-yatra:city-best");
export const chaiBest = storedNumber("indian-train-yatra:chai-best");
export const zoneBest = storedNumber("indian-train-yatra:zone-best");
export const cabinBest = storedNumber("indian-train-yatra:cabin-best");
export const xzeroBest = storedNumber("indian-train-yatra:xzero-best");
export const xzeroMode = storedNumber("indian-train-yatra:xzero-mode");
export const xzeroLevel = storedNumber("indian-train-yatra:xzero-level", 1);
export const xzeroBoard = storedNumber("indian-train-yatra:xzero-board");
export const mutedPref = storedNumber("indian-train-yatra:muted");
/** Vibration on phones that have it (1 on, the default): the lever's notches, warnings, crashes. */
export const vibratePref = storedNumber("indian-train-yatra:vibrate", 1);
/** Recorded sounds (public/sounds/*.mp3): 1 fetch and play them, 0 never ask for them (built-in sounds only). */
export const recordedSoundsPref = storedNumber("indian-train-yatra:recorded-sounds", 1);
/** A buzz on a phone that can (Android browsers; iPhones ignore it), unless Vibration is off. */
export function buzz(pattern: number | number[]) {
  if (vibratePref.get() !== 1 || typeof navigator === "undefined") return;
  navigator.vibrate?.(pattern);
}
/** The frames-per-second meter in a duty (1 shown, the default). */
export const fpsPref = storedNumber("indian-train-yatra:show-fps", 1);
/** The player profile shared by every game's menu, on this device only. */
export const playerName = storedText("indian-train-yatra:player");
export const avatarPref = storedNumber("indian-train-yatra:avatar");
