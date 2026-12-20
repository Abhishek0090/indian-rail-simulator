import { useSyncExternalStore } from "react";

import { cloudGet, cloudSet, onSaveLoaded, usesCloudSave } from "@/platform/host";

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
/** The player profile shared by every game's menu, on this device only. */
export const playerName = storedText("indian-train-yatra:player");
export const avatarPref = storedNumber("indian-train-yatra:avatar");
