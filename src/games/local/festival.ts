import { festivalPref } from "./progress";

/**
 * Festivals on the line: the stations dressed for the season. Auto (the default) follows today's date: Diwali
 * (lamps, lanterns, rangoli and fireworks at night), Holi (colour on the platforms and in the air), Christmas to
 * New Year (lights, star lanterns, a tree; fireworks on New Year's Eve) and the national days around 15 August and
 * 26 January (tricolour bunting and the flag).
 */
export type Festival = "none" | "diwali" | "holi" | "christmas" | "tricolour";

/** The Settings choices, in festivalPref order. */
export const FESTIVAL_CHOICES = ["Auto", "Off", "Diwali", "Holi", "Christmas", "15 Aug"] as const;
const PICKED: Festival[] = ["none", "none", "diwali", "holi", "christmas", "tricolour"];

/** Diwali (Lakshmi Puja) and Holi (the day of colours) move with the lunar calendar. */
const DIWALI = ["2025-10-20", "2026-11-08", "2027-10-29", "2028-10-17"];
const HOLI = ["2026-03-04", "2027-03-22", "2028-03-11"];
const DAY = 86_400_000;

const near = (d: Date, list: string[], before: number, after: number) => {
  const t = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  return list.some((s) => {
    const f = Date.parse(s);
    return t >= f - before * DAY && t <= f + after * DAY;
  });
};

/** The festival the calendar says it is (none on an ordinary day). */
export function festivalByDate(d = new Date()): Festival {
  const m = d.getMonth() + 1;
  const day = d.getDate();
  if (near(d, DIWALI, 3, 2)) return "diwali";
  if (near(d, HOLI, 1, 0)) return "holi";
  if ((m === 12 && day >= 20) || (m === 1 && day === 1)) return "christmas";
  if ((m === 8 && day >= 13 && day <= 16) || (m === 1 && day >= 24 && day <= 27)) return "tricolour";
  return "none";
}

export function currentFestival(): Festival {
  const p = Math.round(festivalPref.get());
  return p === 0 ? festivalByDate() : (PICKED[p] ?? "none");
}

/** Fireworks over the line after dark: at Diwali, and on New Year's Eve and New Year's Day. */
export function fireworksNow(f: Festival, d = new Date()) {
  if (f === "diwali") return true;
  if (f !== "christmas") return false;
  // Christmas chosen in Settings on another day: New Year's fireworks too, so the choice shows them.
  if (Math.round(festivalPref.get()) === 4) return true;
  return (d.getMonth() === 11 && d.getDate() === 31) || (d.getMonth() === 0 && d.getDate() === 1);
}

/** The festival's name for the duty's opening banner. */
export const FESTIVAL_NAME: Record<Festival, string> = {
  none: "",
  diwali: "Happy Diwali",
  holi: "Happy Holi",
  christmas: "Merry Christmas",
  tricolour: "Jai Hind",
};
