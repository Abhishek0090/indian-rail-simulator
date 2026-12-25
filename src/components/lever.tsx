"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";
import { buzz } from "@/lib/stored";
import type { LeverDef } from "../games/shared/types";

// The plate, in SVG units: a straight gated slot down the right, the notches engraved to its left, and a T-handle
// that slides along the slot. The whole plate is the grip area: drag anywhere on it, up for power, down to brake.
const W = 120;
const H = 236;
const SLOT_X = 82;
const TOP = 36;
// The handle (24 high, with its shadow) stays inside the plate at both ends.
const BOTTOM = 206;

const yOf = (i: number, n: number) => TOP + ((BOTTOM - TOP) * i) / Math.max(1, n - 1);

const TONE: Record<string, string> = { power: "#3ddc84", neutral: "#ffffff", brake: "#ffb020", emergency: "#ff4d4d" };

/**
 * The driver's controller on screen, drawn like the real one: a steel plate with the notches engraved beside a
 * gated slot and a big T-handle that slides along it, from full power at the top through the N gate to the brake
 * steps. Drag it (finger or mouse, anywhere on the plate); it clicks into each notch, with a short buzz on phones.
 * The emergency brake is its own red mushroom above, as in a cab: push to apply, push again to release.
 */
export function Lever({ def, value, onSet, children }: { def: LeverDef; value: number; onSet: (v: number) => void; children?: ReactNode }) {
  const svg = useRef<SVGSVGElement | null>(null);
  const drag = useRef<number | null>(null);
  const [shown, setShown] = useState(value);
  // While not dragging, the handle follows the train (keys, Kavach, the end of a duty).
  useEffect(() => {
    if (drag.current === null) setShown(value);
  }, [value]);

  const stops = def.stops;
  const n = stops.length;
  const emergency = def.emergency;
  const inEmergency = !!emergency && shown === emergency.value;
  // In emergency the handle rests at the last brake notch.
  const found = stops.findIndex((s) => s.value === shown);
  const index = found >= 0 ? found : inEmergency ? n - 1 : 0;
  const hy = yOf(index, n);
  const tone = inEmergency ? "emergency" : (stops[index]?.tone ?? "neutral");

  const set = (v: number, strong = false) => {
    if (v === shown) return;
    setShown(v);
    onSet(v);
    buzz(strong ? 40 : 8);
  };
  const pick = (clientY: number) => {
    const box = svg.current?.getBoundingClientRect();
    if (!box) return;
    const y = ((clientY - box.top) / box.height) * H;
    const i = Math.round(((y - TOP) / (BOTTOM - TOP)) * (n - 1));
    set(stops[Math.max(0, Math.min(n - 1, i))].value);
  };

  return (
    <div className="lever" onPointerDown={(e) => e.stopPropagation()}>
      {/* Beside the plate: the reverser key (and any other switch that belongs on the lever). */}
      {children && <div className="lever-side">{children}</div>}
      {emergency && (
        <button
          type="button"
          className={`lever-eb${inEmergency ? " on" : ""}`}
          aria-pressed={inEmergency}
          aria-label={emergency.label}
          onPointerDown={(e) => {
            e.stopPropagation();
            e.preventDefault();
            set(inEmergency ? emergency.release : emergency.value, true);
          }}
        >
          <span className="lever-eb-cap" />
          <span className="lever-eb-text">{emergency.label}</span>
        </button>
      )}
      <svg
        ref={svg}
        className="lever-quadrant"
        viewBox={`0 0 ${W} ${H}`}
        role="slider"
        aria-label={def.label}
        aria-valuemin={stops[n - 1].value}
        aria-valuemax={stops[0].value}
        aria-valuenow={shown}
        aria-valuetext={inEmergency ? emergency?.label : stops[index]?.label}
        onPointerDown={(e) => {
          e.stopPropagation();
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = e.pointerId;
          pick(e.clientY);
        }}
        onPointerMove={(e) => {
          if (drag.current !== e.pointerId) return;
          pick(e.clientY);
        }}
        onPointerUp={(e) => {
          if (drag.current === e.pointerId) drag.current = null;
        }}
        onPointerCancel={() => {
          drag.current = null;
        }}
      >
        <defs>
          <linearGradient id="lv-plate" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#5d646d" />
            <stop offset="0.45" stopColor="#3b4148" />
            <stop offset="1" stopColor="#24292f" />
          </linearGradient>
          <linearGradient id="lv-grip" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#3a3d42" />
            <stop offset="0.5" stopColor="#121315" />
            <stop offset="1" stopColor="#050506" />
          </linearGradient>
          <linearGradient id="lv-chrome" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#6a7078" />
            <stop offset="0.5" stopColor="#eef1f4" />
            <stop offset="1" stopColor="#6a7078" />
          </linearGradient>
        </defs>
        {/* The plate, with its four screws. */}
        <rect x="2" y="2" width={W - 4} height={H - 4} rx="12" fill="url(#lv-plate)" stroke="rgba(255,255,255,0.18)" />
        {[
          [12, 12],
          [W - 12, 12],
          [12, H - 12],
          [W - 12, H - 12],
        ].map(([x, y]) => (
          <g key={`${x}-${y}`}>
            <circle cx={x} cy={y} r="3.6" fill="#8d949c" stroke="#1d2126" strokeWidth="0.8" />
            <line x1={x - 2.4} y1={y} x2={x + 2.4} y2={y} stroke="#2a2f35" strokeWidth="1" />
          </g>
        ))}
        <text x={W / 2} y="19" textAnchor="middle" className="lever-plate-title">
          {def.label}
        </text>
        {/* The slot, the power and brake sectors coloured beside it, the notch marks and labels. */}
        <rect x={SLOT_X - 5} y={TOP - 8} width="10" height={BOTTOM - TOP + 16} rx="5" fill="#0b0d0f" />
        {sector(stops, "power", TONE.power)}
        {sector(stops, "brake", TONE.brake)}
        {stops.map((s, i) => {
          const y = yOf(i, n);
          const on = i === index && !inEmergency;
          const neutral = s.tone === "neutral";
          return (
            <g key={s.value}>
              <line x1={SLOT_X - 22} y1={y} x2={SLOT_X - 9} y2={y} stroke={neutral ? "#fff" : "rgba(255,255,255,0.5)"} strokeWidth={neutral ? 2.2 : 1.2} />
              <text x={SLOT_X - 40} y={y + 4} textAnchor="middle" className={`lever-mark${on ? " on" : ""}`} fill={on ? TONE[s.tone] : "rgba(255,255,255,0.75)"}>
                {s.label}
              </text>
            </g>
          );
        })}
        {/* The handle: a chrome stem in the slot and a wide black T-grip across it, its zone colour on the end. */}
        <g className="lever-handle-g" transform={`translate(0 ${hy})`}>
          <rect x={SLOT_X - 4} y="-12" width="8" height="24" rx="3" fill="url(#lv-chrome)" />
          <rect x={SLOT_X - 33} y="-12" width="62" height="24" rx="11" fill="rgba(0,0,0,0.45)" transform="translate(2 3)" />
          <rect x={SLOT_X - 33} y="-12" width="62" height="24" rx="11" fill="url(#lv-grip)" stroke={TONE[tone]} strokeWidth="2" />
          {[-14, -7, 0, 7, 14].map((dx) => (
            <line key={dx} x1={SLOT_X - 2 + dx} y1="-7" x2={SLOT_X - 2 + dx} y2="7" stroke="rgba(255,255,255,0.12)" strokeWidth="2" strokeLinecap="round" />
          ))}
          <rect x={SLOT_X - 31} y="-9" width="6" height="18" rx="3" fill={TONE[tone]} opacity="0.9" />
          <rect x={SLOT_X - 30} y="-9" width="56" height="5" rx="2.5" fill="rgba(255,255,255,0.14)" />
        </g>
      </svg>
    </div>
  );
}

/** The coloured band beside the notches of one kind (power or brake). */
function sector(stops: LeverDef["stops"], tone: string, color: string) {
  const n = stops.length;
  const idx = stops.map((s, i) => (s.tone === tone ? i : -1)).filter((i) => i >= 0);
  if (!idx.length) return null;
  const y0 = yOf(idx[0], n) - 6;
  const y1 = yOf(idx[idx.length - 1], n) + 6;
  return <rect x={SLOT_X + 9} y={y0} width="3" height={y1 - y0} rx="1.5" fill={color} opacity="0.6" />;
}
