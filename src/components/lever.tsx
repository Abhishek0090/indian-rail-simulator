"use client";

import { useEffect, useRef, useState } from "react";
import type { LeverDef } from "../games/shared/types";

// The quadrant, in SVG units: the arm pivots at (PX, PY) and its knob runs along an arc of radius R, from the
// top notch (full power) round to the bottom one (full service brake).
const W = 140;
const H = 212;
const PX = 114;
const PY = 112;
const R = 70;
const SPAN = 55;

const angleOf = (i: number, n: number) => ((-SPAN + (2 * SPAN * i) / Math.max(1, n - 1)) * Math.PI) / 180;
const pointAt = (a: number, r: number) => ({ x: PX - r * Math.cos(a), y: PY + r * Math.sin(a) });

const TONE: Record<string, string> = { power: "#3ddc84", neutral: "#ffffff", brake: "#ffb020", emergency: "#ff4d4d" };

/**
 * The driver's controller on screen, drawn like the real one: a steel quadrant plate with the notches engraved
 * round an arc, and a pivoted arm with a black ball knob. Drag the knob (finger or mouse) from full power at the
 * top through the N gate to the brake steps; it clicks into each notch, with a short buzz on phones. The
 * emergency brake is its own red mushroom button above, as in a cab: push to apply, push again to release.
 */
export function Lever({ def, value, onSet }: { def: LeverDef; value: number; onSet: (v: number) => void }) {
  const svg = useRef<SVGSVGElement | null>(null);
  const drag = useRef<number | null>(null);
  const [shown, setShown] = useState(value);
  // While not dragging, the arm follows the train (keys, Kavach, the end of a duty).
  useEffect(() => {
    if (drag.current === null) setShown(value);
  }, [value]);

  const stops = def.stops;
  const n = stops.length;
  const emergency = def.emergency;
  const inEmergency = !!emergency && shown === emergency.value;
  // In emergency the arm rests at the last brake notch.
  const found = stops.findIndex((s) => s.value === shown);
  const index = found >= 0 ? found : inEmergency ? n - 1 : 0;
  const arm = angleOf(index, n);
  const knob = pointAt(arm, R);

  const set = (v: number, strong = false) => {
    if (v === shown) return;
    setShown(v);
    onSet(v);
    navigator.vibrate?.(strong ? 40 : 8);
  };
  const pick = (clientX: number, clientY: number) => {
    const box = svg.current?.getBoundingClientRect();
    if (!box) return;
    const x = ((clientX - box.left) / box.width) * W;
    const y = ((clientY - box.top) / box.height) * H;
    const a = Math.atan2(y - PY, PX - x);
    const u = (a * 180) / Math.PI;
    const i = Math.round(((u + SPAN) / (2 * SPAN)) * (n - 1));
    set(stops[Math.max(0, Math.min(n - 1, i))].value);
  };

  return (
    <div className="lever" onPointerDown={(e) => e.stopPropagation()}>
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
          pick(e.clientX, e.clientY);
        }}
        onPointerMove={(e) => {
          if (drag.current !== e.pointerId) return;
          pick(e.clientX, e.clientY);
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
          <linearGradient id="lv-arm" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#f2f4f6" />
            <stop offset="0.5" stopColor="#9aa2ab" />
            <stop offset="1" stopColor="#5f666e" />
          </linearGradient>
          <radialGradient id="lv-knob" cx="0.35" cy="0.3" r="0.75">
            <stop offset="0" stopColor="#6b6f75" />
            <stop offset="0.35" stopColor="#1d1f22" />
            <stop offset="1" stopColor="#050506" />
          </radialGradient>
          <radialGradient id="lv-hub" cx="0.4" cy="0.35" r="0.7">
            <stop offset="0" stopColor="#c9ced4" />
            <stop offset="1" stopColor="#3b4047" />
          </radialGradient>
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
        <text x={W / 2} y="17" textAnchor="middle" className="lever-plate-title">
          {def.label}
        </text>
        {/* The gate: a dark slot along the arc, the power and brake sectors coloured beside it. */}
        <path d={arcPath(R, -SPAN, SPAN)} stroke="#0b0d0f" strokeWidth="9" fill="none" strokeLinecap="round" />
        {sector(stops, "power", R + 8, TONE.power)}
        {sector(stops, "brake", R + 8, TONE.brake)}
        {stops.map((s, i) => {
          const a = angleOf(i, n);
          const p1 = pointAt(a, R + 4);
          const p2 = pointAt(a, R + (s.tone === "neutral" ? 14 : 10));
          const lp = pointAt(a, R + 21);
          const on = i === index && !inEmergency;
          return (
            <g key={s.value}>
              <line x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} stroke={s.tone === "neutral" ? "#fff" : "rgba(255,255,255,0.55)"} strokeWidth={s.tone === "neutral" ? 2.2 : 1.2} />
              <text x={lp.x} y={lp.y + 3.5} textAnchor="middle" className={`lever-mark${on ? " on" : ""}`} fill={on ? TONE[s.tone] : "rgba(255,255,255,0.72)"}>
                {s.label}
              </text>
            </g>
          );
        })}
        {/* The arm: a steel bar from the hub to the knob, its shadow under it. */}
        <line x1={PX + 2} y1={PY + 3} x2={knob.x + 2} y2={knob.y + 3} stroke="rgba(0,0,0,0.45)" strokeWidth="8" strokeLinecap="round" />
        <g transform={`rotate(${(-arm * 180) / Math.PI} ${PX} ${PY})`} className="lever-arm">
          <rect x={PX - R} y={PY - 3.5} width={R} height="7" rx="3.5" fill="url(#lv-arm)" />
        </g>
        <circle cx={PX} cy={PY} r="11" fill="url(#lv-hub)" stroke="#16191d" strokeWidth="1.2" />
        <circle cx={PX} cy={PY} r="3" fill="#1d2126" />
        <g className="lever-knob">
          <circle cx={knob.x + 1.5} cy={knob.y + 2.5} r="13" fill="rgba(0,0,0,0.4)" />
          <circle cx={knob.x} cy={knob.y} r="13" fill="url(#lv-knob)" stroke={inEmergency ? TONE.emergency : TONE[stops[index]?.tone ?? "neutral"]} strokeWidth="2" />
          <ellipse cx={knob.x - 4} cy={knob.y - 5} rx="4.5" ry="2.6" fill="rgba(255,255,255,0.35)" />
        </g>
      </svg>
    </div>
  );
}

/** An arc round the pivot between two angles (degrees). */
function arcPath(r: number, from: number, to: number) {
  const a = pointAt((from * Math.PI) / 180, r);
  const b = pointAt((to * Math.PI) / 180, r);
  return `M ${a.x} ${a.y} A ${r} ${r} 0 0 0 ${b.x} ${b.y}`;
}

/** The coloured band beside the notches of one kind (power or brake). */
function sector(stops: LeverDef["stops"], tone: string, r: number, color: string) {
  const n = stops.length;
  const idx = stops.map((s, i) => (s.tone === tone ? i : -1)).filter((i) => i >= 0);
  if (!idx.length) return null;
  const from = (-SPAN + (2 * SPAN * idx[0]) / (n - 1)) - 3;
  const to = (-SPAN + (2 * SPAN * idx[idx.length - 1]) / (n - 1)) + 3;
  return <path d={arcPath(r, from, to)} stroke={color} strokeOpacity="0.55" strokeWidth="2.5" fill="none" strokeLinecap="round" />;
}
