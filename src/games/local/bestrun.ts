import { storedText } from "@/lib/stored";

/**
 * Ghost race: the best run of each duty (the route, the direction, the service and the engine) is kept on the
 * device with the train's position every two seconds, and the next time that duty is driven a see-through
 * engine replays it alongside.
 */

/** Seconds between the samples of a run's trace. */
export const TRACE_STEP = 2;

export interface BestRun {
  /** Points gained in the duty. */
  score: number;
  grade: string;
  /** Seconds from the start to the end of the duty. */
  time: number;
  /** The train's front (line position, metres) every TRACE_STEP seconds. */
  trace: number[];
}

const store = (key: string) => storedText(`indian-train-yatra:yatra-best|${key}`);

export function loadBest(key: string): BestRun | null {
  try {
    const raw = store(key).get();
    if (!raw) return null;
    const b = JSON.parse(raw) as BestRun;
    return Array.isArray(b.trace) && b.trace.length > 1 ? b : null;
  } catch {
    return null;
  }
}

/** Keeps the run when it beats the best (or there is none yet); returns the best it replaced, or null. */
export function saveBest(key: string, run: BestRun): { saved: boolean; was: BestRun | null } {
  const was = loadBest(key);
  if (was && was.score >= run.score) return { saved: false, was };
  store(key).set(JSON.stringify({ ...run, trace: run.trace.map((p) => Math.round(p)) }));
  return { saved: true, was };
}

/** Where the ghost is t seconds into its run (it waits at the end once its run is over). */
export function ghostAt(b: BestRun, t: number) {
  const f = t / TRACE_STEP;
  const i = Math.floor(f);
  if (i >= b.trace.length - 1) return b.trace[b.trace.length - 1];
  if (i < 0) return b.trace[0];
  return b.trace[i] + (b.trace[i + 1] - b.trace[i]) * (f - i);
}
