"use client";

import { type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from "react";

import type { HomeUiProps } from "@/games/shared/types";
import { keymapPref, shownKey } from "@/lib/keymap";
import { avatarPref, playerName } from "@/lib/stored";

/**
 * Pieces of the game main menus (the arcade-wide menu and the game's own): the top bar with the player and
 * their coins, the profile and install dialogs, side panels, switches and icons. Styles: `.ym-*` in globals.css.
 */

export const AVATAR_COLORS = ["#2ec4b6", "#ff9f1c", "#e71d36", "#3a86ff", "#8338ec", "#06d6a0"];

const ICONS = {
  quick: <path d="M7 4.5v15l12-7.5z" fill="currentColor" />,
  play: <path d="M5 21V4h9l1 2h5v10h-7l-1-2H7v7z" fill="currentColor" />,
  garage: <path d="M3 10 12 4l9 6v10h-4v-7H7v7H3zm6 5h6v2H9zm0 3h6v2H9z" fill="currentColor" />,
  routes: <path d="M9 3 3 5v16l6-2 6 2 6-2V3l-6 2zm0 2.2 6 2v11.6l-6-2z" fill="currentColor" />,
  achievements: <path d="M8 3h8v5a4 4 0 0 1-8 0zM6 4H3v2a3 3 0 0 0 3 3M18 4h3v2a3 3 0 0 1-3 3M12 12v4M8 21h8M9 16h6l1 5H8z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />,
  missions: <path d="M5 21V3M5 4h12l-2.5 4L17 12H5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" />,
  career: <path d="M4 4h16v6l-8 4-8-4zM4 13l8 4 8-4M4 17l8 4 8-4M12 6.5l.9 1.8 2 .3-1.4 1.4.3 2-1.8-.9-1.8.9.3-2-1.4-1.4 2-.3z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />,
  popular: <path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z" fill="currentColor" />,
  options: <path d="M4 6h10v2H4zm14 0h2v2h-2zm-3-2h2v6h-2zM4 16h4v2H4zm8 0h8v2h-8zm-3-2h2v6H9zM4 11h14v2H4zm16 0h0z" fill="currentColor" />,
  howto: <path d="M5 4h6a3 3 0 0 1 2 .8A3 3 0 0 1 15 4h4v15h-4a2 2 0 0 0-2 2h-2a2 2 0 0 0-2-2H5zm2 2v11h2.5c.6 0 1 .1 1.5.3V7a1 1 0 0 0-1-1zm10 0h-2a1 1 0 0 0-1 1v10.3c.5-.2.9-.3 1.5-.3H17z" fill="currentColor" />,
  settings: (
    <path
      d="M19.4 13a7.6 7.6 0 0 0 0-2l2.1-1.6-2-3.4-2.5 1a7.4 7.4 0 0 0-1.7-1L15 3.3h-4l-.4 2.7a7.4 7.4 0 0 0-1.7 1l-2.5-1-2 3.4L6.6 11a7.6 7.6 0 0 0 0 2l-2.1 1.6 2 3.4 2.5-1a7.4 7.4 0 0 0 1.7 1l.4 2.7h4l.4-2.7a7.4 7.4 0 0 0 1.7-1l2.5 1 2-3.4zM13 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7z"
      fill="currentColor"
      transform="translate(-1 0)"
    />
  ),
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof ICONS;

export function Icon({ name }: { name: IconName }) {
  return (
    <svg className="ym-icon" viewBox="0 0 24 24" aria-hidden>
      {ICONS[name]}
    </svg>
  );
}

const noop = () => () => {};

/** True once running in the browser. Menus read saved values, which the static HTML cannot know. */
export function useBrowser() {
  return useSyncExternalStore(noop, () => true, () => false);
}

/** Running as the installed app (no browser bar). */
export const installed = () =>
  typeof window !== "undefined" &&
  (window.matchMedia("(display-mode: standalone)").matches || window.matchMedia("(display-mode: fullscreen)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true);

export function Profile({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState(playerName.get());
  const [color, setColor] = useState(Math.round(avatarPref.get()) % AVATAR_COLORS.length);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);
  const save = () => {
    playerName.set(name.trim().slice(0, 16));
    avatarPref.set(color);
    onClose();
  };
  return (
    <div className="ym-modal" role="dialog" aria-modal="true" aria-labelledby="ym-profile-title" onKeyDown={(e) => e.key === "Escape" && onClose()}>
      <form
        className="ym-modal-card"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <h2 id="ym-profile-title">Player profile</h2>
        <p className="ym-muted">Pick the name shown on your menus in every game.</p>
        <label className="ym-field">
          <span>Player name</span>
          <input ref={input} value={name} maxLength={16} placeholder="Your name" onChange={(e) => setName(e.target.value)} autoComplete="nickname" />
        </label>
        <div className="ym-field">
          <span>Badge colour</span>
          <div className="ym-swatches" role="radiogroup" aria-label="Badge colour">
            {AVATAR_COLORS.map((c, i) => (
              <button key={c} type="button" role="radio" aria-checked={color === i} aria-label={`Colour ${i + 1}`} className={color === i ? "on" : ""} style={{ background: c }} onClick={() => setColor(i)} />
            ))}
          </div>
        </div>
        <p className="ym-note">Your name, coins and scores are saved on this device. Online accounts and sync across devices are not set up yet.</p>
        <div className="ym-modal-actions">
          <button type="button" className="ym-btn ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="ym-btn primary">
            Save
          </button>
        </div>
      </form>
    </div>
  );
}

/** How to install where the browser gives no install prompt (iPhone Safari, Firefox...). */
export function InstallHelp({ onClose }: { onClose: () => void }) {
  return (
    <div className="ym-modal" role="dialog" aria-modal="true" aria-labelledby="ym-install-title" onKeyDown={(e) => e.key === "Escape" && onClose()}>
      <div className="ym-modal-card">
        <h2 id="ym-install-title">Install the app</h2>
        <p className="ym-muted">Add the arcade to your home screen to play full screen, even offline.</p>
        <ol className="ym-steps">
          <li>
            <b>iPhone / iPad (Safari):</b> tap Share, then <b>Add to Home Screen</b>.
          </li>
          <li>
            <b>Android (Chrome):</b> open the ⋮ menu, then <b>Install app</b> or <b>Add to Home screen</b>.
          </li>
          <li>
            <b>Laptop (Chrome or Edge):</b> click the install icon at the right of the address bar.
          </li>
        </ol>
        <div className="ym-modal-actions">
          <button type="button" className="ym-btn primary" onClick={onClose} autoFocus>
            Got it
          </button>
        </div>
      </div>
    </div>
  );
}

/** A level badge and progress bar under the player's name (the game's rank). */
export interface PlayerBadge {
  level: number;
  text: string;
  progress: number;
  title: string;
}

/** The top bar: player and profile on the left; coins, best score, Install and Sign in on the right. */
export function TopBar({ ui, coins, coinsTitle, badge, onProfile, onInstallHelp }: { ui: HomeUiProps; coins?: number | null; coinsTitle?: string; badge?: PlayerBadge; onProfile: () => void; onInstallHelp: () => void }) {
  const name = playerName.useValue();
  const color = AVATAR_COLORS[Math.round(avatarPref.useValue()) % AVATAR_COLORS.length];
  return (
    <header className="ym-top">
      <button type="button" className="ym-player" onClick={onProfile} aria-label="Player profile">
        <span className="ym-avatar" style={{ background: color }} aria-hidden>
          {(name || "G").slice(0, 1).toUpperCase()}
        </span>
        <span className="ym-player-text">
          <b>{name || "Guest"}</b>
          {badge ? (
            <>
              <small>
                <span className="ym-lv">Lv {badge.level}</span> <span className="ym-rank">{badge.text}</span>
              </small>
              <span className="ym-xp" title={badge.title}>
                <span style={{ width: `${Math.round(badge.progress * 100)}%` }} />
              </span>
            </>
          ) : (
            <small>{name ? "Player profile" : "Playing as guest"}</small>
          )}
        </span>
      </button>
      <div className="ym-top-right">
        {coins !== undefined && coins !== null && (
          <span className="ym-chip" title={coinsTitle ?? "Coins"}>
            <span className="coin-icon" aria-hidden /> {coins.toLocaleString()}
          </span>
        )}
        <span className="ym-chip ym-hide-sm" title="Best score">
          Best {ui.best.toLocaleString()}
        </span>
        {ui.showInstall && !installed() && (
          <button type="button" className="ym-install" onClick={() => (ui.canInstall ? ui.install() : onInstallHelp())} aria-label="Install the app">
            ⤓ <b>Install</b>
          </button>
        )}
        <button type="button" className="ym-signin" onClick={onProfile}>
          {name ? "Profile" : "Sign in"}
        </button>
      </div>
    </header>
  );
}

/** narrow: a slim panel at the right, leaving the 3D view beside it (a showroom). */
/** A menu screen with a back button. showroom: the train shows through on the right (Garage, picking the train). */
export function Panel({ title, sub, onBack, children, narrow, showroom }: { title: string; sub?: string; onBack: () => void; children: ReactNode; narrow?: boolean; showroom?: boolean }) {
  return (
    <section className={`ym-panel${narrow ? " narrow" : ""}${showroom ? " showroom" : ""}`} aria-label={title}>
      <div className="ym-panel-head">
        <button type="button" className="ym-back" onClick={onBack} aria-label="Back to the menu">
          ‹
        </button>
        <div>
          <h2>{title}</h2>
          {sub && <p>{sub}</p>}
        </div>
      </div>
      <div className="ym-panel-body">{children}</div>
    </section>
  );
}

export function Toggle({ label, sub, on, set }: { label: string; sub: string; on: boolean; set: (v: boolean) => void }) {
  return (
    <div className="ym-setting">
      <span>
        <b>{label}</b>
        <small>{sub}</small>
      </span>
      <button type="button" role="switch" aria-checked={on} aria-label={label} className={on ? "ym-switch on" : "ym-switch"} onClick={() => set(!on)}>
        <span />
      </button>
    </div>
  );
}

/** Keyboard keys and touch gestures, side by side. */
export function Controls({ keys, gestures }: { keys: HomeUiProps["keys"]; gestures: HomeUiProps["gestures"] }) {
  // Keys moved in Settings > Keyboard show as the player's own.
  keymapPref.useValue();
  return (
    <div className="ym-controls">
      <ul>
        {keys.map(([k, text]) => (
          <li key={text}>
            <span className="keys">
              {k.map((x) => (
                <kbd key={x}>{shownKey(x)}</kbd>
              ))}
            </span>
            {text}
          </li>
        ))}
      </ul>
      <ul>
        {gestures.map(([g, text]) => (
          <li key={g}>
            <b>{g}</b> {text}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The profile and install dialogs, opened from the top bar. */
export function useMenuDialogs() {
  const [profile, setProfile] = useState(false);
  const [installHelp, setInstallHelp] = useState(false);
  const dialogs = (
    <>
      {profile && <Profile onClose={() => setProfile(false)} />}
      {installHelp && <InstallHelp onClose={() => setInstallHelp(false)} />}
    </>
  );
  return { openProfile: () => setProfile(true), openInstallHelp: () => setInstallHelp(true), dialogs };
}
