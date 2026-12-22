import { keymap, keymapPref, keyName, RESERVED_KEYS } from "@/lib/keymap";

/** The cab's keys the player can move (Settings > Keyboard), each by the game's own key. Arrows, Enter and Esc stay. */
export const KEY_ACTIONS = [
  { code: "KeyW", label: "Power notch up" },
  { code: "KeyS", label: "Brake notch" },
  { code: "KeyH", label: "Horn" },
  { code: "KeyC", label: "Change camera" },
  { code: "KeyU", label: "Engine start / stop" },
  { code: "KeyG", label: "Dynamic brake" },
  { code: "KeyJ", label: "Loco brake" },
  { code: "KeyN", label: "Sand" },
  { code: "KeyL", label: "Headlight" },
  { code: "KeyF", label: "Hazard flasher" },
  { code: "KeyR", label: "Wipers" },
  { code: "KeyX", label: "Reverser" },
  { code: "KeyM", label: "Route map" },
  { code: "KeyK", label: "Photo mode" },
  { code: "KeyQ", label: "Look left" },
  { code: "KeyE", label: "Look right" },
  { code: "KeyP", label: "Pause" },
] as const;

/** The key that does an action now. */
export function boundKey(game: string) {
  return keymap()[game] ?? game;
}

/**
 * Gives an action a new key. A key another action has swaps with it; a reserved key is refused.
 * Returns a message for the player when it could not be done, else null.
 */
export function assignKey(game: string, code: string): string | null {
  if (RESERVED_KEYS.has(code)) return `${keyName(code)} is kept for the controller, camera or menus`;
  const m = keymap();
  const old = boundKey(game);
  if (code === old) return null;
  const other = KEY_ACTIONS.find((a) => a.code !== game && boundKey(a.code) === code);
  if (!ASSIGNABLE.test(code)) return `${keyName(code)} cannot be used here: pick a letter, a number or a function key`;
  if (other) m[other.code] = old;
  m[game] = code;
  // Keys back on their own action need no entry.
  for (const [g, k] of Object.entries(m)) if (g === k) delete m[g];
  keymapPref.set(JSON.stringify(m));
  return null;
}

/** Keys that can be given to an action: letters, digits, function keys, punctuation and the editing keys. */
const ASSIGNABLE = /^(Key[A-Z]|Digit\d|Numpad\d|F\d+|Backquote|Comma|Period|Slash|Semicolon|Quote|BracketLeft|BracketRight|Backslash|Backspace|Delete|Insert|Home|End|PageUp|PageDown)$/;

export function resetKeys() {
  keymapPref.set("{}");
}
