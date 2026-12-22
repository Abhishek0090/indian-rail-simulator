import { storedText } from "./stored";

/**
 * Remapped keys: the player's own key for an action stands in for the game's key. One listener, ahead of the
 * game's, turns a press of the player's key into the game's key (a synthetic event, as the gamepad sends) and
 * swallows the game's key once it has been moved, so no game code knows about remapping. Only real key presses
 * are translated: the gamepad's synthetic keys (and these) pass straight through.
 */

/** The game's key → the player's key, as JSON ({"KeyH":"KeyB"}). */
export const keymapPref = storedText("indian-train-yatra:yatra-keys", "{}");

export function keymap(): Record<string, string> {
  try {
    const m = JSON.parse(keymapPref.get()) as unknown;
    return m && typeof m === "object" ? (m as Record<string, string>) : {};
  } catch {
    return {};
  }
}

/** Keys the player cannot take for something else: the controller's arrows, the camera's A / D / V, Enter, Space, Esc, zoom. */
export const RESERVED_KEYS = new Set([
  "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Escape", "Enter", "NumpadEnter", "Space", "Tab",
  "KeyA", "KeyD", "KeyV", "Equal", "Minus", "NumpadAdd", "NumpadSubtract",
  "ShiftLeft", "ShiftRight", "ControlLeft", "ControlRight", "AltLeft", "AltRight", "MetaLeft", "MetaRight", "CapsLock", "ContextMenu",
]);

/** A key's short name for the screen: "KeyH" → "H", "Digit4" → "4". */
export function keyName(code: string) {
  if (code.startsWith("Key")) return code.slice(3);
  if (code.startsWith("Digit")) return code.slice(5);
  if (code.startsWith("Numpad")) return `Num ${code.slice(6)}`;
  const arrows: Record<string, string> = { ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→" };
  return arrows[code] ?? code.replace(/(Left|Right)$/, "");
}

/** A key label as the game's help writes it ("H", "↑", "Esc"), changed to the player's key if they moved it. */
export function shownKey(label: string) {
  if (!/^[A-Z]$/.test(label)) return label;
  const mine = keymap()[`Key${label}`];
  return mine ? keyName(mine) : label;
}

/** A key code as the game uses it ("KeyH"), shown as the player's key. */
export function shownCode(code: string) {
  return keyName(keymap()[code] ?? code);
}

/** The settings screen, waiting for a key to assign: gets the next real key press instead of the game. */
let capture: ((code: string) => void) | null = null;
export function captureNextKey(cb: ((code: string) => void) | null) {
  capture = cb;
}

/** Starts the translation; returns the stop function. */
export function startKeymap() {
  const onKey = (e: KeyboardEvent) => {
    if (!e.isTrusted) return;
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
    if (capture && e.type === "keydown") {
      e.preventDefault();
      e.stopImmediatePropagation();
      const cb = capture;
      capture = null;
      cb(e.code);
      return;
    }
    const m = keymap();
    let game: string | null = null;
    for (const [g, mine] of Object.entries(m)) if (mine === e.code) game = g;
    if (game === null) {
      // The game's own key, moved to another key: it does nothing now (unless it is now another action's key).
      if (m[e.code] && m[e.code] !== e.code) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
      return;
    }
    if (game === e.code) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    window.dispatchEvent(new KeyboardEvent(e.type, { code: game, key: keyName(game).toLowerCase(), repeat: e.repeat, bubbles: true, cancelable: true }));
  };
  window.addEventListener("keydown", onKey, true);
  window.addEventListener("keyup", onKey, true);
  return () => {
    window.removeEventListener("keydown", onKey, true);
    window.removeEventListener("keyup", onKey, true);
  };
}
