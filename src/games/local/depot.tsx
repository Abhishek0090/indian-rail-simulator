import { useState } from "react";

import {
  coachLiveryPref,
  COACH_LIVERIES,
  countsPref,
  CUSTOM_LOCOS,
  decodeCounts,
  encodeCounts,
  locoLiveryPref,
  locoPref,
  presetPref,
  routePref,
  selectedRake,
  servicePref,
  VB_PRESET,
} from "./progress";
import { ROUTES } from "./routes";
import { coachLabels, COACHES, type CoachId, isFreight, type LocoId, LOCOS, MAX_COACHES, MAX_WAGONS, PRESETS, type Rake, rakeLen, rakeMass, rakeMaxKmh } from "./trains";
import { Facts, RakeStrip } from "./yard";

/**
 * The depot: pick a ready-made train, or build your own with a proper engine and coach selection. Each engine and
 * coach is drawn side-on in its livery with its real figures; the 3D showroom beside the panel shows the train.
 */

// ---- paint --------------------------------------------------------------------------------------

interface Paint {
  body: string;
  band: string;
  roof: string;
}

/** Livery colours for the drawings, by engine and livery id. */
function locoPaint(id: LocoId, livery: string): Paint {
  if (id === "t18") return livery === "saffron" ? { body: "#f28c28", band: "#3d434c", roof: "#5a6069" } : { body: "#f1f3f6", band: "#1f4fa8", roof: "#9aa3ad" };
  switch (livery) {
    case "blue":
      return { body: "#1d4f9b", band: "#f1efe8", roof: "#8f979f" };
    case "white":
      // White with a red band (the WAP-7's new livery, and the WAP-5's).
      return { body: "#eceee9", band: "#d32f2f", roof: "#8f979f" };
    case "prima":
      return { body: "#30394a", band: "#e3b23c", roof: "#6c737c" };
    case "brown":
      return { body: "#5a2a1e", band: "#e7c23a", roof: "#6c737c" };
    default:
      return { body: "#b51f2a", band: "#efe3c6", roof: "#8f979f" };
  }
}

function coachPaint(livery: string): Paint {
  if (livery === "icf") return { body: "#203a7c", band: "#2c4c94", roof: "#6d747c" };
  if (livery === "blue") return { body: "#2a5aa8", band: "#c9ced4", roof: "#8f979f" };
  return { body: "#a3202b", band: "#c9ced4", roof: "#8f979f" };
}

/** Wheel arrangement and look, by engine. */
const SHAPE: Record<LocoId, { kind: "raked" | "aero" | "flat" | "twin" | "alco" | "emd1" | "emd2" | "t18" | "emu"; axles: 2 | 3; wheels: string }> = {
  wap7: { kind: "raked", axles: 3, wheels: "Co-Co" },
  wag9: { kind: "raked", axles: 3, wheels: "Co-Co" },
  wap5: { kind: "aero", axles: 2, wheels: "Bo-Bo" },
  wap4: { kind: "flat", axles: 3, wheels: "Co-Co" },
  wag7: { kind: "flat", axles: 3, wheels: "Co-Co" },
  wag12: { kind: "twin", axles: 2, wheels: "Bo-Bo + Bo-Bo" },
  wdm3a: { kind: "alco", axles: 3, wheels: "Co-Co" },
  wdp4d: { kind: "emd2", axles: 3, wheels: "Co-Co" },
  wdg4: { kind: "emd1", axles: 3, wheels: "Co-Co" },
  t18: { kind: "t18", axles: 2, wheels: "16-car trainset" },
  emu: { kind: "emu", axles: 2, wheels: "12-car EMU" },
};

// ---- drawings -----------------------------------------------------------------------------------

function Bogie({ x, axles, y = 62 }: { x: number; axles: 2 | 3; y?: number }) {
  const span = axles === 3 ? 44 : 30;
  return (
    <g>
      <rect x={x - span / 2 - 3} y={y - 6} width={span + 6} height={7} rx={2} fill="#2b2f35" />
      {Array.from({ length: axles }, (_, i) => (
        <circle key={i} cx={x - span / 2 + 6 + (i * (span - 12)) / (axles - 1)} cy={y + 3} r={6} fill="#1a1c20" stroke="#55595f" strokeWidth={1.5} />
      ))}
    </g>
  );
}

function Pantograph({ x, up }: { x: number; up: boolean }) {
  return up ? (
    <polyline points={`${x - 9},20 ${x},9 ${x - 6},5 ${x + 9},5`} fill="none" stroke="#2b2f35" strokeWidth={1.6} strokeLinejoin="round" />
  ) : (
    <polyline points={`${x - 10},20 ${x + 8},17`} fill="none" stroke="#2b2f35" strokeWidth={1.6} />
  );
}

/** An engine side-on, about 240 x 80. */
export function LocoArt({ id, livery, className }: { id: LocoId; livery: string; className?: string }) {
  const p = locoPaint(id, livery);
  const s = SHAPE[id];
  const window = "#1b2633";
  const body = (() => {
    switch (s.kind) {
      case "aero":
        return (
          <>
            <path d="M8 58 L8 46 Q14 24 44 22 L196 22 Q226 24 232 46 L232 58 Z" fill={p.body} />
            <path d="M12 44 Q18 30 40 28 L52 28 L52 40 L14 44 Z" fill={window} />
            <path d="M228 44 Q222 30 200 28 L188 28 L188 40 L226 44 Z" fill={window} />
          </>
        );
      case "flat":
        return (
          <>
            <rect x={10} y={22} width={220} height={36} rx={3} fill={p.body} />
            <rect x={14} y={27} width={20} height={10} rx={1} fill={window} />
            <rect x={206} y={27} width={20} height={10} rx={1} fill={window} />
          </>
        );
      case "twin":
        return (
          <>
            <path d="M8 58 L8 30 L16 22 L117 22 L117 58 Z" fill={p.body} />
            <path d="M123 58 L123 22 L224 22 L232 30 L232 58 Z" fill={p.body} />
            <path d="M11 30 L17 25 L30 25 L30 36 L11 36 Z" fill={window} />
            <path d="M229 30 L223 25 L210 25 L210 36 L229 36 Z" fill={window} />
          </>
        );
      case "alco":
        return (
          <>
            <rect x={10} y={32} width={34} height={26} rx={2} fill={p.body} />
            <rect x={44} y={18} width={30} height={40} rx={2} fill={p.body} />
            <rect x={74} y={28} width={156} height={30} rx={2} fill={p.body} />
            <rect x={48} y={23} width={10} height={10} rx={1} fill={window} />
            <rect x={60} y={23} width={10} height={10} rx={1} fill={window} />
            <rect x={150} y={22} width={8} height={7} fill="#2b2f35" />
            {Array.from({ length: 9 }, (_, i) => (
              <rect key={i} x={86 + i * 14} y={33} width={8} height={10} fill="rgba(0,0,0,0.25)" />
            ))}
          </>
        );
      case "emd1":
      case "emd2":
        return (
          <>
            <rect x={10} y={20} width={34} height={38} rx={3} fill={p.body} />
            <rect x={44} y={28} width={s.kind === "emd2" ? 152 : 186} height={30} rx={2} fill={p.body} />
            {s.kind === "emd2" && <rect x={196} y={20} width={34} height={38} rx={3} fill={p.body} />}
            <rect x={14} y={25} width={12} height={10} rx={1} fill={window} />
            <rect x={28} y={25} width={12} height={10} rx={1} fill={window} />
            {s.kind === "emd2" && (
              <>
                <rect x={200} y={25} width={12} height={10} rx={1} fill={window} />
                <rect x={214} y={25} width={12} height={10} rx={1} fill={window} />
              </>
            )}
            <rect x={120} y={22} width={18} height={6} fill="#2b2f35" />
            {Array.from({ length: 8 }, (_, i) => (
              <rect key={i} x={56 + i * 16} y={33} width={10} height={10} fill="rgba(0,0,0,0.25)" />
            ))}
          </>
        );
      case "t18":
        return (
          <>
            <path d="M4 58 L4 50 Q10 26 60 22 L236 22 L236 58 Z" fill={p.body} />
            <path d="M10 44 Q20 30 56 27 L60 27 L60 38 L12 44 Z" fill={window} />
            <rect x={70} y={28} width={160} height={10} rx={2} fill={window} opacity={0.85} />
            <rect x={4} y={46} width={232} height={4} fill={p.band} />
          </>
        );
      case "emu":
        return <rect x={6} y={20} width={228} height={38} rx={4} fill={p.body} />;
      default:
        // Raked: the WAP-7 / WAG-9 cab ends lean back.
        return (
          <>
            <path d="M8 58 L8 34 L18 22 L222 22 L232 34 L232 58 Z" fill={p.body} />
            <path d="M11 34 L19 25 L34 25 L34 37 L11 37 Z" fill={window} />
            <path d="M229 34 L221 25 L206 25 L206 37 L229 37 Z" fill={window} />
            {Array.from({ length: 6 }, (_, i) => (
              <rect key={i} x={70 + i * 18} y={27} width={10} height={9} fill="rgba(0,0,0,0.22)" />
            ))}
          </>
        );
    }
  })();
  const electric = LOCOS[id].kind === "electric";
  const bogies = s.kind === "twin" ? [36, 90, 150, 204] : s.kind === "t18" ? [52, 206] : [52, 188];
  return (
    <svg className={className} viewBox="0 0 240 78" role="img" aria-label={`${LOCOS[id].cls} in ${LOCOS[id].liveries.find((l) => l.id === livery)?.name ?? livery}`}>
      <rect x={0} y={72} width={240} height={3} fill="#5d6168" />
      {electric && (
        <>
          <rect x={40} y={18} width={160} height={4} rx={2} fill={p.roof} />
          <Pantograph x={s.kind === "twin" ? 62 : 64} up />
          <Pantograph x={s.kind === "twin" ? 178 : 176} up={false} />
        </>
      )}
      {body}
      {s.kind !== "t18" && s.kind !== "emu" && <rect x={10} y={46} width={220} height={4} fill={p.band} />}
      <rect x={10} y={54} width={220} height={4} fill="rgba(0,0,0,0.3)" />
      {bogies.map((x) => (
        <Bogie key={x} x={x} axles={s.axles} />
      ))}
    </svg>
  );
}

/** A coach side-on, about 120 x 46. */
export function CoachArt({ id, livery, className }: { id: CoachId; livery: string; className?: string }) {
  const p = coachPaint(livery);
  const window = "#1b2633";
  if (id === "bcn") {
    return (
      <svg className={className} viewBox="0 0 120 46" role="img" aria-label="Covered wagon">
        <rect x={0} y={42} width={120} height={2} fill="#5d6168" />
        <rect x={4} y={8} width={112} height={26} rx={1} fill="#6b3a2a" />
        {Array.from({ length: 10 }, (_, i) => (
          <rect key={i} x={8 + i * 11} y={8} width={2} height={26} fill="rgba(0,0,0,0.25)" />
        ))}
        <rect x={50} y={12} width={20} height={20} fill="rgba(0,0,0,0.18)" />
        <Bogie x={24} axles={2} y={38} />
        <Bogie x={96} axles={2} y={38} />
      </svg>
    );
  }
  const dd = id === "dd";
  const ac = COACHES.find((c) => c.id === id)?.ac;
  const top = dd ? 4 : 8;
  return (
    <svg className={className} viewBox="0 0 120 46" role="img" aria-label={COACHES.find((c) => c.id === id)?.name}>
      <rect x={0} y={42} width={120} height={2} fill="#5d6168" />
      <rect x={4} y={top} width={112} height={34 - top} rx={4} fill={p.body} />
      <rect x={4} y={top} width={112} height={3} rx={1.5} fill={p.roof} />
      {/* Doors at both ends. */}
      <rect x={8} y={top + 6} width={7} height={34 - top - 9} rx={1} fill="rgba(0,0,0,0.25)" />
      <rect x={105} y={top + 6} width={7} height={34 - top - 9} rx={1} fill="rgba(0,0,0,0.25)" />
      {id === "eog" ? (
        <>
          <rect x={20} y={13} width={8} height={6} fill={window} />
          <rect x={34} y={12} width={30} height={14} fill="rgba(0,0,0,0.3)" />
          {Array.from({ length: 5 }, (_, i) => (
            <rect key={i} x={36 + i * 6} y={13} width={2} height={12} fill="rgba(255,255,255,0.25)" />
          ))}
          <rect x={72} y={12} width={12} height={20} fill="rgba(0,0,0,0.25)" />
          <rect x={90} y={13} width={8} height={6} fill={window} />
        </>
      ) : ac ? (
        <>
          <rect x={18} y={top + 6} width={84} height={dd ? 8 : 10} rx={1.5} fill={window} opacity={0.9} />
          {dd && <rect x={18} y={top + 18} width={84} height={8} rx={1.5} fill={window} opacity={0.9} />}
          <rect x={4} y={dd ? 33 : 29} width={112} height={2} fill={p.band} />
        </>
      ) : (
        Array.from({ length: id === "gs" ? 9 : 8 }, (_, i) => (
          <g key={i}>
            <rect x={19 + i * (id === "gs" ? 9.4 : 10.6)} y={13} width={6} height={8} fill={window} />
            <rect x={19 + i * (id === "gs" ? 9.4 : 10.6)} y={16} width={6} height={1} fill="rgba(255,255,255,0.35)" />
          </g>
        ))
      )}
      <Bogie x={24} axles={2} y={38} />
      <Bogie x={96} axles={2} y={38} />
    </svg>
  );
}

// ---- pickers ------------------------------------------------------------------------------------

const hp = (kw: number) => `${(Math.round((kw * 1.341) / 10) * 10).toLocaleString()} hp`;


/** Traction label and accent colour of a ready-made train. */
function tractionOf(rake: Rake) {
  if (rake.loco === "t18") return { label: "Vande Bharat · trainset", accent: "#4ea1ff" };
  if (isFreight(rake)) return { label: "Freight", accent: "#c9894a" };
  if (LOCOS[rake.loco].kind === "diesel") return { label: "Diesel · passenger", accent: "#ffb020" };
  return { label: "Electric · passenger", accent: "#2ec4b6" };
}

/** The train's colours as a slim strip: the engine (body and band), then its coaches or wagons. */
function liveryStrip(rake: Rake) {
  const loco = locoPaint(rake.loco, rake.locoLivery);
  if (rake.loco === "t18") return `linear-gradient(90deg, ${loco.body} 0 70%, ${loco.band} 70% 76%, ${loco.body} 76% 100%)`;
  const tail = isFreight(rake) ? "#6b3a26" : coachPaint(rake.livery).body;
  return `linear-gradient(90deg, ${loco.body} 0 20%, ${loco.band} 20% 24%, #0b0f16 24% 25%, ${tail} 25% 100%)`;
}

/**
 * The ready-made trains as cards: the train's colours as a slim strip, its traction, name, make-up, and its top
 * speed, weight and length. compact: for the Play step (no description).
 */
export function PresetCards({ compact = false, onPick }: { compact?: boolean; onPick?: (i: number) => void }) {
  const preset = Math.round(presetPref.useValue());
  return (
    <div className={compact ? "tc-grid compact" : "tc-grid"} role="radiogroup" aria-label="Ready-made trains">
      {PRESETS.map((p, i) => {
        const loco = LOCOS[p.rake.loco];
        const t = tractionOf(p.rake);
        const vb = p.rake.loco === "t18";
        // The engine class is on the make-up line: the name drops its bracket.
        const name = p.name.replace(/\s*\([^)]*\)\s*$/, "");
        const makeUp = vb ? "16-car trainset" : `${loco.cls} + ${p.rake.coaches.length} ${isFreight(p.rake) ? "wagons" : "coaches"}`;
        const on = preset === i;
        return (
          <button
            key={p.id}
            type="button"
            role="radio"
            aria-checked={on}
            className={on ? "tc on" : "tc"}
            style={{ "--tc-accent": t.accent } as React.CSSProperties}
            onClick={() => (onPick ? onPick(i) : presetPref.set(i))}
          >
            <span className="tc-livery" style={{ background: liveryStrip(p.rake) }} aria-hidden="true" />
            <span className="tc-kind">{t.label}</span>
            <b className="tc-name">{name}</b>
            <span className="tc-make">{makeUp}</span>
            {!compact && <small className="tc-desc">{p.desc}</small>}
            <span className="tc-specs">
              <span>
                <em>{rakeMaxKmh(p.rake)}</em> km/h
              </span>
              {!vb && (
                <span>
                  <em>{Math.round(rakeMass(p.rake)).toLocaleString()}</em> t
                </span>
              )}
              <span>
                <em>{Math.round(rakeLen(p.rake))}</em> m
              </span>
            </span>
            {on && (
              <span className="tc-check" aria-hidden="true">
                <svg viewBox="0 0 16 16" width="12" height="12">
                  <path d="M3 8.5l3 3 7-7" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/** Garage sections. */
type DepotTab = "ready" | "engine" | "coaches" | "route";

/**
 * The Garage, full screen: a ready-made train, or your own engine, liveries and coaches, and the route and service.
 * On the right, over the live 3D showroom, your train as it stands with the button to drive it.
 */
export function Depot({ onDrive, busy }: { onDrive: () => void; busy: boolean }) {
  const routeIdx = Math.max(0, Math.min(ROUTES.length - 1, Math.round(routePref.useValue())));
  const route = ROUTES[routeIdx];
  const preset = Math.round(presetPref.useValue());
  const counts = decodeCounts(countsPref.useValue());
  locoPref.useValue();
  locoLiveryPref.useValue();
  coachLiveryPref.useValue();
  const pick = Math.round(servicePref.useValue());
  const rake = selectedRake(route);
  const custom = preset < 0 || preset >= PRESETS.length;
  const [tab, setTab] = useState<DepotTab>(route.emu ? "route" : custom ? "coaches" : "ready");
  const total = COACHES.reduce((n, c) => n + (c.id === "bcn" ? 0 : (counts[c.id] ?? 0)), 0);
  const wagons = counts.bcn ?? 0;
  const trainIdx = Math.max(0, Math.min(route.trains.length, pick));

  // A Vande Bharat service runs the Vande Bharat set; other trains need an engine.
  const pickPreset = (i: number) => {
    presetPref.set(i);
    const vb = route.trains.findIndex((t) => t.vb);
    if (i === VB_PRESET && vb >= 0) servicePref.set(vb);
    else if (i !== VB_PRESET && route.trains[trainIdx]?.vb) servicePref.set(Math.max(0, route.trains.findIndex((t) => !t.vb)));
  };
  const pickTrain = (j: number) => {
    servicePref.set(j);
    if (route.trains[j]?.vb) presetPref.set(VB_PRESET);
    else if (preset === VB_PRESET) presetPref.set(0);
  };
  /** Editing a ready-made train: its engine, liveries and coaches become your own build first. */
  const customise = () => {
    if (custom) return;
    const li = CUSTOM_LOCOS.indexOf(rake.loco);
    locoPref.set(Math.max(0, li));
    locoLiveryPref.set(Math.max(0, LOCOS[rake.loco].liveries.findIndex((l) => l.id === rake.locoLivery)));
    coachLiveryPref.set(Math.max(0, COACH_LIVERIES.findIndex((l) => l.id === rake.livery)));
    const c: Partial<Record<CoachId, number>> = {};
    for (const id of rake.coaches) c[id] = (c[id] ?? 0) + 1;
    countsPref.set(encodeCounts(c));
    presetPref.set(PRESETS.length);
  };
  const pickLoco = (i: number) => {
    customise();
    locoPref.set(i);
    locoLiveryPref.set(0);
  };
  const setCount = (id: CoachId, d: number) => {
    customise();
    const now = decodeCounts(countsPref.get());
    const cap = id === "eog" ? 2 : id === "pc" ? 1 : id === "bcn" ? MAX_WAGONS : 15;
    const next = { ...now, [id]: Math.max(0, Math.min(cap, (now[id] ?? 0) + d)) };
    const sum = COACHES.reduce((n, c) => n + (c.id === "bcn" ? 0 : (next[c.id] ?? 0)), 0);
    if (sum > MAX_COACHES || (sum < 1 && !(next.bcn ?? 0))) return;
    countsPref.set(encodeCounts(next));
  };

  const spec = LOCOS[rake.loco];
  const fixed = rake.loco === "t18";
  const tabs: [DepotTab, string][] = route.emu
    ? [["route", "Route"]]
    : [
        ["ready", "Ready-made"],
        ["engine", "Engine"],
        ["coaches", "Coaches"],
        ["route", "Route"],
      ];
  const service = route.emu ? route.services[pick === 1 ? 1 : 0] : trainIdx < route.trains.length ? `${route.trains[trainIdx].no} ${route.trains[trainIdx].en}` : "Passenger (all stops)";
  const ends = `${route.stations[0].en} → ${route.stations[route.stations.length - 1].en}`;

  return (
    <>
      <div className="dp dp-main">
        <div className="gx-seg dp-tabs" role="tablist" aria-label="Garage">
          {tabs.map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? "on" : ""} onClick={() => setTab(id)}>
              {label}
            </button>
          ))}
        </div>

        {tab === "ready" && (
          <>
            <p className="dp-note">A train as Indian Railways runs it. Change anything in Engine or Coaches and it becomes your own build.</p>
            <PresetCards onPick={pickPreset} />
          </>
        )}

        {tab === "engine" && (
          <>
            <div className="dp-detail">
              <LocoArt id={rake.loco} livery={rake.locoLivery} className="dp-art big" />
              <div>
                <b>{spec.name}</b>
                <p>{spec.desc}</p>
                <dl className="dp-specs">
                  <dt>Power</dt>
                  <dd>
                    {hp(spec.power)} ({spec.power.toLocaleString()} kW)
                  </dd>
                  <dt>Tractive effort</dt>
                  <dd>{spec.te} kN at start</dd>
                  <dt>Top speed</dt>
                  <dd>{spec.maxKmh} km/h</dd>
                  {spec.mass > 0 && (
                    <>
                      <dt>Weight</dt>
                      <dd>{spec.mass} t</dd>
                    </>
                  )}
                  <dt>Length</dt>
                  <dd>{spec.len} m</dd>
                  <dt>Wheels</dt>
                  <dd>{SHAPE[rake.loco].wheels}</dd>
                </dl>
                <div className="dp-swatches" role="radiogroup" aria-label="Engine livery">
                  {spec.liveries.map((l, i) => {
                    const p = locoPaint(rake.loco, l.id);
                    return (
                      <button
                        key={l.id}
                        type="button"
                        role="radio"
                        aria-checked={rake.locoLivery === l.id}
                        className={rake.locoLivery === l.id ? "on" : ""}
                        onClick={() => {
                          customise();
                          locoLiveryPref.set(i);
                        }}
                      >
                        <i style={{ background: `linear-gradient(180deg, ${p.body} 60%, ${p.band} 60%)` }} />
                        {l.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
            <h3 className="dp-h">
              Pick an engine <small>{CUSTOM_LOCOS.length} classes</small>
            </h3>
            <div className="dp-locos" role="radiogroup" aria-label="Engine">
              {CUSTOM_LOCOS.map((id, i) => {
                const l = LOCOS[id];
                const on = rake.loco === id;
                return (
                  <button key={id} type="button" role="radio" aria-checked={on} className={on ? "dp-card on" : "dp-card"} onClick={() => pickLoco(i)}>
                    <LocoArt id={id} livery={on ? rake.locoLivery : l.liveries[0].id} className="dp-art" />
                    <span className="dp-title">
                      <b>{l.cls}</b>
                      <em>{l.kind === "diesel" ? "Diesel" : l.kind === "trainset" ? "Trainset" : "Electric"}</em>
                    </span>
                    <span className="dp-stats">
                      <span>{hp(l.power)}</span>
                      <span>{l.maxKmh} km/h</span>
                      {l.mass > 0 && <span>{l.mass} t</span>}
                      <span>{SHAPE[id].wheels}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </>
        )}

        {tab === "coaches" &&
          (fixed ? (
            <p className="dp-note">The Vande Bharat is a fixed 16-car set: there are no coaches to attach. Pick another engine in Engine to build a rake.</p>
          ) : (
            <>
              <h3 className="dp-h">
                Your consist <small>{isFreight(rake) ? `${wagons} of ${MAX_WAGONS} wagons` : `${total} of ${MAX_COACHES} coaches`} • tap a coach to detach it</small>
              </h3>
              <div className="dp-consist" aria-label="The train as coupled">
                <span className="dp-veh loco">
                  <LocoArt id={rake.loco} livery={rake.locoLivery} />
                  <small>{spec.cls}</small>
                </span>
                {rake.coaches.map((id, i) => (
                  <button key={i} type="button" className="dp-veh" title={`Detach this ${COACHES.find((c) => c.id === id)?.name}`} onClick={() => setCount(id, -1)}>
                    <CoachArt id={id} livery={rake.livery} />
                    <small>{coachLabels(rake.coaches)[i]}</small>
                    <i aria-hidden="true">×</i>
                  </button>
                ))}
              </div>
              <h3 className="dp-h">
                Coach livery <small>{COACH_LIVERIES.find((l) => l.id === rake.livery)?.name}</small>
              </h3>
              <div className="dp-swatches" role="radiogroup" aria-label="Coach livery">
                {COACH_LIVERIES.map((l, i) => {
                  const p = coachPaint(l.id);
                  return (
                    <button
                      key={l.id}
                      type="button"
                      role="radio"
                      aria-checked={rake.livery === l.id}
                      className={rake.livery === l.id ? "on" : ""}
                      onClick={() => {
                        customise();
                        coachLiveryPref.set(i);
                      }}
                    >
                      <i style={{ background: `linear-gradient(180deg, ${p.body} 65%, ${p.band} 65%)` }} />
                      {l.name}
                    </button>
                  );
                })}
              </div>
              <h3 className="dp-h">
                Attach coaches <small>Coupled in Indian Railways order: power car, general, sleeper, AC, pantry</small>
              </h3>
              {wagons > 0 && <p className="dp-note">With wagons attached this is a freight train: the passenger coaches stay in the yard.</p>}
              <div className="dp-coaches">
                {COACHES.map((c) => {
                  const n = counts[c.id] ?? 0;
                  const shown = custom ? n : rake.coaches.filter((x) => x === c.id).length;
                  const what = c.id === "eog" ? "Generator and guard's van" : c.id === "bcn" ? "About 80 t loaded" : c.id === "pc" ? "Kitchen" : `${c.seats} ${c.id === "sl" || c.id === "3a" ? "berths" : "seats"}`;
                  return (
                    <div key={c.id} className={shown ? "dp-coach on" : "dp-coach"}>
                      <CoachArt id={c.id} livery={rake.livery} className="dp-art" />
                      <span className="dp-title">
                        <b>
                          {c.code} <span>{c.name}</span>
                        </b>
                        <small>
                          {what}
                          {c.ac && <em>AC</em>}
                        </small>
                      </span>
                      <span className="yd-step">
                        <button type="button" aria-label={`Detach a ${c.name}`} onClick={() => setCount(c.id, c.id === "bcn" ? -5 : -1)}>
                          −
                        </button>
                        <output>{shown}</output>
                        <button type="button" aria-label={`Attach a ${c.name}`} onClick={() => setCount(c.id, c.id === "bcn" ? 5 : 1)}>
                          +
                        </button>
                      </span>
                    </div>
                  );
                })}
              </div>
            </>
          ))}

        {tab === "route" && (
          <>
            <h3 className="dp-h">
              Line <small>{ROUTES.length} routes</small>
            </h3>
            <div className="dp-routes" role="radiogroup" aria-label="Route">
              {ROUTES.map((r, i) => (
                <button key={r.id} type="button" role="radio" aria-checked={i === routeIdx} className={i === routeIdx ? "dp-card on" : "dp-card"} onClick={() => routePref.set(i)}>
                  <b>{r.name}</b>
                  <small>{r.tag}</small>
                  <span className="dp-stats">
                    <span>{r.stations.length} stations</span>
                    <span>{Math.round(Math.abs(r.stations[r.stations.length - 1].km - r.stations[0].km))} km</span>
                    <span>{r.emu ? "EMU" : `${r.lineKmh} km/h line`}</span>
                  </span>
                </button>
              ))}
            </div>
            <h3 className="dp-h">
              Service <small>{route.emu ? "The Mumbai Local runs the 12-car EMU" : "A real train, or the all-stops passenger"}</small>
            </h3>
            <div className="dp-routes" role="radiogroup" aria-label="Service">
              {route.emu
                ? route.services.map((t, i) => (
                    <button key={t} type="button" role="radio" aria-checked={(pick === 1 ? 1 : 0) === i} className={(pick === 1 ? 1 : 0) === i ? "dp-card on" : "dp-card"} onClick={() => servicePref.set(i)}>
                      <b>{t}</b>
                      <small>{ends}</small>
                    </button>
                  ))
                : [
                    ...route.trains.map((t, j) => (
                      <button key={t.no} type="button" role="radio" aria-checked={trainIdx === j} className={trainIdx === j ? "dp-card on" : "dp-card"} onClick={() => pickTrain(j)}>
                        <em className="dp-no">{t.no}</em>
                        <b>{t.en}</b>
                        <small>
                          {t.from.en} → {t.to.en}
                        </small>
                      </button>
                    )),
                    <button key="all" type="button" role="radio" aria-checked={trainIdx === route.trains.length} className={trainIdx === route.trains.length ? "dp-card on" : "dp-card"} onClick={() => pickTrain(route.trains.length)}>
                      <em className="dp-no">ALL</em>
                      <b>Passenger</b>
                      <small>Halts at every station</small>
                    </button>,
                  ]}
            </div>
          </>
        )}
      </div>

      <aside className="dp-aside" aria-label="Your train">
        <span className="ym-train-tag">Your train</span>
        <b>{service}</b>
        <small>
          {route.name} • {ends}
        </small>
        <RakeStrip rake={rake} />
        <Facts rake={rake} />
        <button type="button" className="ym-btn primary big" onClick={onDrive} disabled={busy}>
          ▶ Drive this train
        </button>
      </aside>
    </>
  );
}
