import {
  coachLiveryPref,
  COACH_LIVERIES,
  countsPref,
  countsPref2,
  CUSTOM_LOCOS,
  decodeCounts,
  saveCounts,
  locoLiveryPref,
  locoPref,
  presetPref,
  routePref,
  selectedRake,
  servicePref,
  VB_PRESET,
} from "./progress";
import { ROUTES } from "./routes";
import { coachById, coachLabels, COACHES, isFreight, LOCOS, MAX_COACHES, MAX_WAGONS, PRESETS, type Rake, rakeLen, rakeMass, rakeMaxKmh } from "./trains";
import { CoachArt, LocoPic } from "./art";

/**
 * Indian Rail Simulator title screen: the yard. Pick a route and service, then a ready-made train or build your own:
 * engine and livery, coach livery, and how many of each coach.
 */

/** Termini as the boards abbreviate them, for the timetable cards. */
const SHORT: Record<string, string> = {
  "Lokmanya Tilak Terminus": "LTT",
  "Chhatrapati Shivaji Maharaj Terminus": "CSMT",
  "Hazrat Nizamuddin": "H. Nizamuddin",
  "Virangana Lakshmibai Jhansi": "VGL Jhansi",
  "Ayodhya Cantonment": "Ayodhya Cantt",
};
export const short = (en: string) => SHORT[en] ?? en;

/** The train drawn as a strip: the engine, then each coach with its code. */
export function RakeStrip({ rake }: { rake: Rake }) {
  if (rake.loco === "emu") {
    return (
      <div className="yd-rake" aria-label="Mumbai local, 12 cars">
        <span className="yd-veh">
          <LocoPic id="emu" livery="local" />
          <small>12-car EMU</small>
        </span>
      </div>
    );
  }
  if (rake.loco === "t18") {
    return (
      <div className="yd-rake" aria-label="Vande Bharat, 16 cars">
        <span className="yd-veh">
          <LocoPic id="t18" livery={rake.locoLivery} />
          <small>16-car set</small>
        </span>
      </div>
    );
  }

  // The train as it stands, in pictures rendered from the models: the engine, then each coach with its code.
  const labels = coachLabels(rake.coaches);
  return (
    <div className="yd-rake" aria-label={`${LOCOS[rake.loco].cls} and ${rake.coaches.length} coaches`}>
      <span className="yd-veh">
        <LocoPic id={rake.loco} livery={rake.locoLivery} />
        <small>{LOCOS[rake.loco].cls}</small>
      </span>
      {rake.coaches.map((id, i) => (
        <span key={i} className="yd-veh" title={coachById(id).name}>
          <CoachArt id={id} livery={rake.livery} />
          <small>{labels[i]}</small>
        </span>
      ))}
    </div>
  );
}

export function Facts({ rake }: { rake: Rake }) {
  return (
    <p className="yd-facts">
      <span>{rake.loco === "emu" ? "12 cars" : rake.loco === "t18" ? "16 cars" : `${rake.coaches.length + 1} vehicles`}</span>
      <span>{Math.round(rakeLen(rake))} m</span>
      {rake.loco !== "emu" && <span>{Math.round(rakeMass(rake))} t</span>}
      <span>max {rakeMaxKmh(rake)} km/h</span>
    </p>
  );
}

/** part: only the route and service ("route"), or only the train ("train"); both by default. */
export function Yard({ part }: { part?: "route" | "train" } = {}) {
  const routeIdx = Math.max(0, Math.min(ROUTES.length - 1, Math.round(routePref.useValue())));
  const route = ROUTES[routeIdx];
  const pick = Math.round(servicePref.useValue());
  const service = pick === 1 ? 1 : 0;
  /** The real train picked, or trains.length for the all-stops passenger. */
  const trainIdx = Math.max(0, Math.min(route.trains.length, pick));
  const firstNonVb = Math.max(0, route.trains.findIndex((t) => !t.vb));
  const pickTrain = (j: number) => {
    servicePref.set(j);
    // A Vande Bharat service runs the Vande Bharat set; other trains need an engine.
    if (route.trains[j]?.vb) presetPref.set(VB_PRESET);
    else if (Math.round(presetPref.get()) === VB_PRESET) presetPref.set(0);
  };
  const pickPreset = (i: number) => {
    presetPref.set(i);
    const vb = route.trains.findIndex((t) => t.vb);
    if (i === VB_PRESET && vb >= 0) servicePref.set(vb);
    else if (i !== VB_PRESET && route.trains[trainIdx]?.vb) servicePref.set(firstNonVb);
  };
  const preset = Math.round(presetPref.useValue());
  const counts = decodeCounts(countsPref.useValue(), countsPref2.useValue());
  // Subscribed so the rake below follows every change.
  locoPref.useValue();
  locoLiveryPref.useValue();
  coachLiveryPref.useValue();
  const rake = selectedRake(route);
  const custom = !route.emu && (preset < 0 || preset >= PRESETS.length);
  const total = COACHES.reduce((n, c) => n + (c.id === "bcn" ? 0 : (counts[c.id] ?? 0)), 0);
  const wagons = counts.bcn ?? 0;
  const fixed = rake.loco === "t18";
  const km = Math.abs(route.stations[route.stations.length - 1].km - route.stations[0].km);

  const setCount = (id: string, d: number) => {
    const cap = id === "eog" ? 2 : id === "pc" ? 1 : id === "bcn" ? MAX_WAGONS : 15;
    const next = { ...counts, [id]: Math.max(0, Math.min(cap, (counts[id as keyof typeof counts] ?? 0) + d)) };
    const sum = COACHES.reduce((n, c) => n + (c.id === "bcn" ? 0 : (next[c.id] ?? 0)), 0);
    if (sum > MAX_COACHES || (sum < 1 && !(next.bcn ?? 0))) return;
    saveCounts(next);
  };

  return (
    <div className="garage yard">
      {part !== "train" && (
      <>
      <h2 className="gx-h">
        <span>1</span> Route
      </h2>
      <div className="yd-routes" role="radiogroup" aria-label="Route">
        {ROUTES.map((r, i) => (
          <button key={r.id} type="button" role="radio" aria-checked={i === routeIdx} className={`yd-route ${r.id}${i === routeIdx ? " on" : ""}`} onClick={() => routePref.set(i)}>
            <em>{r.tag}</em>
            <b>{r.name}</b>
            <small>{r.desc}</small>
            <span className="yd-route-facts">
              {r.stations.length} stations • {Math.round(Math.abs(r.stations[r.stations.length - 1].km - r.stations[0].km))} km
            </span>
          </button>
        ))}
      </div>

      {!route.emu && (
        <div className="yd-trains" role="radiogroup" aria-label="Train service">
          {route.trains.map((t, j) => (
            <button key={t.no} type="button" role="radio" aria-checked={trainIdx === j} className={trainIdx === j ? "yd-train on" : "yd-train"} onClick={() => pickTrain(j)}>
              <span className="yd-train-no">{t.no}</span>
              <b>{t.en}</b>
              <small>
                {short(t.from.en)} → {short(t.to.en)}
              </small>
            </button>
          ))}
          <button type="button" role="radio" aria-checked={trainIdx === route.trains.length} className={trainIdx === route.trains.length ? "yd-train on" : "yd-train"} onClick={() => pickTrain(route.trains.length)}>
            <span className="yd-train-no">ALL</span>
            <b>Passenger</b>
            <small>Halts at every station</small>
          </button>
        </div>
      )}
      <div className="gx-top">
        {route.emu && (
          <div className="gx-seg" role="radiogroup" aria-label="Service">
            {route.services.map((t, i) => (
              <button key={t} type="button" role="radio" aria-checked={service === i} className={service === i ? "on" : ""} onClick={() => servicePref.set(i)}>
                {t}
              </button>
            ))}
          </div>
        )}
        <span className="yd-note">
          {route.stations[0].en} → {route.stations[route.stations.length - 1].en} • {Math.round(km)} km
        </span>
      </div>

      </>
      )}
      {part !== "route" && (
      <>
      <h2 className="gx-h">
        <span>2</span> Train
        <small>{route.emu ? "Mumbai suburban runs the 12-car EMU." : "Pick a ready train or build your own rake."}</small>
      </h2>
      {!route.emu && (
        <div className="yd-presets" role="radiogroup" aria-label="Train">
          {PRESETS.map((p, i) => (
            <button key={p.id} type="button" role="radio" aria-checked={preset === i} className={preset === i ? "yd-preset on" : "yd-preset"} onClick={() => pickPreset(i)}>
              <b>{p.name}</b>
              <small>{p.desc}</small>
            </button>
          ))}
          <button type="button" role="radio" aria-checked={custom} className={custom ? "yd-preset on" : "yd-preset"} onClick={() => pickPreset(PRESETS.length)}>
            <b>Build your own</b>
            <small>Choose the engine, liveries and every coach.</small>
          </button>
        </div>
      )}

      {custom && (
        <div className="yd-builder">
          <div className="yd-row">
            <span className="yd-label">Engine</span>
            <div className="gx-seg" role="radiogroup" aria-label="Engine">
              {CUSTOM_LOCOS.map((id, i) => (
                <button key={id} type="button" role="radio" aria-checked={rake.loco === id} className={rake.loco === id ? "on" : ""} onClick={() => locoPref.set(i)}>
                  {LOCOS[id].name}
                </button>
              ))}
            </div>
            <div className="gx-seg" role="radiogroup" aria-label="Engine livery">
              {LOCOS[rake.loco].liveries.map((l, i) => (
                <button key={l.id} type="button" role="radio" aria-checked={rake.locoLivery === l.id} className={rake.locoLivery === l.id ? "on" : ""} onClick={() => locoLiveryPref.set(i)}>
                  {l.name}
                </button>
              ))}
            </div>
          </div>
          <p className="yd-desc">{LOCOS[rake.loco].desc}</p>
          {fixed && <p className="yd-desc">The Vande Bharat set is a fixed 16-car train: no coaches to couple.</p>}
          {!fixed && wagons > 0 && <p className="yd-desc">With wagons coupled this is a freight train: the passenger coaches stay in the yard.</p>}
          {!fixed && (
          <div className="yd-row">
            <span className="yd-label">Coaches</span>
            <div className="gx-seg" role="radiogroup" aria-label="Coach livery">
              {COACH_LIVERIES.map((l, i) => (
                <button key={l.id} type="button" role="radio" aria-checked={rake.livery === l.id} className={rake.livery === l.id ? "on" : ""} onClick={() => coachLiveryPref.set(i)}>
                  {l.name}
                </button>
              ))}
            </div>
            <span className="yd-note">
              {isFreight(rake) ? `${wagons}/${MAX_WAGONS} wagons` : `${total}/${MAX_COACHES} coaches`}
            </span>
          </div>
          )}
          {!fixed && (
          <div className="yd-counts">
            {COACHES.map((c) => (
              <div key={c.id} className="yd-count">
                <span>
                  <b>{c.code}</b> {c.name}
                </span>
                <span className="yd-step">
                  <button type="button" aria-label={`Fewer ${c.name}`} onClick={() => setCount(c.id, c.id === "bcn" ? -5 : -1)}>
                    −
                  </button>
                  <output>{counts[c.id] ?? 0}</output>
                  <button type="button" aria-label={`More ${c.name}`} onClick={() => setCount(c.id, c.id === "bcn" ? 5 : 1)}>
                    +
                  </button>
                </span>
              </div>
            ))}
          </div>
          )}
        </div>
      )}

      <RakeStrip rake={rake} />
      <Facts rake={rake} />
      </>
      )}
    </div>
  );
}
