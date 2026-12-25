import { storedText } from "@/lib/stored";

import { careerState } from "./career";
import { coinsPref } from "./progress";
import type { RouteDef } from "./routes";
import { type LocoId, LOCOS, PRESETS, type Rake } from "./trains";

/**
 * The coin shop: a few premium engines are bought with the coins duties earn (each price about 4 to 10 duties'
 * worth); every other engine is free. A locked engine can also be tried for one duty after watching a rewarded ad,
 * and career duties always run whatever engine they call for.
 */
/**
 * NEXT_PUBLIC_GAME_MODE, read at build time: "locked" (the default) runs the coin shop; "unlocked" makes every engine
 * free to drive and drops the coin offers.
 */
export const SHOP_ON = process.env.NEXT_PUBLIC_GAME_MODE !== "unlocked";

export const PREMIUM: Partial<Record<LocoId, number>> = { wdp4d: 400, wag12: 500, wap5: 700, t18: 900 };

/** The engines bought, as a comma-separated list. */
export const unlockedPref = storedText("indian-train-yatra:yatra-unlocked");
/** An engine to try for the next duty (granted by a rewarded ad), or empty. */
export const trialPref = storedText("indian-train-yatra:yatra-trial");

const owned = () => new Set(unlockedPref.get().split(",").filter(Boolean));

export function priceOf(id: LocoId) {
  return PREMIUM[id] ?? 0;
}

export function isLocked(id: LocoId) {
  return SHOP_ON && priceOf(id) > 0 && !owned().has(id);
}

/** Whether this engine can be driven on the next duty from the menu (bought, free, or on trial). */
export function canDrive(id: LocoId) {
  return !isLocked(id) || trialPref.get() === id;
}

/** Buys an engine with coins: false if there are not enough. */
export function buy(id: LocoId) {
  const price = priceOf(id);
  const coins = coinsPref.get();
  if (!price || coins < price || !isLocked(id)) return false;
  coinsPref.set(coins - price);
  unlockedPref.set([...owned(), id].join(","));
  if (trialPref.get() === id) trialPref.set("");
  return true;
}

/** A rewarded ad watched: this engine for the next duty. */
export function grantTrial(id: LocoId) {
  trialPref.set(id);
}

/**
 * The rake a duty starting from the menu may run: as picked if its engine is free, bought, on trial (the trial then
 * used up) or called for by a career duty on this route; otherwise the first ready-made train (a free engine).
 */
export function shopRake(route: RouteDef, rake: Rake, resuming: boolean): { rake: Rake; trial: boolean; swapped: boolean } {
  const id = rake.loco;
  if (id === "emu" || !isLocked(id) || resuming || careerState().active?.route === route.id) return { rake, trial: false, swapped: false };
  if (trialPref.get() === id) {
    trialPref.set("");
    return { rake, trial: true, swapped: false };
  }
  return { rake: PRESETS[0].rake, trial: false, swapped: true };
}

export const lockedName = (id: LocoId) => LOCOS[id].cls;
