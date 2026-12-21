"use client";

import Link from "next/link";
import { type CSSProperties, useState } from "react";

import { AUTHOR } from "@/games/shared/constants";
import type { ArcadeGame, GameDef, HomeUiProps, SetupGroup } from "@/games/shared/types";

import { Controls, Icon, Panel, Toggle, TopBar, useBrowser, useMenuDialogs } from "./menu-parts";

/**
 * The main menu every game opens on (Indian Rail Simulator has its own, built from the same parts): the player, coins and
 * best score along the top, the menu down the left, and the game's live demo on the right. Game options (the
 * title-screen choices or a garage), How to play and Settings open as panels beside the menu.
 */

type Tab = "home" | "options" | "howto" | "settings";

function SetupRow({ group }: { group: SetupGroup }) {
  const raw = group.pref.useValue();
  const picked = Math.max(0, Math.min(group.choices.length - 1, Math.round(raw)));
  const note = group.choices[picked].note;
  return (
    <div className="setup-row">
      <span className="setup-label">{group.label}</span>
      <div className="setup-chips" role="radiogroup" aria-label={group.label}>
        {group.choices.map((c, i) => (
          <button key={c.id} type="button" role="radio" aria-checked={i === picked} className={i === picked ? "setup-chip on" : "setup-chip"} onClick={() => group.pref.set(i)}>
            {c.label}
          </button>
        ))}
      </div>
      {note && <p className="setup-note">{note}</p>}
    </div>
  );
}

/** The choices picked on the title screen, as a short line for Quick play. */
function usePicked(groups: SetupGroup[] | undefined) {
  return (groups ?? []).map((g) => {
    // Hooks in a fixed order: the list of groups never changes for a game.
    const raw = g.pref.useValue();
    return g.choices[Math.max(0, Math.min(g.choices.length - 1, Math.round(raw)))].label;
  });
}

const noSummary = () => "";

export function ArcadeMenu({ def, ui }: { def: GameDef<ArcadeGame>; ui: HomeUiProps }) {
  const browser = useBrowser();
  return browser ? <Menu def={def} ui={ui} /> : null;
}

function Menu({ def, ui }: { def: GameDef<ArcadeGame>; ui: HomeUiProps }) {
  const [tab, setTab] = useState<Tab>("home");
  const { openProfile, openInstallHelp, dialogs } = useMenuDialogs();
  const wallet = def.wallet?.value.useValue();
  const picked = usePicked(def.setup);
  const useSummary = def.useSummary ?? noSummary;
  const summary = useSummary();
  const long = (def.title + def.titleAccent).length > 10;
  const TitleUi = def.titleUi;
  const hasOptions = !!TitleUi || (def.setup?.length ?? 0) > 0;
  const go = (t: Tab) => setTab((cur) => (cur === t ? "home" : t));
  const nav: { id: Exclude<Tab, "home">; label: string; hint: string; icon: "options" | "garage" | "howto" | "settings" }[] = [
    ...(hasOptions ? [{ id: "options" as const, label: def.optionsLabel ?? "Game options", hint: def.optionsHint ?? "Mode, level and more", icon: TitleUi ? ("garage" as const) : ("options" as const) }] : []),
    { id: "howto", label: "How to play", hint: "Rules, scoring and controls", icon: "howto" },
    { id: "settings", label: "Settings", hint: ui.showMute ? "Sound and app" : "App and controls", icon: "settings" },
  ];

  return (
    <div className={`ym tab-${tab}`} style={{ "--game": def.color } as CSSProperties}>
      <TopBar ui={ui} coins={wallet} coinsTitle={def.wallet?.title} onProfile={openProfile} onInstallHelp={openInstallHelp} />

      <nav className="ym-nav" aria-label="Main menu">
        <div className="ym-logo">
          <span className="ym-logo-sub">{def.eyebrow.split("•")[0].trim()}</span>
          <span className={long ? "ym-logo-title long" : "ym-logo-title"}>
            {def.title} <em>{def.titleAccent}</em>
          </span>
        </div>
        <button type="button" className="ym-quick" onClick={ui.start} disabled={ui.busy}>
          <Icon name="quick" />
          <span>
            <b>Quick play</b>
            <small>{summary || (picked.length ? picked.join(" • ") : def.blurb)}</small>
          </span>
        </button>
        {nav.map((n) => (
          <button key={n.id} type="button" className={tab === n.id ? "ym-item on" : "ym-item"} aria-pressed={tab === n.id} onClick={() => go(n.id)}>
            <Icon name={n.icon} />
            <span>
              <b>{n.label}</b>
              <small>{n.hint}</small>
            </span>
          </button>
        ))}
        <div className="ym-nav-foot">
          {ui.showBack && (
            <Link href="/" className="ym-link">
              ‹ All games
            </Link>
          )}
          <span>Made by {AUTHOR}</span>
        </div>
      </nav>

      {tab === "home" && (
        <aside className="ym-train" aria-label="About the game">
          <span className="ym-train-tag">{def.eyebrow}</span>
          <b>{def.blurb}</b>
          <span className="ym-train-rake">{ui.best > 0 ? `Your best: ${ui.best.toLocaleString()}` : "Not played yet"}</span>
          <span className="ym-hint">Press Enter or Quick play to start</span>
        </aside>
      )}

      {tab === "options" && (
        <Panel title={def.optionsLabel ?? "Game options"} sub="Your picks are saved on this device." onBack={() => setTab("home")}>
          {TitleUi ? <TitleUi /> : <div className="ym-setup">{def.setup?.map((g) => <SetupRow key={g.key} group={g} />)}</div>}
          <div className="ym-start">
            <button type="button" className="ym-btn primary big" onClick={ui.start} disabled={ui.busy}>
              ▶ Play
            </button>
          </div>
        </Panel>
      )}

      {tab === "howto" && (
        <Panel title="How to play" sub={def.eyebrow} onBack={() => setTab("home")}>
          <p className="ym-lead">{def.tagline}</p>
          <ul className="ym-rules">
            {def.notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
          <h3 className="ym-sub">Controls</h3>
          <Controls keys={ui.keys} gestures={ui.gestures} />
        </Panel>
      )}

      {tab === "settings" && (
        <Panel title="Settings" sub="Saved on this device." onBack={() => setTab("home")}>
          <div className="ym-settings">
            {ui.showMute && <Toggle label="Sound" sub="Music, effects and announcements" on={!ui.muted} set={() => ui.toggleMute()} />}
            {ui.canInstall && (
              <div className="ym-setting">
                <span>
                  <b>Install the app</b>
                  <small>Play offline from your home screen</small>
                </span>
                <button type="button" className="ym-btn ghost" onClick={ui.install}>
                  Install
                </button>
              </div>
            )}
            <h3 className="ym-sub">Controls</h3>
            <Controls keys={ui.keys} gestures={ui.gestures} />
          </div>
        </Panel>
      )}

      {dialogs}
    </div>
  );
}
