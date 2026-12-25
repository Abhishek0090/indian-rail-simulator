import { type CoachId, COACHES, type LocoId, LOCOS } from "./trains";

/**
 * Pictures of the engines and coaches rendered from the game's 3D models (public/stock-hd/, 720 px wide, a straight side view with a
 * transparent background; every picture shows the same 6.1 m of height, so they line up at one scale). Engines by
 * livery; coaches by coach livery. The Mumbai local's is its driving car (the WAG-9 body in the local's colours).
 */
/**
 * Bumped whenever pictures are rendered again (same file names): browsers and the offline cache then fetch the new
 * ones instead of keeping the old.
 */
const PIC_VERSION = 15;

const LOCO_PICS: Partial<Record<LocoId, string[]>> = {
  wap7: ["white", "red", "blue"],
  wag9: ["blue", "red"],
  t18: ["white", "saffron"],
  wdm3a: ["orange"],
  wap5: ["white", "red"],
  wap4: ["red", "blue"],
  wag7: ["blue", "red"],
  wag12: ["prima", "red"],
  wdp4d: ["blue", "red"],
  wdg4: ["blue", "brown"],
  emu: ["local"],
};

export function Pic({ src, alt, className }: { src: string; alt: string; className?: string }) {
  // A plain image: the static export serves the pictures as they are.
  // eslint-disable-next-line @next/next/no-img-element
  return <img className={`veh-pic ${className ?? ""}`} src={src} alt={alt} decoding="async" draggable={false} />;
}

/** The engine's picture path in a livery (its first livery if that one has none), or null when it has no picture. */
export function locoPicSrc(id: LocoId, livery: string) {
  const livs = LOCO_PICS[id];
  if (!livs) return null;
  return `stock-hd/loco-${id}-${livs.includes(livery) ? livery : livs[0]}.webp?v=${PIC_VERSION}`;
}

/** A coach or wagon: its rendered picture in the coach livery. */
export function CoachArt({ id, livery, className }: { id: CoachId; livery: string; className?: string }) {
  const l = livery === "blue" || livery === "icf" || livery === "rajdhani" ? livery : "red";
  const src = id === "bcn" ? `stock-hd/coach-bcn.webp?v=${PIC_VERSION}` : `stock-hd/coach-${id}-${l}.webp?v=${PIC_VERSION}`;
  return <Pic src={src} alt={COACHES.find((c) => c.id === id)?.name ?? id} className={className} />;
}

/** An engine's rendered picture, or null when there is none. */
export function LocoPic({ id, livery, className }: { id: LocoId; livery: string; className?: string }) {
  const src = locoPicSrc(id, livery);
  return src ? <Pic src={src} alt={LOCOS[id].cls} className={className} /> : null;
}
