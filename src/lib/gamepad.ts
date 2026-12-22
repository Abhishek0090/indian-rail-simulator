/**
 * Gamepad support: a connected controller's buttons and sticks become the keys the games already know, sent as
 * keyboard events to the window, so every control works with no game code of its own. Standard mapping (Xbox,
 * PlayStation and most others in the browser):
 *
 *   A / Cross          Enter (start, depart)          B / Circle        H (horn, while held)
 *   X / Square         X (reverser)                   Y / Triangle      C (change view)
 *   LB / RB            Arrow left / right (camera)    LT / RT           Arrow down / up (brake / power)
 *   D-pad up / down    Arrow up / down                D-pad left/right  G / J (dynamic brake / loco brake)
 *   Back / Select      L (headlight)                  Start / Options   Escape (pause)
 *   Left stick click   N (sand)                       Right stick click U (engine start)
 *   Left stick up/down Arrow up / down                Right stick       Q / E (look around, held)
 *
 * Power, brake and look repeat while held (after a short pause), as a key would.
 */

/** Button index (standard mapping) to the key it presses. */
const BUTTONS: Record<number, string> = {
  0: "Enter",
  1: "KeyH",
  2: "KeyX",
  3: "KeyC",
  4: "ArrowLeft",
  5: "ArrowRight",
  6: "ArrowDown",
  7: "ArrowUp",
  8: "KeyL",
  9: "Escape",
  10: "KeyN",
  11: "KeyU",
  12: "ArrowUp",
  13: "ArrowDown",
  14: "KeyG",
  15: "KeyJ",
};
/** Keys that repeat while held: the lever steps and looking around. */
const REPEAT: Record<string, number> = { ArrowUp: 0.22, ArrowDown: 0.22, KeyQ: 0.06, KeyE: 0.06 };
const KEY_NAMES: Record<string, string> = { Enter: "Enter", Escape: "Escape", ArrowUp: "ArrowUp", ArrowDown: "ArrowDown", ArrowLeft: "ArrowLeft", ArrowRight: "ArrowRight" };

function send(type: "keydown" | "keyup", code: string, repeat = false) {
  const key = KEY_NAMES[code] ?? code.replace("Key", "").toLowerCase();
  window.dispatchEvent(new KeyboardEvent(type, { code, key, repeat, bubbles: true, cancelable: true }));
}

/** Starts reading the controllers; returns the function that stops it. */
export function startGamepad(): () => void {
  if (typeof navigator === "undefined" || typeof navigator.getGamepads !== "function") return () => {};
  /** Keys held by the controller now, with when each next repeats (seconds). */
  const held = new Map<string, number>();
  let frame = 0;
  let last = performance.now();
  const tick = (now: number) => {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    const want = new Set<string>();
    for (const pad of navigator.getGamepads()) {
      if (!pad || !pad.connected) continue;
      pad.buttons.forEach((b, i) => {
        const code = BUTTONS[i];
        // Triggers are analogue: past half way counts as pressed.
        if (code && (b.pressed || b.value > 0.5)) want.add(code);
      });
      const [, ly = 0, rx = 0] = pad.axes;
      if (ly < -0.6) want.add("ArrowUp");
      if (ly > 0.6) want.add("ArrowDown");
      if (rx < -0.5) want.add("KeyQ");
      if (rx > 0.5) want.add("KeyE");
    }
    // Presses, repeats and releases.
    for (const code of want) {
      const next = held.get(code);
      if (next === undefined) {
        send("keydown", code);
        held.set(code, REPEAT[code] ? 0.45 : Infinity);
      } else if (REPEAT[code]) {
        const left = next - dt;
        if (left <= 0) {
          send("keydown", code);
          held.set(code, REPEAT[code]);
        } else held.set(code, left);
      }
    }
    for (const code of [...held.keys()]) {
      if (want.has(code)) continue;
      held.delete(code);
      send("keyup", code);
    }
    frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);
  return () => {
    cancelAnimationFrame(frame);
    for (const code of held.keys()) send("keyup", code);
    held.clear();
  };
}
