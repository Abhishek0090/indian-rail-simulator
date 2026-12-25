"use client";

import Link from "next/link";
import { type CSSProperties, useEffect, useState, useSyncExternalStore } from "react";

import { Controls, Icon, Panel, TopBar, Toggle, useBrowser, useMenuDialogs } from "@/components/menu-parts";

import { captureNextKey, keymapPref, keyName } from "@/lib/keymap";
import { speakLines, voiceNames } from "@/lib/speech";
import { fpsPref, recordedSoundsPref, vibratePref } from "@/lib/stored";
import { AUTHOR } from "../shared/constants";
import type { HomeUiProps } from "../shared/types";

import {
  announcerPref,
  resumeNext,
  resumePref,
  savedDuty,
  coinsPref,
  dutiesPref,
  locoPref,
  menuCamera,
  pickService,
  presetPref,
  rankOf,
  routePref,
  selectedRake,
  servicePref,
  directionPref,
  GRAPHICS,
  graphicsPref,
  sharpPref,
  SHARPNESS,
  kavachPref,
  startForTime,
  TIMES,
  timePref,
  WEATHERS,
  weatherPref,
  realisticPref,
  freeRoamPref,
  couplingPref,
  engineChangePref,
  eventsPref,
  situationsPref,
  ghostRacePref,
  festivalPref,
  failuresPref,
  timeFlowPref,
  lessonsOn,
  lessonsPref,
  startViewPref,
  voicePref,
  ANNOUNCE_MODES,
  ANNOUNCE_VALUE,
  xpPref,
} from "./progress";
import { ACHIEVEMENTS, achieved, achievedPref } from "./achievements";
import { beginCareerDuty, type CareerDuty, careerPref, careerReset, careerState, GRADES, gradeIndex, passed, titleOf } from "./career";
import { FESTIVAL_CHOICES, FESTIVAL_NAME, festivalByDate } from "./festival";
import { buy, canDrive, grantTrial, priceOf } from "./shop";
import { rewardedAdsAvailable, showRewardedAd } from "@/platform/host";
import { type LocoId } from "./trains";
import { assignKey, boundKey, KEY_ACTIONS, resetKeys } from "./keys";
import { missionsPref, todaysMissions } from "./missions";
import { freightStations, ROUTES } from "./routes";
import { LOCOS, PRESETS } from "./trains";
import { ROUTE_COLORS, RouteMap } from "./route-map";
import { type RouteId } from "./routes";
import { Depot, PresetCards } from "./depot";
import { RakeStrip, short } from "./yard";

/**
 * Indian Rail Simulator main menu: the player and their coins along the top, the menu down the left, and the live train
 * (the title-screen demo) on the right. Play, Garage, Routes, Popular routes and Settings open as panels.
 */

type Tab = "home" | "play" | "career" | "garage" | "routes" | "popular" | "missions" | "achievements" | "settings";

/**
 * A real photo for the right of the menu: public/menu-wap7.jpg (a path relative to the game page, so it
 * also works beside index.html in the games-platform bundles). Without the file the live 3D train shows instead.
 * credit: required by Creative Commons BY licences; shown small under the photo. Leave empty for a CC0 photo.
 * null while there is no such file (asking for it only logged a 404): set it when the photo is added.
 */
const MENU_PHOTO: { src: string; alt: string; credit: string } | null = null;

/** Famous runs: one tap sets the route, the train and the rake, and starts. */
const POPULAR: { title: string; sub: string; tag: string; route: string; no?: number; service?: number; preset?: string }[] = [
  { title: "12123 Deccan Queen", sub: "Mumbai → Pune over the Bhor Ghat", tag: "Bankers • 13 tunnels", route: "ghat", no: 12123, preset: "superfast" },
  { title: "22223 Vande Bharat", sub: "Up the Kasara Ghat towards Shirdi", tag: "Semi-high-speed • 1 in 37", route: "nashik", no: 22223, preset: "t18" },
  { title: "22129 Tulsi Express", sub: "LTT to Prayagraj, Pratapgarh and Sultanpur", tag: "Longest run • Thal Ghat • Ganga", route: "prayagraj", no: 22129, preset: "superfast" },
  { title: "12779 Goa Express", sub: "Across the bridge at the Dudhsagar falls", tag: "Ghat with bankers", route: "dudhsagar", no: 12779, preset: "mail" },
  { title: "12050 Gatimaan Express", sub: "Delhi → Agra flat out", tag: "160 km/h line", route: "agra", no: 12050, preset: "chair" },
  { title: "22221 Rajdhani Express", sub: "CSMT Rajdhani up the Kasara Ghat to Nashik Road", tag: "Rajdhani red • AC only", route: "nashik", no: 22221, preset: "rajdhani" },
  { title: "12534 Pushpak Express", sub: "Kalyan → Nashik Road, on its way to Lucknow", tag: "Thal Ghat • superfast", route: "nashik", no: 12534, preset: "superfast" },
  { title: "11055 Godan Express", sub: "Kalyan → Nashik Road, LTT to Gorakhpur", tag: "Thal Ghat • long distance", route: "nashik", no: 11055, preset: "mail" },
  { title: "22119 Tejas Express", sub: "The Konkan coast to Madgaon in AC chair cars", tag: "Tunnels • river bridges", route: "konkan", no: 22119, preset: "chair" },
  { title: "22222 Rajdhani Express", sub: "Nizamuddin → Agra Cantt, heading for Mumbai", tag: "Rajdhani red • 130 km/h", route: "agra", no: 22222, preset: "rajdhani" },
  { title: "12007 Shatabdi Express", sub: "Chennai Central → Katpadi, the Tamil Nadu main line", tag: "Tamil announcements • 110 km/h", route: "chennai", no: 12007, preset: "chair" },
  { title: "10103 Mandovi Express", sub: "The Konkan Railway to Goa", tag: "Tunnels • river bridges", route: "konkan", no: 10103, preset: "superfast" },
  { title: "Fast local", sub: "Kalyan → CSMT in the rush hour", tag: "12-car EMU • rush hour", route: "mumbai", service: 0 },
  { title: "Freight up the ghat", sub: "3,400 t of wagons over the Bhor Ghat", tag: "WAG-9 • heavy", route: "ghat", service: 99, preset: "freight" },
];

/** A career duty: its route, train and rake set like a famous run, marked as the career duty under way. */
function applyCareer(d: CareerDuty) {
  applyRun({ title: d.title, sub: d.sub, tag: "", route: d.route, no: d.no, service: d.service, preset: d.preset });
  // The Mumbai local has no named trains: its service is the slow (1) or the fast (0) local itself.
  if (ROUTES.find((r) => r.id === d.route)?.emu) servicePref.set(d.service ?? 0);
  beginCareerDuty(d, d.no ?? null);
}

function applyRun(run: (typeof POPULAR)[number]) {
  // Famous runs and career duties go the way they are listed (up).
  directionPref.set(0);
  const ri = ROUTES.findIndex((r) => r.id === run.route);
  const route = ROUTES[ri];
  routePref.set(ri);
  const ti = run.no ? route.trains.findIndex((t) => t.no === run.no) : -1;
  servicePref.set(ti >= 0 ? ti : Math.min(run.service ?? 0, route.trains.length));
  if (run.preset) presetPref.set(Math.max(0, PRESETS.findIndex((p) => p.id === run.preset)));
}

/** What the menu shows as "your train": the route, the service and the rake picked. */
function useSelection() {
  const ri = Math.max(0, Math.min(ROUTES.length - 1, Math.round(routePref.useValue())));
  servicePref.useValue();
  presetPref.useValue();
  locoPref.useValue();
  const up = Math.round(directionPref.useValue()) !== 1;
  const route = ROUTES[ri];
  const { train, allStops } = pickService(route);
  const rake = selectedRake(route);
  const freight = !!rake.coaches.length && rake.coaches.every((c) => c === "bcn");
  // A freight is a goods train whatever service is picked (the duty ignores the pick for one).
  const service = route.emu ? (allStops ? "Slow local" : "Fast local") : freight ? "Goods train" : train ? `${up ? train.no : train.back} ${train.en}` : "Passenger (all stops)";
  // A freight's run: cut back from a passenger terminal (CSMT, LTT) to the goods yard, as the duty is.
  // The stations this duty runs through, in its order (down: the route backwards).
  const way = up ? route.stations : [...route.stations].reverse();
  const stops = freight ? freightStations(way) : way;
  const ends =
    route.emu || !train || freight ? `${stops[0].en} → ${stops[stops.length - 1].en}` : up ? `${short(train.from.en)} → ${short(train.to.en)}` : `${short(train.to.en)} → ${short(train.from.en)}`;
  const preset = PRESETS.find((p) => JSON.stringify(p.rake) === JSON.stringify(rake));
  const what = rake.loco === "emu" ? "12-car EMU" : rake.loco === "t18" ? "Vande Bharat, 16 cars" : `${LOCOS[rake.loco].cls} + ${rake.coaches.length} ${rake.coaches.every((c) => c === "bcn") ? "wagons" : "coaches"}`;
  const km = Math.round(Math.abs(stops[stops.length - 1].km - stops[0].km));
  return { route, service, ends, rake, what, preset: preset?.name ?? "Your own rake", up, stops, km };
}

const fmtTime = (s: number) => `${String(Math.floor(s / 3600) % 24).padStart(2, "0")}:${String(Math.floor(s / 60) % 60).padStart(2, "0")}`;

const STEPS = ["Route", "Train", "Depart"] as const;
/** Routes on one page of the Play list (two columns of four): more lines than this get pages. */
const ROUTES_PER_PAGE = 8;

/**
 * A premium engine picked that is not bought (coin shop, shop.ts): buy it with coins, watch an ad to drive it for one
 * duty, or go and pick another in the Garage.
 */
function LockAsk({ id, onClose, onStart, toGarage }: { id: LocoId; onClose: () => void; onStart: () => void; toGarage: () => void }) {
  const coins = Math.round(coinsPref.useValue());
  const price = priceOf(id);
  const [busy, setBusy] = useState(false);
  const ads = rewardedAdsAvailable();
  return (
    <div className="ym-modal" role="dialog" aria-modal="true" aria-labelledby="ym-lock-title" onKeyDown={(e) => e.key === "Escape" && onClose()}>
      <div className="ym-modal-card">
        <h2 id="ym-lock-title">🔒 {LOCOS[id].name}</h2>
        <p className="ym-muted">A premium engine. Buy it once with coins, or watch an ad and drive it for one duty.</p>
        <p className="ym-note">
          You have 🪙 {coins.toLocaleString()}
          {coins < price ? ` • ${(price - coins).toLocaleString()} more needed` : ""}
        </p>
        <div className="ym-modal-actions ym-lock-actions">
          <button type="button" className="ym-btn ghost" onClick={toGarage}>
            Pick another
          </button>
          {ads && (
            <button
              type="button"
              className="ym-btn ghost"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                const ok = await showRewardedAd("try-engine");
                setBusy(false);
                if (!ok) return;
                grantTrial(id);
                onStart();
              }}
            >
              ▶ Watch an ad: try it
            </button>
          )}
          <button type="button" className="ym-btn primary" disabled={coins < price} onClick={() => buy(id) && onStart()}>
            Buy for 🪙 {price.toLocaleString()}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Play: a route on the map, then the train (with the showroom beside the panel), then a summary to depart. */
function PlayWizard({ step, setStep, start, busy, toGarage }: { step: number; setStep: (n: number) => void; start: () => void; busy: boolean; toGarage: () => void }) {
  const timeOfDay = Math.round(timePref.useValue());
  const ri = Math.max(0, Math.min(ROUTES.length - 1, Math.round(routePref.useValue())));
  const route = ROUTES[ri];
  const pick = Math.round(servicePref.useValue());
  const preset = Math.round(presetPref.useValue());
  const sel = useSelection();
  const trainIdx = Math.max(0, Math.min(route.trains.length, pick));
  const firstNonVb = Math.max(0, route.trains.findIndex((t) => !t.vb));
  const vbPreset = PRESETS.findIndex((p) => p.rake.loco === "t18");
  // A Vande Bharat service runs the Vande Bharat set; other trains need an engine (as in the yard).
  const pickTrain = (j: number) => {
    servicePref.set(j);
    if (route.trains[j]?.vb) presetPref.set(vbPreset);
    else if (preset === vbPreset) presetPref.set(0);
  };
  const pickPreset = (i: number) => {
    presetPref.set(i);
    const vb = route.trains.findIndex((t) => t.vb);
    if (i === vbPreset && vb >= 0) servicePref.set(vb);
    else if (i !== vbPreset && route.trains[trainIdx]?.vb) servicePref.set(firstNonVb);
  };
  const names = Object.fromEntries(ROUTES.map((r) => [r.id, r.name])) as Record<RouteId, string>;
  const pages = Math.ceil(ROUTES.length / ROUTES_PER_PAGE);
  // The page shown: the chosen route's, until you turn the page.
  const [page, setPage] = useState(() => Math.floor(ri / ROUTES_PER_PAGE));
  const pickRoute = (i: number) => {
    routePref.set(i);
    setPage(Math.floor(i / ROUTES_PER_PAGE));
  };

  return (
    <div className="ym-wizard">
      <ol className="ym-steps-bar">
        {STEPS.map((s, i) => (
          <li key={s} className={i === step ? "on" : i < step ? "done" : ""}>
            <button type="button" onClick={() => setStep(i)}>
              <span>{i + 1}</span> {s}
            </button>
          </li>
        ))}
      </ol>

      {step === 0 && (
        <div className="ym-step-route">
          <RouteMap selected={route.id} names={names} onPick={(id) => pickRoute(ROUTES.findIndex((r) => r.id === id))} />
          <div className="ym-rside">
            <div className="ym-rlist" role="radiogroup" aria-label="Route">
              {ROUTES.slice(page * ROUTES_PER_PAGE, (page + 1) * ROUTES_PER_PAGE).map((r, k) => {
                const i = page * ROUTES_PER_PAGE + k;
                return (
                  <button key={r.id} type="button" role="radio" aria-checked={i === ri} className={i === ri ? "on" : ""} style={{ "--rc": ROUTE_COLORS[r.id] } as CSSProperties} onClick={() => pickRoute(i)}>
                    <b>
                      <i className="ym-rdot" aria-hidden />
                      {r.name}
                    </b>
                    <small>{r.tag}</small>
                    <span>
                      {r.stations.length} stations • {Math.round(Math.abs(r.stations[r.stations.length - 1].km - r.stations[0].km))} km
                    </span>
                  </button>
                );
              })}
            </div>
            {pages > 1 && (
              <div className="ym-pager">
                <button type="button" className="ym-btn ghost small" disabled={page === 0} onClick={() => setPage(page - 1)}>
                  ‹ Previous
                </button>
                <span>
                  Page {page + 1} of {pages}
                </span>
                <button type="button" className="ym-btn ghost small" disabled={page === pages - 1} onClick={() => setPage(page + 1)}>
                  Next ›
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {step === 1 && (
        <div className="ym-step-train">
          <h3 className="ym-sub">Service</h3>
          <div className="ym-services" role="radiogroup" aria-label="Train service">
            {route.emu
              ? route.services.map((t, i) => (
                  <button key={t} type="button" role="radio" aria-checked={(pick === 1 ? 1 : 0) === i} className={(pick === 1 ? 1 : 0) === i ? "on" : ""} onClick={() => servicePref.set(i)}>
                    <b>{t}</b>
                    <small>{route.stations[0].en} → {route.stations[route.stations.length - 1].en}</small>
                  </button>
                ))
              : [
                  ...route.trains.map((t, j) => (
                    <button key={t.no} type="button" role="radio" aria-checked={trainIdx === j} className={trainIdx === j ? "on" : ""} onClick={() => pickTrain(j)}>
                      <em>{t.no}</em>
                      <b>{t.en}</b>
                      <small>
                        {short(t.from.en)} → {short(t.to.en)}
                      </small>
                    </button>
                  )),
                  <button key="all" type="button" role="radio" aria-checked={trainIdx === route.trains.length} className={trainIdx === route.trains.length ? "on" : ""} onClick={() => pickTrain(route.trains.length)}>
                    <em>ALL</em>
                    <b>Passenger</b>
                    <small>Halts at every station</small>
                  </button>,
                ]}
          </div>
          {!route.emu && (
            <>
              <h3 className="ym-sub">
                Train <small>{preset >= 0 && preset < PRESETS.length ? "Ready-made" : "Your own, from the Garage"}</small>
              </h3>
              <PresetCards compact onPick={pickPreset} />
              <button type="button" className="ym-rake-custom" onClick={toGarage}>
                Build your own in the Garage ›
              </button>
            </>
          )}
          <RakeStrip rake={sel.rake} />
        </div>
      )}

      {step === 2 && (
        <div className="ym-step-depart">
          <div className="ym-ticket">
            <span className="ym-train-tag">Duty card</span>
            <b>{sel.service}</b>
            <dl>
              <dt>You drive</dt>
              <dd>
                {sel.stops[0].en} → {sel.stops[sel.stops.length - 1].en}
              </dd>
              <dt>Distance</dt>
              <dd>
                {sel.km} km • {sel.stops.length} stations
              </dd>
              <dt>Departs</dt>
              {/* Down duties leave in the evening, as the engine's timetable has them. */}
              <dd>{fmtTime(startForTime(sel.up ? route.start : 17 * 3600 + 52 * 60, timeOfDay))}</dd>
              <dt>Train</dt>
              <dd>{sel.what}</dd>
            </dl>
          </div>
          <div className="ym-conditions">
            <div className="ym-setting">
              <span>
                <b>Direction</b>
              </span>
              <div className="gx-seg" role="radiogroup" aria-label="Direction">
                {[true, false].map((u) => {
                  const way = u ? route.stations : [...route.stations].reverse();
                  return (
                    <button key={String(u)} type="button" role="radio" aria-checked={sel.up === u} className={sel.up === u ? "on" : ""} onClick={() => directionPref.set(u ? 0 : 1)}>
                      {short(way[0].en)} → {short(way[way.length - 1].en)}
                    </button>
                  );
                })}
              </div>
            </div>
            <Conditions />
          </div>
        </div>
      )}

      <div className="ym-wizard-foot">
        {step > 0 ? (
          <button type="button" className="ym-btn ghost" onClick={() => setStep(step - 1)}>
            ‹ Back
          </button>
        ) : (
          <span />
        )}
        {step < STEPS.length - 1 ? (
          <button type="button" className="ym-btn primary" onClick={() => setStep(step + 1)}>
            Next: {STEPS[step + 1]} ›
          </button>
        ) : (
          <button type="button" className="ym-btn primary big" onClick={start} disabled={busy}>
            ▶ Start duty
          </button>
        )}
      </div>
    </div>
  );
}

/** Day / night and weather: on the Play screen with the duty, and in Settings (the same saved choice). */
/** Settings > Keyboard: each cab key, and a button to press a new one for it. */
function KeyboardKeys() {
  const map = keymapPref.useValue();
  const [listen, setListen] = useState<string | null>(null);
  const [note, setNote] = useState("");
  useEffect(() => {
    if (!listen) return;
    captureNextKey((code) => {
      setListen(null);
      if (code === "Escape") return setNote("");
      setNote(assignKey(listen, code) ?? "");
    });
    return () => captureNextKey(null);
  }, [listen]);
  return (
    <div className="ym-setting ym-keys">
      <span>
        <b>Keyboard</b>
        <small>{listen ? "Press the new key (Esc to cancel)" : note || "Click a key to change it"}</small>
      </span>
      <div className="ym-keygrid" data-map={map}>
        {KEY_ACTIONS.map((a) => {
          const k = boundKey(a.code);
          return (
            <button key={a.code} type="button" className={listen === a.code ? "on" : k !== a.code ? "moved" : ""} onClick={() => { setNote(""); setListen(listen === a.code ? null : a.code); }}>
              <span>{a.label}</span>
              <kbd>{listen === a.code ? "…" : keyName(k)}</kbd>
            </button>
          );
        })}
      </div>
      <button type="button" className="ym-keyreset" disabled={map === "{}"} onClick={() => { resetKeys(); setNote(""); }}>
        Reset keys
      </button>
    </div>
  );
}

function Conditions() {
  const timeOfDay = Math.round(timePref.useValue());
  const weather = Math.round(weatherPref.useValue());
  const festival = Math.round(festivalPref.useValue());
  const today = FESTIVAL_NAME[festivalByDate()];
  return (
    <>
      <div className="ym-setting">
        <span>
          <b>Day / night</b>
        </span>
        <div className="gx-seg" role="radiogroup" aria-label="Day or night">
          {TIMES.map((c, i) => (
            <button key={c} type="button" role="radio" aria-checked={timeOfDay === i} className={timeOfDay === i ? "on" : ""} onClick={() => timePref.set(i)}>
              {c}
            </button>
          ))}
        </div>
      </div>
      <div className="ym-setting">
        <span>
          <b>Weather</b>
        </span>
        <div className="gx-seg" role="radiogroup" aria-label="Weather">
          {WEATHERS.map((c, i) => (
            <button key={c} type="button" role="radio" aria-checked={weather === i} className={weather === i ? "on" : ""} onClick={() => weatherPref.set(i)}>
              {c}
            </button>
          ))}
        </div>
      </div>
      <div className="ym-setting gx-row">
        <span>
          <b>Festival</b>
          {today && <small>{today}!</small>}
        </span>
        <div className="gx-seg gx-wrap" role="radiogroup" aria-label="Festival">
          {FESTIVAL_CHOICES.map((c, i) => (
            <button key={c} type="button" role="radio" aria-checked={festival === i} className={festival === i ? "on" : ""} onClick={() => festivalPref.set(i)}>
              {c}
            </button>
          ))}
        </div>
      </div>
    </>
  );
}

/** The browser's voices change as it loads them: re-read the names then. */
function subscribeVoices(cb: () => void) {
  const synth = typeof window !== "undefined" ? window.speechSynthesis : undefined;
  synth?.addEventListener("voiceschanged", cb);
  return () => synth?.removeEventListener("voiceschanged", cb);
}

const ANNOUNCERS = ["Female", "Male"] as const;

/** The announcer: a woman's or a man's voice, with a sample to hear. Uses the voices this device has. */
function Announcer({ muted }: { muted: boolean }) {
  const who = Math.round(announcerPref.useValue()) === 1 ? 1 : 0;
  const want = who === 1 ? "male" : "female";
  const names = useSyncExternalStore(
    subscribeVoices,
    () => voiceNames(want).join(", "),
    () => "",
  );
  const hear = () =>
    speakLines([
      { text: "यात्रीगण कृपया ध्यान दें.", lang: "hi-IN", voice: want },
      { text: "May I have your attention please.", lang: "en-IN", voice: want },
    ]);
  return (
    <div className="ym-setting">
      <span>
        <b>Announcer</b>
        <small>{names ? `On this device: ${names}` : `No ${want} voice on this device: the nearest one reads instead`}</small>
      </span>
      <div className="ym-setting-ctl">
        <div className="gx-seg" role="radiogroup" aria-label="Announcer voice">
          {ANNOUNCERS.map((c, i) => (
            <button key={c} type="button" role="radio" aria-checked={who === i} className={who === i ? "on" : ""} onClick={() => announcerPref.set(i)}>
              {c}
            </button>
          ))}
        </div>
        <button type="button" className="ym-btn ghost small" onClick={hear} disabled={muted}>
          Hear
        </button>
      </div>
    </div>
  );
}

/** A duty left part-way (the same route, train and service as picked now): carry on from where it was saved. */
function ResumeButton({ start, busy }: { start: () => void; busy: boolean }) {
  resumePref.useValue();
  const s = savedDuty();
  if (!s) return null;
  return (
    <button
      type="button"
      className="ym-resume"
      disabled={busy}
      onClick={() => {
        resumeNext.on = true;
        start();
      }}
    >
      <Icon name="quick" />
      <span>
        <b>Resume duty</b>
        <small>
          Next halt {s.nextHalt} • {s.clock}
        </small>
      </span>
    </button>
  );
}

/** Shown once running in the browser: the menu reads saved picks, which the static HTML cannot know. */
export function RailMenu(props: HomeUiProps) {
  const browser = useBrowser();
  return browser ? <Menu {...props} /> : null;
}

function Menu(props: HomeUiProps) {
  const [tab, setTab] = useState<Tab>("home");
  const [step, setStep] = useState(0);
  // The showroom: the demo camera closes in on the train while you pick it.
  useEffect(() => {
    menuCamera.showroom = (tab === "play" && step === 1) || tab === "garage";
    return () => {
      menuCamera.showroom = false;
    };
  }, [tab, step]);
  const { openProfile, openInstallHelp, dialogs } = useMenuDialogs();
  const coins = coinsPref.useValue();
  const rank = rankOf(xpPref.useValue());
  const [photo, setPhoto] = useState<"loading" | "ok" | "none">(MENU_PHOTO ? "loading" : "none");
  const sel = useSelection();
  const duties = dutiesPref.useValue();
  const announceMode = Math.round(voicePref.useValue());
  const voice = announceMode === 1;
  const realistic = realisticPref.useValue() === 1;
  const freeRoam = freeRoamPref.useValue() === 1;
  const failures = failuresPref.useValue() === 1;
  const events = eventsPref.useValue() === 1;
  const situations = situationsPref.useValue() === 1;
  const ghostRace = ghostRacePref.useValue() === 1;
  const coupling = couplingPref.useValue() === 1;
  const engineChange = engineChangePref.useValue() === 1;
  const fastSky = timeFlowPref.useValue() === 1;
  lessonsPref.useValue();
  const lessons = lessonsOn(duties);
  const fpsOn = fpsPref.useValue() === 1;
  const recorded = recordedSoundsPref.useValue() === 1;
  const vibrateOn = vibratePref.useValue() === 1;
  const startView = Math.round(startViewPref.useValue());
  const graphics = Math.round(graphicsPref.useValue());
  const sharpness = Math.round(sharpPref.useValue());
  const kavach = kavachPref.useValue() !== 0;
  const go = (t: Tab) => setTab((cur) => (cur === t ? "home" : t));
  // The coin shop: a locked engine asks first (LockAsk); a career duty runs whatever engine it calls for.
  const [lockAsk, setLockAsk] = useState<LocoId | null>(null);
  const drive = () => {
    const loco = selectedRake(ROUTES[Math.max(0, Math.min(ROUTES.length - 1, Math.round(routePref.get())))]).loco;
    if (!canDrive(loco)) setLockAsk(loco);
    else props.start();
  };
  const startCareer = (d: CareerDuty) => {
    applyCareer(d);
    props.start();
  };
  achievedPref.useValue();
  const badges = achieved();
  missionsPref.useValue();
  const career = careerState(careerPref.useValue());
  const grade = gradeIndex(career);
  // Start career afresh: asks once more in the panel (a browser confirm box is blocked inside some game portals).
  const [afresh, setAfresh] = useState(false);
  const started = career.log.duties > 0 || Object.keys(career.done).length > 0;
  const missions = todaysMissions();
  const missionsDone = missions.filter((m) => m.done).length;
  const nav: { id: Exclude<Tab, "home">; label: string; hint: string }[] = [
    { id: "play", label: "Play", hint: "Pick your route and train" },
    { id: "career", label: "Career", hint: titleOf(gradeIndex(career)) },
    { id: "garage", label: "Garage", hint: "Engines, liveries and coaches" },
    { id: "routes", label: "Routes", hint: `${ROUTES.length} lines across India` },
    { id: "popular", label: "Popular routes", hint: "Famous trains, one tap" },
    { id: "missions", label: "Missions", hint: `${missionsDone} of ${missions.length} done today` },
    { id: "achievements", label: "Achievements", hint: `${badges.size} of ${ACHIEVEMENTS.length} earned` },
    { id: "settings", label: "Settings", hint: "Sound, weather, Kavach and graphics" },
  ];

  return (
    <div className={`ym tab-${tab}${tab !== "home" ? " full" : ""}${photo === "ok" ? " has-photo" : ""}`}>
      {MENU_PHOTO && photo !== "none" && (
        // eslint-disable-next-line @next/next/no-img-element -- static export; also used in the platform bundles
        <img className="ym-photo" src={MENU_PHOTO.src} alt={MENU_PHOTO.alt} onLoad={() => setPhoto("ok")} onError={() => setPhoto("none")} />
      )}
      {photo === "ok" && MENU_PHOTO?.credit && <span className="ym-credit">{MENU_PHOTO.credit}</span>}
      <TopBar
        ui={props}
        coins={coins}
        coinsTitle="Coins earned on completed duties"
        badge={{ level: rank.level, text: rank.name, progress: rank.progress, title: rank.next ? `${rank.toNext.toLocaleString()} XP to ${rank.next}` : "Top rank" }}
        onProfile={openProfile}
        onInstallHelp={openInstallHelp}
      />

      <nav className="ym-nav" aria-label="Main menu">
        <div className="ym-logo">
          <span className="ym-logo-sub">Engines • Routes • Signals</span>
          <span className="ym-logo-title long">
            INDIAN RAIL <em>SIMULATOR</em>
          </span>
        </div>
        <ResumeButton start={props.start} busy={props.busy} />
        <button type="button" className="ym-quick" onClick={drive} disabled={props.busy}>
          <Icon name="quick" />
          <span>
            <b>Quick play</b>
            <small>
              {sel.service} • {sel.ends}
            </small>
          </span>
        </button>
        {nav.map((n) => (
          <button key={n.id} type="button" className={tab === n.id ? "ym-item on" : "ym-item"} aria-pressed={tab === n.id} onClick={() => go(n.id)}>
            <Icon name={n.id} />
            <span>
              <b>{n.label}</b>
              <small>{n.hint}</small>
            </span>
          </button>
        ))}
        <div className="ym-nav-foot">
          {props.showBack && (
            <Link href="/" className="ym-link">
              ‹ All games
            </Link>
          )}
          <span>
            {duties.toLocaleString()} {duties === 1 ? "duty" : "duties"} done • Made by {AUTHOR}
          </span>
        </div>
      </nav>

      {tab === "home" && (
        <aside className="ym-train" aria-label="Your train">
          <span className="ym-train-tag">Your train</span>
          <b>{sel.service}</b>
          <span>{sel.ends}</span>
          <span className="ym-train-rake">{sel.what}</span>
        </aside>
      )}

      {tab === "play" && (
        <Panel title="Play" onBack={() => setTab("home")} showroom={step === 1}>
          <PlayWizard step={step} setStep={setStep} start={drive} busy={props.busy} toGarage={() => setTab("garage")} />
        </Panel>
      )}

      {tab === "garage" && (
        <Panel title="Garage" onBack={() => setTab("home")} showroom>
          <Depot onDrive={drive} busy={props.busy} />
        </Panel>
      )}

      {tab === "routes" && (
        <Panel title="Routes" onBack={() => setTab("home")}>
          <div className="ym-routes">
            {ROUTES.map((r, i) => {
              const km = Math.round(Math.abs(r.stations[r.stations.length - 1].km - r.stations[0].km));
              return (
                <article key={r.id} className={`ym-route yd-route ${r.id}${sel.route.id === r.id ? " on" : ""}`}>
                  <em>{r.tag}</em>
                  <h3>{r.name}</h3>
                  <ul className="ym-facts">
                    <li>{r.stations.length} stations</li>
                    <li>{km} km</li>
                    {r.tunnels.length > 0 && <li>{r.tunnels.length} tunnels</li>}
                  </ul>
                  <button
                    type="button"
                    className="ym-btn primary"
                    onClick={() => {
                      routePref.set(i);
                      setTab("play");
                    }}
                  >
                    Drive
                  </button>
                </article>
              );
            })}
          </div>
        </Panel>
      )}

      {tab === "popular" && (
        <Panel title="Popular routes" onBack={() => setTab("home")}>
          <div className="ym-popular">
            {POPULAR.map((run) => (
              <button
                key={run.title}
                type="button"
                className={`ym-run yd-route ${run.route}`}
                style={{ borderTopColor: ROUTE_COLORS[run.route as RouteId] }}
                disabled={props.busy}
                onClick={() => {
                  applyRun(run);
                  drive();
                }}
              >
                <em>{run.tag}</em>
                <b>{run.title}</b>
                <small>{run.sub}</small>
                <span className="ym-run-go">▶ Play</span>
              </button>
            ))}
          </div>
        </Panel>
      )}

      {tab === "missions" && (
        <Panel title="Today's missions" onBack={() => setTab("home")}>
          <div className="ym-badges">
            {missions.map((m) => (
              <div key={m.id} className={m.done ? "ym-badge on" : "ym-badge open"}>
                <Icon name="missions" />
                <span>
                  <b>{m.title}</b>
                  <small>{m.done ? `Done: 🪙 ${m.reward} earned` : `Reward 🪙 ${m.reward}`}</small>
                </span>
              </div>
            ))}
          </div>
        </Panel>
      )}

      {tab === "career" && (
        <Panel title="Career" sub={titleOf(grade)} onBack={() => setTab("home")}>
          <div className="yc">
            <div className="yc-log">
              <span>
                <b>{career.log.duties}</b> duties
              </span>
              <span>
                <b>{career.log.km.toLocaleString()}</b> km
              </span>
              <span>
                <b>{career.log.perfect}</b> perfect stops
              </span>
              <span>
                <b>{career.log.incidents}</b> incidents
              </span>
            </div>
            {GRADES.map((g, gi) => {
              const state = gi < grade ? "done" : gi === grade ? "now" : "locked";
              const n = g.duties.filter((d) => passed(career.done[d.id])).length;
              return (
                <section key={g.title} className={`yc-grade ${state}`}>
                  <h3>
                    {gi + 1}. {g.title} <small>{state === "done" ? "Passed ✓" : state === "now" ? `${n} of ${g.duties.length} passed` : "Locked"}</small>
                  </h3>
                  <div className="yc-duties">
                    {g.duties.map((d) => {
                      const best = career.done[d.id];
                      return (
                        <button key={d.id} type="button" className={`yc-duty${passed(best) ? " ok" : ""}`} disabled={state === "locked" || props.busy} onClick={() => startCareer(d)}>
                          <b>{d.title}</b>
                          {state !== "locked" && <small>{d.sub}</small>}
                          <span>{best ? `Best ${best}` : state === "locked" ? "Locked" : "▶ Drive"}</span>
                        </button>
                      );
                    })}
                  </div>
                </section>
              );
            })}
            {started && (
              <div className="yc-reset">
                {afresh ? (
                  <>
                    <span>Clear every grade passed and the logbook? Coins, XP and badges stay.</span>
                    <button type="button" className="yc-reset-yes" onClick={() => { careerReset(); setAfresh(false); }}>
                      Yes, start afresh
                    </button>
                    <button type="button" onClick={() => setAfresh(false)}>
                      Cancel
                    </button>
                  </>
                ) : (
                  <button type="button" onClick={() => setAfresh(true)}>
                    Start career afresh
                  </button>
                )}
              </div>
            )}
          </div>
        </Panel>
      )}

      {tab === "achievements" && (
        <Panel title="Achievements" sub={`${badges.size} of ${ACHIEVEMENTS.length} earned on this device.`} onBack={() => setTab("home")}>
          <div className="ym-badges">
            {ACHIEVEMENTS.map((a) => (
              <div key={a.id} className={badges.has(a.id) ? "ym-badge on" : "ym-badge"}>
                <Icon name="achievements" />
                <span>
                  <b>{a.title}</b>
                  <small>{a.desc}</small>
                </span>
              </div>
            ))}
          </div>
        </Panel>
      )}

      {tab === "settings" && (
        <Panel title="Settings" onBack={() => setTab("home")}>
          <div className="ym-settings">
            {props.showMute && <Toggle label="Sound" sub="Engine, horn and effects" on={!props.muted} set={() => props.toggleMute()} />}
            <Toggle label="Vibration" sub="On supported phones" on={vibrateOn} set={(v) => vibratePref.set(v ? 1 : 0)} />
            <Toggle label="FPS meter" sub="While you drive" on={fpsOn} set={(v) => fpsPref.set(v ? 1 : 0)} />
            <Toggle label="Recorded sounds" sub="Real horn and announcements" on={recorded} set={(v) => recordedSoundsPref.set(v ? 1 : 0)} />
            <Toggle label="Driving lessons" sub="A guided first drive" on={lessons} set={(v) => lessonsPref.set(v ? 1 : 0)} />
            <Toggle label="Realistic mode" sub="Start-up routine and wheel slip" on={realistic} set={(v) => realisticPref.set(v ? 1 : 0)} />
            <Toggle label="Free roam" sub="No signals or penalties" on={freeRoam} set={(v) => freeRoamPref.set(v ? 1 : 0)} />
            <Toggle label="Fast time of day" sub="An hour every 3 minutes" on={fastSky} set={(v) => timeFlowPref.set(v ? 1 : 0)} />
            <Toggle label="Breakdowns" sub="Faults now and then" on={failures} set={(v) => failuresPref.set(v ? 1 : 0)} />
            <Toggle label="Situations and control radio" sub="Overtakes, platform changes, radio calls" on={situations} set={(v) => situationsPref.set(v ? 1 : 0)} />
            <Toggle label="Ghost race" sub="Race your best run" on={ghostRace} set={(v) => ghostRacePref.set(v ? 1 : 0)} />
            <Toggle label="Events on the way" sub="Cattle, trespassers, fallen trees" on={events} set={(v) => eventsPref.set(v ? 1 : 0)} />
            <Toggle label="Couple up at the start" sub="Back onto your coaches first" on={coupling} set={(v) => couplingPref.set(v ? 1 : 0)} />
            <Toggle label="Engine change on the way" sub="A fresh engine at a big station" on={engineChange} set={(v) => engineChangePref.set(v ? 1 : 0)} />
            <div className="ym-setting">
              <span>
                <b>Station announcements</b>
                <small>At each stop</small>
              </span>
              <div className="gx-seg" role="radiogroup" aria-label="Station announcements">
                {ANNOUNCE_MODES.map((c, i) => (
                  <button key={c} type="button" role="radio" aria-checked={announceMode === ANNOUNCE_VALUE[i]} className={announceMode === ANNOUNCE_VALUE[i] ? "on" : ""} onClick={() => voicePref.set(ANNOUNCE_VALUE[i])}>
                    {c}
                  </button>
                ))}
              </div>
            </div>
            {voice && <Announcer muted={props.muted} />}
            <div className="ym-setting">
              <span>
                <b>Starting camera</b>
                <small>Change any time with C</small>
              </span>
              <div className="gx-seg" role="radiogroup" aria-label="Starting camera">
                {["Cab", "Chase"].map((c, i) => (
                  <button key={c} type="button" role="radio" aria-checked={startView === i} className={startView === i ? "on" : ""} onClick={() => startViewPref.set(i)}>
                    {c}
                  </button>
                ))}
              </div>
            </div>
            <Toggle label="Kavach (train protection)" sub="Automatic train protection" on={kavach} set={(v) => kavachPref.set(v ? 1 : 0)} />
            <Conditions />
            <KeyboardKeys />
            <div className="ym-setting gx-row">
              <span>
                <b>Graphics</b>
                <small>Lower it if the game stutters</small>
                <RenderStats />
              </span>
              <div className="gx-seg" role="radiogroup" aria-label="Graphics">
                {GRAPHICS.map((c, i) => (
                  <button key={c} type="button" role="radio" aria-checked={graphics === i} className={graphics === i ? "on" : ""} onClick={() => graphicsPref.set(i)}>
                    {c}
                  </button>
                ))}
              </div>
            </div>
            <div className="ym-setting">
              <span>
                <b>Sharpness</b>
                <small>Medium graphics and up</small>
              </span>
              <div className="gx-seg" role="radiogroup" aria-label="Sharpness">
                {SHARPNESS.map((c, i) => (
                  <button key={c} type="button" role="radio" aria-checked={sharpness === i} className={sharpness === i ? "on" : ""} onClick={() => sharpPref.set(i)}>
                    {c}
                  </button>
                ))}
              </div>
            </div>
            {props.canInstall && (
              <div className="ym-setting">
                <span>
                  <b>Install the app</b>
                  <small>Play offline</small>
                </span>
                <button type="button" className="ym-btn ghost" onClick={props.install}>
                  Install
                </button>
              </div>
            )}
            <h3 className="ym-sub">Controls</h3>
            <Controls keys={props.keys} gestures={props.gestures} />
            <h3 className="ym-sub">Credits</h3>
            <p className="ym-desc">
              Track curves from{" "}
              <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
                © OpenStreetMap contributors
              </a>
              , under the Open Database Licence. Station chime: Pixabay. Game by {AUTHOR}.
            </p>
          </div>
        </Panel>
      )}

      {dialogs}
      {lockAsk && (
        <LockAsk
          id={lockAsk}
          onClose={() => setLockAsk(null)}
          onStart={() => {
            setLockAsk(null);
            props.start();
          }}
          toGarage={() => {
            setLockAsk(null);
            setTab("garage");
          }}
        />
      )}
    </div>
  );
}


/** What the 3D view did on this device last time it ran (written by scene3d.ts), so a blurry screen can be explained. */
const STATS_KEY = "indian-train-yatra:render-stats";
const noSubscribe = () => () => {};

/** The readout text from the stored stats, or null when there are none (or they cannot be read). */
function statsText(raw: string | null) {
  if (!raw) return null;
  try {
    const st = JSON.parse(raw) as { dpr: number; ratio: number; fps: number; lite: number };
    const sharp = st.ratio >= st.dpr - 0.01 ? "full sharpness" : `${Math.round((st.ratio / st.dpr) * 100)}% sharpness`;
    const shadows = st.lite >= 2 ? ", shadows lightened more" : st.lite === 1 ? ", shadows lightened" : "";
    return `This device: ${st.dpr}x screen, drawn at ${st.ratio}x (${sharp}), ${st.fps} fps${shadows}`;
  } catch {
    return null;
  }
}

function RenderStats() {
  // Read from storage on the client; nothing on the server.
  const text = statsText(useSyncExternalStore(noSubscribe, () => localStorage.getItem(STATS_KEY), () => null));
  return text ? <small className="gx-stats">{text}</small> : null;
}
