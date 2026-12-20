"use client";

import { useEffect, useRef, useState } from "react";
import type { LeverDef } from "../games/shared/types";

/**
 * A driver's controller on screen: a handle in a gated slot, dragged (finger or mouse) from full power at the top
 * through the neutral gate to the brake steps and emergency at the bottom. It clicks into each notch, with a
 * short buzz on phones, as the real controller's detents do. Tapping a notch's label jumps there.
 */
export function Lever({ def, value, onSet }: { def: LeverDef; value: number; onSet: (v: number) => void }) {
  const track = useRef<HTMLDivElement | null>(null);
  const drag = useRef<number | null>(null);
  const [shown, setShown] = useState(value);
  // While not dragging, the handle follows the train (keys, Kavach, the game ending a duty).
  useEffect(() => {
    if (drag.current === null) setShown(value);
  }, [value]);

  const stops = def.stops;
  const index = Math.max(0, stops.findIndex((s) => s.value === shown));
  const pick = (clientY: number) => {
    const box = track.current?.getBoundingClientRect();
    if (!box) return;
    const u = Math.max(0, Math.min(1, (clientY - box.top) / box.height));
    const i = Math.min(stops.length - 1, Math.floor(u * stops.length));
    const v = stops[i].value;
    if (v !== shown) {
      setShown(v);
      onSet(v);
      navigator.vibrate?.(stops[i].tone === "emergency" ? 40 : 8);
    }
  };

  return (
    <div
      className="lever"
      role="slider"
      aria-label={def.label}
      aria-valuemin={stops[stops.length - 1].value}
      aria-valuemax={stops[0].value}
      aria-valuenow={shown}
      aria-valuetext={stops[index]?.label}
      tabIndex={-1}
      onPointerDown={(e) => {
        e.stopPropagation();
        e.preventDefault();
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        drag.current = e.pointerId;
        pick(e.clientY);
      }}
      onPointerMove={(e) => {
        if (drag.current !== e.pointerId) return;
        e.stopPropagation();
        pick(e.clientY);
      }}
      onPointerUp={(e) => {
        if (drag.current === e.pointerId) drag.current = null;
        e.stopPropagation();
      }}
      onPointerCancel={() => {
        drag.current = null;
      }}
    >
      <div className="lever-title">{def.label}</div>
      <div className="lever-body">
        <div className="lever-track" ref={track}>
          {stops.map((s, i) => (
            <div key={s.value} className={`lever-stop tone-${s.tone}${i === index ? " on" : ""}`}>
              <span>{s.label}</span>
            </div>
          ))}
          <div className={`lever-handle tone-${stops[index]?.tone ?? "neutral"}`} style={{ top: `${((index + 0.5) / stops.length) * 100}%` }}>
            <i />
          </div>
        </div>
      </div>
    </div>
  );
}
