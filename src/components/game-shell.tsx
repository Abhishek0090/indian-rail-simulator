"use client";

import { type PointerEvent, useCallback, useEffect, useRef, useState } from "react";

import { Sfx } from "@/games/shared/audio";
import { MAX_LIFELINES } from "@/games/shared/constants";
import type { View } from "@/games/shared/scene";
import type { Action, ArcadeGame, ButtonIcon, DashIcon, GameDef, GameMenu, HomeUiProps, Meter, Scene3D, SetupGroup, Speech } from "@/games/shared/types";
import { speakLines } from "@/lib/speech";
import { fpsPref, mutedPref } from "@/lib/stored";
import { startGamepad } from "@/lib/gamepad";
import { shownCode, startKeymap } from "@/lib/keymap";
import {
  firstFrameReady,
  gameReady,
  hostAudioEnabled,
  breakAd,
  maybeShowInterstitial,
  onHostAudioChange,
  onHostPause,
  PLATFORM_BUILD,
  PLAYABLES_BUILD,
  reportBest,
  rewardedAdsAvailable,
  saveLoaded,
  setGameplay,
  showRewardedAd,
  startBreak,
} from "@/platform/host";

import { ArcadeMenu } from "./arcade-menu";
import { hideBootLoader, RunningTrain } from "./boot-loader";
import { Lever } from "./lever";
import { useInstallPrompt } from "./pwa";

type Screen = "home" | "playing" | "paused" | "crashed" | "over";

interface Hud {
  /** The game's own shop screen, when it has one open. */
  menu: GameMenu | null;
  /** Bumped each HUD tick so the open menu shows fresh prices and states. */
  tick: number;
  score: number;
  coins: number;
  distance: number;
  lifelines: number;
  chase: boolean;
  meter: Meter | null;
  /** Which dashboard switches are on, in GameDef.dash order. */
  dash: boolean[];
  /** Each switch's level word, when the game gives one (GameArcade.dashLabel). */
  dashLabels: (string | null)[];
  /** Photo mode: the controls hidden. */
  photo: boolean;
  /** Where the game's controller lever stands (GameDef.lever). */
  lever: number;
  /** The camera slider's place, or null when it is hidden (GameDef.camSlide). */
  camSlide: number | null;
  /** The hour on the game clock, for the time-of-day button (GameDef.timeOfDay). */
  hour: number;
}

interface Result {
  score: number;
  coins: number;
  distance: number;
  newBest: boolean;
  labels: [string, string];
  unit: string;
  /** Extra line from the game (coins earned...). */
  extra: string | null;
}

/** The player's title-screen choices, as group key -> choice id. */
function readSetup(groups: SetupGroup[] | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const g of groups ?? []) {
    const i = Math.max(0, Math.min(g.choices.length - 1, Math.round(g.pref.get())));
    out[g.key] = g.choices[i].id;
  }
  return out;
}

/** A row of choice chips on the title screen (mode, car). */
const SWIPE_PX = 30;

/** Reads announcements aloud with the device's voices: Marathi, Hindi and English (Indian) where available. */
/** Muted by the player (website only) or by the host (YouTube mute). */
function soundOff() {
  return (!PLAYABLES_BUILD && mutedPref.get() === 1) || !hostAudioEnabled();
}

/** Station announcements, read aloud unless the sound is off. */
function speak(lines: Speech[]) {
  if (!soundOff()) speakLines(lines);
}

const EMPTY_HUD: Hud = { menu: null, tick: 0, score: 0, coins: 0, distance: 0, lifelines: 1, chase: false, meter: null, dash: [], dashLabels: [], photo: false, lever: 0, camSlide: null, hour: 12 };
/** Pixels of drag for full speed on the floating joystick. */
const STICK_PX = 56;

const MOVE_KEYS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  KeyA: [-1, 0],
  ArrowRight: [1, 0],
  KeyD: [1, 0],
  ArrowUp: [0, -1],
  KeyW: [0, -1],
  ArrowDown: [0, 1],
  KeyS: [0, 1],
};

const KEY_ACTIONS: Record<string, Action> = {
  ArrowLeft: "left",
  KeyA: "left",
  ArrowRight: "right",
  KeyD: "right",
  ArrowUp: "up",
  KeyW: "up",
  Space: "up",
  ArrowDown: "down",
  KeyS: "down",
};

/** Full-screen canvas game with title, pause, lifeline and game-over screens. Works for any GameDef. */
export function GameShell({ def }: { def: GameDef }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const viewRef = useRef<View | null>(null);
  const gameRef = useRef<ArcadeGame | null>(null);
  const demoRef = useRef<ArcadeGame | null>(null);
  const screenRef = useRef<Screen>("home");
  const sfxRef = useRef<Sfx | null>(null);
  /** Every finger on the play area, by pointer id: each one swipes (or taps) on its own, so two thumbs work at once. */
  const swipesRef = useRef(new Map<number, { x: number; y: number; done: boolean; t: number }>());
  /** Stick games: the finger that drives the joystick. Other fingers tap for the action. */
  const stickIdRef = useRef<number | null>(null);
  /** 360° look drag in progress: last pointer position. */
  const lookRef = useRef<{ id: number; x: number; y: number; moved: boolean } | null>(null);
  const glRef = useRef<HTMLCanvasElement>(null);
  /** Touch points for pinch zoom, and the last pinch distance. */
  const touchesRef = useRef(new Map<number, { x: number; y: number }>());
  /** The 3D scene is still getting ready in play (models loading): a small loading sign shows. */
  const [sceneBusy, setSceneBusy] = useState(false);
  const busyRef = useRef(false);
  const pinchRef = useRef<number | null>(null);
  const stickRef = useRef<HTMLDivElement>(null);
  const heldRef = useRef(new Set<string>());
  const stick = def.control === "stick";
  const HomeUi = def.homeUi;
  const mainRef = useRef<HTMLElement>(null);
  /** Mouse is captured for first-person aim (pointerLock games). */
  const [locked, setLocked] = useState(false);

  const [screen, setScreen] = useState<Screen>("home");
  const [hud, setHud] = useState<Hud>(EMPTY_HUD);
  /** The words of the reward a rewarded ad would give now (GameDef.rewardOffer), read with the HUD. */
  const [offerLabel, setOfferLabel] = useState<string | null>(null);
  /** Frames per second while playing, for the meter (updated twice a second). */
  const [fps, setFps] = useState(0);
  const showFps = fpsPref.useValue() === 1;
  const [crash, setCrash] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [hint, setHint] = useState(false);
  /** An ad is on screen: the buttons wait. */
  const [adBusy, setAdBusy] = useState(false);
  /** One ad-earned extra life per run. */
  const rewardUsedRef = useRef(false);
  /** An ad is on screen: the game loop stands still and the sound is off. */
  const adRef = useRef(false);
  const startingRef = useRef(false);
  const hintShown = useRef(false);
  const best = def.best.useValue();
  const muted = mutedPref.useValue() === 1;
  const { canInstall, install } = useInstallPrompt();

  const sfx = useCallback(() => {
    sfxRef.current ??= new Sfx();
    return sfxRef.current;
  }, []);

  /** Actions held down right now (keys, touch buttons, mouse buttons), so they can be let go together. */
  const holdsRef = useRef(new Set<Action>());
  const releaseHolds = () => {
    for (const a of holdsRef.current) gameRef.current?.hold?.(a, false);
    holdsRef.current.clear();
  };
  const holdAction = (action: Action, down: boolean) => {
    if (down) {
      if (screenRef.current !== "playing") return;
      holdsRef.current.add(action);
    } else if (!holdsRef.current.delete(action)) return;
    gameRef.current?.hold?.(action, down);
  };
  /** Captures the mouse for first-person aim. Must run inside a click or key press. */
  const lockPointer = useCallback(() => {
    if (!def.pointerLock || !mainRef.current || window.matchMedia("(pointer: coarse)").matches) return;
    try {
      const p = mainRef.current.requestPointerLock() as unknown as Promise<void> | undefined;
      p?.catch?.(() => {});
    } catch {
      // Not allowed right now (too soon after Esc): the player clicks the game to aim again.
    }
  }, [def]);

  const go = useCallback((next: Screen) => {
    if (next !== "playing") {
      heldRef.current.clear();
      gameRef.current?.steer?.(0, 0);
      releaseHolds();
      sfxRef.current?.setRumble(0);
      sfxRef.current?.setEngine(0, 0);
      sfxRef.current?.setLoco(null);
      sfxRef.current?.setRain(0);
      sfxRef.current?.stopAmbient();
      if (typeof document !== "undefined" && document.pointerLockElement) document.exitPointerLock();
      if (typeof window !== "undefined") window.speechSynthesis?.cancel();
      if (stickRef.current) stickRef.current.style.display = "none";
      swipesRef.current.clear();
      stickIdRef.current = null;
      lookRef.current = null;
    }
    screenRef.current = next;
    setScreen(next);
    setGameplay(next === "playing");
  }, []);

  const readHud = useCallback(
    (g: ArcadeGame): Hud => ({
      menu: g.menu ?? null,
      tick: performance.now(),
      score: g.score,
      coins: g.coins,
      distance: Math.floor(g.distance),
      lifelines: g.lifelines,
      chase: g.chaseT > 0,
      meter: def.meter?.(g) ?? null,
      dash: def.dash?.map((d) => !!g.dashOn?.(d.id)) ?? [],
      dashLabels: def.dash?.map((d) => g.dashLabel?.(d.id) ?? null) ?? [],
      photo: !!g.photo,
      lever: def.lever?.get(g) ?? 0,
      camSlide: def.camSlide?.get(g) ?? null,
      hour: def.timeOfDay?.get(g) ?? 12,
    }),
    [def],
  );

  /** A cab switch pressed (tap or click): the game toggles it, the HUD shows it at once. */
  const pressDash = useCallback(
    (id: string) => {
      const g = gameRef.current;
      if (!g) return;
      g.dash?.(id);
      setHud(readHud(g));
    },
    [readHud],
  );

  const finish = useCallback(() => {
    const g = gameRef.current;
    if (!g) return;
    const score = g.score;
    const newBest = score > def.best.get();
    if (newBest) {
      def.best.set(score);
      reportBest(score);
    }
    const text = def.resultText?.(g) ?? { labels: def.resultLabels ?? ["Distance", "Coins"], unit: def.resultUnit ?? " m" };
    setResult({ score, coins: g.coins, distance: Math.floor(g.distance), newBest, labels: text.labels, unit: text.unit, extra: def.onFinish?.(g) ?? null });
    sfxRef.current?.setSiren(false);
    go("over");
    // Only where an ad SDK exists (YouTube Playables); the website has no ads.
    if (rewardedAdsAvailable()) {
      setAdBusy(true);
      sfxRef.current?.suspend();
      void maybeShowInterstitial().finally(() => {
        sfxRef.current?.resume();
        setAdBusy(false);
      });
    }
  }, [def, go]);

  /** Runs one ad with the game frozen and silent (games platforms only). */
  const runAd = useCallback(async (show: () => Promise<unknown>) => {
    adRef.current = true;
    setAdBusy(true);
    // Platforms want gameplay stopped for the length of an ad.
    setGameplay(false);
    sfxRef.current?.suspend();
    if (typeof window !== "undefined") window.speechSynthesis?.cancel();
    try {
      await show();
    } finally {
      adRef.current = false;
      sfxRef.current?.resume();
      setAdBusy(false);
      setGameplay(screenRef.current === "playing");
    }
  }, []);

  const start = useCallback(async () => {
    if (startingRef.current) return;
    startingRef.current = true;
    const s = sfx();
    s.setMuted(soundOff());
    // Unlocked in the click itself, before any ad, as browsers require.
    s.unlock();
    // Poki and GameDistribution: their ad break when the player presses Play.
    if (rewardedAdsAvailable()) await runAd(startBreak);
    startingRef.current = false;
    const game: ArcadeGame = def.create(
      {
        onSound: s.play,
        onSpeak: speak,
        onBreak: () => {
          if (rewardedAdsAvailable()) void runAd(breakAd);
        },
        onCrash: (reason) => {
          s.setSiren(false);
          setCrash(reason);
          setHud(readHud(game));
          if (def.revives !== false && (def.revivable?.(game) ?? true) && (game.lifelines > 0 || (rewardedAdsAvailable() && !rewardUsedRef.current))) go("crashed");
          else finish();
        },
      },
      false,
      readSetup(def.setup),
    );
    gameRef.current = game;
    rewardUsedRef.current = false;
    setHud(readHud(game));
    setCrash(null);
    go("playing");
    lockPointer();
    if (!hintShown.current && window.matchMedia("(pointer: coarse)").matches) {
      hintShown.current = true;
      setHint(true);
    }
  }, [def, finish, go, lockPointer, readHud, runAd, sfx]);

  const spendLifeline = useCallback(() => {
    if (gameRef.current?.revive()) {
      sfx().play("lifeline");
      go("playing");
      lockPointer();
    }
  }, [go, lockPointer, sfx]);

  /** A reward the game offers now (GameDef.rewardOffer): the ad, then the reward if it was watched to the end. */
  const watchAdForOffer = useCallback(async () => {
    const g = gameRef.current;
    const offer = g && def.rewardOffer?.(g);
    if (!offer || adBusy) return;
    setAdBusy(true);
    sfxRef.current?.suspend();
    const rewarded = await showRewardedAd(offer.id);
    sfxRef.current?.resume();
    setAdBusy(false);
    if (rewarded) offer.grant();
  }, [adBusy, def]);

  /** Rewarded ad for one extra life. Only ever started by the player pressing the button. */
  const watchAdForLife = useCallback(async () => {
    const g = gameRef.current;
    if (!g || adBusy) return;
    setAdBusy(true);
    sfxRef.current?.suspend();
    const rewarded = await showRewardedAd("extra-life");
    sfxRef.current?.resume();
    setAdBusy(false);
    if (!rewarded) return;
    rewardUsedRef.current = true;
    g.lifelines += 1;
    spendLifeline();
  }, [adBusy, spendLifeline]);

  const pause = useCallback(() => {
    if (screenRef.current !== "playing") return;
    sfx().setSiren(false);
    go("paused");
  }, [go, sfx]);

  const home = useCallback(() => {
    sfx().setSiren(false);
    gameRef.current = null;
    go("home");
  }, [go, sfx]);

  const act = useCallback((action: Action) => {
    if (screenRef.current !== "playing") return;
    gameRef.current?.input(action);
    setHint(false);
  }, []);

  useEffect(() => {
    if (!hint) return;
    const timer = setTimeout(() => setHint(false), 4000);
    return () => clearTimeout(timer);
  }, [hint]);

  const toggleMute = () => {
    const next = !muted;
    mutedPref.set(next ? 1 : 0);
    sfx().setMuted(soundOff());
  };

  const homeProps: HomeUiProps = {
    start: () => void start(),
    busy: adBusy,
    muted: muted,
    toggleMute: toggleMute,
    // One game on its own site: no hub to go back to.
    showBack: false,
    showInstall: !PLATFORM_BUILD,
    showMute: !PLAYABLES_BUILD,
    canInstall: canInstall && !PLATFORM_BUILD,
    install: install,
    best: best,
    keys: def.keys,
    gestures: def.gestures,
  };

  // The host's audio setting (YouTube mute) can change at any time.
  useEffect(
    () =>
      onHostAudioChange(() => {
        sfxRef.current?.setMuted(soundOff());
        if (soundOff() && typeof window !== "undefined") window.speechSynthesis?.cancel();
      }),
    [],
  );

  // Render loop. Runs for the whole lifetime of the page; the title screen shows an autopilot demo run.
  useEffect(() => {
    const canvas = canvasRef.current;
    // 2D games: an opaque canvas, so the browser can skip blending. 3D games: a transparent HUD layer
    // over the WebGL canvas.
    const ctx = canvas?.getContext("2d", { alpha: !!def.scene3d });
    if (!canvas || !ctx) return;
    let scene3d: Scene3D | null = null;
    let disposed = false;
    // Ready for the host once the first frame is drawn, the 3D scene has loaded (or failed) and the save is in.
    let sceneSettled = !def.scene3d;
    let saveSettled = false;
    let drawn = false;
    let booted = false;
    let busyCheck = 0;
    // Never keep the loading screen up for long, whatever happens.
    const bootTimeout = setTimeout(hideBootLoader, 12000);
    void saveLoaded.then(() => {
      saveSettled = true;
    });
    if (def.scene3d && glRef.current) {
      def
        .scene3d(glRef.current)
        .then((sc) => {
          if (disposed) {
            sc.dispose();
            return;
          }
          scene3d = sc;
          sceneSettled = true;
          resize();
          // If the GPU drops the 3D context (low memory, too many tabs), carry on in 2D.
          glRef.current?.addEventListener("webglcontextlost", (e) => {
            e.preventDefault();
            scene3d = null;
            if (glRef.current) glRef.current.style.display = "none";
          });
        })
        .catch(() => {
          // No WebGL: keep the 2D renderer.
          sceneSettled = true;
        });
    }
    demoRef.current = def.create({}, true);

    // 3D render resolution: the screen's pixel density up to 2x on every device (phones included). A 3D scene
    // paces itself (scene3d.ts: it steps down when frames run slow and back up when they recover, never below
    // the screen's own pixels); only 2D games step down here. The HUD canvas is cheap: always at the full pixel
    // density, so its text stays crisp.
    let scale = Math.min(window.devicePixelRatio || 1, 2);
    const hudScale = () => Math.min(window.devicePixelRatio || 1, 3);
    let slowFrames = 0;
    let sampled = 0;

    const resize = () => {
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      const hs = def.scene3d ? hudScale() : scale;
      canvas.width = Math.round(w * hs);
      canvas.height = Math.round(h * hs);
      ctx.setTransform(hs, 0, 0, hs, 0, 0);
      const camX = viewRef.current?.camX ?? 0;
      viewRef.current = { ...def.makeView(w, h), camX };
      // A 3D scene gets the screen's full density (phones are 3x): it sets its own resolution (scene3d.ts).
      scene3d?.resize(w, h, Math.min(window.devicePixelRatio || 1, 3));
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);

    let raf = 0;
    let last = performance.now();
    let clock = 0;
    let lastHud = 0;
    let hostPaused = false;
    let fpsFrames = 0;
    let fpsT = performance.now();
    const frame = (now: number) => {
      if (hostPaused) return;
      raf = requestAnimationFrame(frame);
      // The FPS meter: frames counted over half a second, only while driving (the count starts afresh when a duty
      // does, so the menu and the loading are not in it).
      if (screenRef.current !== "playing") {
        fpsFrames = 0;
        fpsT = now;
      } else if (++fpsFrames && now - fpsT >= 500) {
        setFps(Math.round((fpsFrames * 1000) / (now - fpsT)));
        fpsFrames = 0;
        fpsT = now;
      }
      const elapsed = now - last;
      const dt = Math.min(0.05, elapsed / 1000);
      last = now;
      const s = screenRef.current;
      const game = s === "home" ? demoRef.current : gameRef.current;
      const live = (s === "home" || s === "playing") && !adRef.current;

      // Every 90 animated frames: if most ran slower than ~45 fps, drop the resolution one step.
      if (live && !scene3d && !document.hidden && elapsed < 250) {
        sampled++;
        if (elapsed > 22) slowFrames++;
        if (sampled >= 90) {
          if (slowFrames > 45 && scale > 0.75) {
            scale = Math.max(0.75, scale - 0.25);
            resize();
          }
          sampled = 0;
          slowFrames = 0;
        }
      }
      if (live) clock += dt;
      if (game && viewRef.current) {
        if (live) game.update(dt);
        if (scene3d && def.overlay3d) {
          scene3d.render(game, clock, live ? dt : 0);
          ctx.clearRect(0, 0, viewRef.current.w, viewRef.current.h);
          def.overlay3d(ctx, viewRef.current, game, clock, scene3d.project);
        } else {
          def.render(ctx, viewRef.current, game, clock);
        }
        if (!drawn) {
          drawn = true;
          firstFrameReady();
        }
        if (sceneSettled && saveSettled) gameReady();
        // The loading screen goes once the 3D scene is in and has its models (or has given up waiting for them).
        if (!booted && sceneSettled && (!scene3d || scene3d.ready?.() !== false)) {
          booted = true;
          hideBootLoader();
        }
      }
      // In play, a small loading sign while the scene is still getting its models ready.
      if (now - busyCheck > 300) {
        busyCheck = now;
        const busy = s === "playing" && !!scene3d && scene3d.ready?.() === false;
        if (busy !== busyRef.current) {
          busyRef.current = busy;
          setSceneBusy(busy);
        }
      }
      if (s === "playing" && gameRef.current) {
        const g = gameRef.current;
        sfxRef.current?.setSiren(g.chaseT > 0);
        if (g.rumble !== undefined) sfxRef.current?.setRumble(g.rumble);
        if (g.engine) sfxRef.current?.setEngine(g.engine.load, g.engine.rpm);
        if (g.locoSound !== undefined) sfxRef.current?.setLoco(g.locoSound);
        if (g.rainLevel !== undefined) sfxRef.current?.setRain(g.rainLevel);
        if (now - lastHud > 100) {
          lastHud = now;
          setHud(readHud(g));
          setOfferLabel(def.rewardOffer?.(g)?.label ?? null);
          if (g.menu && document.pointerLockElement) document.exitPointerLock();
        }
      }
    };
    raf = requestAnimationFrame(frame);

    // Host pause (YouTube) or a hidden tab: stop the loop, sound and speech entirely until resumed.
    const offHost = onHostPause(
      () => {
        // Our own ad break already froze the game; the platform pausing for that ad is not a player pause.
        if (adRef.current) return;
        pause();
        hostPaused = true;
        cancelAnimationFrame(raf);
        sfxRef.current?.setRumble(0);
        sfxRef.current?.setEngine(0, 0);
        sfxRef.current?.setLoco(null);
        sfxRef.current?.setRain(0);
        sfxRef.current?.suspend();
        if (typeof window !== "undefined") window.speechSynthesis?.cancel();
      },
      () => {
        if (!hostPaused) return;
        hostPaused = false;
        sfxRef.current?.resume();
        last = performance.now();
        raf = requestAnimationFrame(frame);
      },
    );
    return () => {
      disposed = true;
      clearTimeout(bootTimeout);
      scene3d?.dispose();
      cancelAnimationFrame(raf);
      observer.disconnect();
      offHost();
      sfxRef.current?.setSiren(false);
    };
  }, [def, pause, readHud]);

  // A game controller: its buttons and sticks press the same keys (src/lib/gamepad.ts).
  useEffect(() => startGamepad(), []);
  // The player's own keys (Settings > Keyboard) stand in for the game's (src/lib/keymap.ts).
  useEffect(() => startKeymap(), []);

  // Keyboard: arrows / WASD / Space, P or Esc to pause, Enter to start.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = screenRef.current;
      if (s === "playing") {
        if (e.code === "KeyP" || e.code === "Escape") {
          if (e.code !== "Escape" || !PLAYABLES_BUILD) e.preventDefault();
          // Out of photo mode first, so the pause screen shows.
          gameRef.current?.endPhoto?.();
          pause();
          return;
        }
        // + / - zoom the camera.
        if (def.zoomable && ["Equal", "Minus", "NumpadAdd", "NumpadSubtract"].includes(e.code)) {
          e.preventDefault();
          gameRef.current?.zoomBy?.(e.code === "Equal" || e.code === "NumpadAdd" ? 1.15 : 1 / 1.15);
          return;
        }
        const sw = def.dash?.find((d) => d.keys.includes(e.code));
        if (sw) {
          e.preventDefault();
          if (!e.repeat) gameRef.current?.dash?.(sw.id);
          return;
        }
        if (def.onKey && gameRef.current && def.onKey(gameRef.current, e.code)) {
          e.preventDefault();
          setHint(false);
          return;
        }
        if (def.look3d && (e.code === "KeyQ" || e.code === "KeyE")) {
          e.preventDefault();
          gameRef.current?.look?.(e.code === "KeyQ" ? 0.12 : -0.12, 0);
          return;
        }
        if (stick) {
          if (MOVE_KEYS[e.code]) {
            e.preventDefault();
            heldRef.current.add(e.code);
            steerFromKeys();
            return;
          }
          const button = def.buttons?.find((b) => b.keys.includes(e.code));
          if (button) {
            e.preventDefault();
            if (!e.repeat) {
              act(button.action);
              holdAction(button.action, true);
            }
            return;
          }
          if (e.code === "Space" || e.code === "Enter") {
            e.preventDefault();
            if (!e.repeat) act("up");
          }
          return;
        }
        const button = def.buttons?.find((b) => b.keys.includes(e.code));
        if (button) {
          e.preventDefault();
          if (!e.repeat) {
            act(button.action);
            // Held too, so letting go of the key reaches the game (the horn sounds while H is held).
            holdAction(button.action, true);
          }
          return;
        }
        const action = KEY_ACTIONS[e.code];
        if (!action) return;
        e.preventDefault();
        if (!e.repeat) act(action);
        return;
      }
      // Let focused buttons and links handle their own Enter/Space.
      if (e.repeat || (e.target instanceof HTMLElement && e.target.closest("button, a, input, textarea, select"))) return;
      const confirm = e.code === "Enter" || e.code === "Space";
      if ((s === "home" || s === "over") && confirm) void start();
      else if (s === "paused" && (confirm || e.code === "KeyP" || e.code === "Escape")) {
        go("playing");
        lockPointer();
      }
      else if (s === "crashed" && confirm) spendLifeline();
      else return;
      if (e.code !== "Escape" || !PLAYABLES_BUILD) e.preventDefault();
    };
    const steerFromKeys = () => {
      let x = 0;
      let y = 0;
      for (const code of heldRef.current) {
        x += MOVE_KEYS[code][0];
        y += MOVE_KEYS[code][1];
      }
      gameRef.current?.steer?.(Math.sign(x), Math.sign(y));
      if (x || y) setHint(false);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      const button = def.buttons?.find((b) => b.keys.includes(e.code));
      if (button) holdAction(button.action, false);
      if (!stick || !heldRef.current.delete(e.code)) return;
      steerFromKeys();
    };
    const onBlur = () => {
      heldRef.current.clear();
      gameRef.current?.steer?.(0, 0);
      releaseHolds();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, [act, def, go, lockPointer, pause, start, spendLifeline, stick]);

  // First-person games: losing the mouse (Esc, alt-tab) pauses, like any PC shooter.
  useEffect(() => {
    if (!def.pointerLock) return;
    const onChange = () => {
      const on = document.pointerLockElement === mainRef.current;
      setLocked(on);
      if (!on) {
        releaseHolds();
        // The game's own shop frees the mouse on purpose: that is not a pause.
        if (screenRef.current === "playing" && !gameRef.current?.menu) pause();
      }
    };
    document.addEventListener("pointerlockchange", onChange);
    return () => document.removeEventListener("pointerlockchange", onChange);
  }, [def, pause]);

  // Swipe anywhere on the play area. No on-screen buttons, so the whole screen stays visible.
  // Stick games: a floating joystick wherever the thumb lands; a quick tap is the action.
  const placeStick = (x: number, y: number, kx: number, ky: number) => {
    const el = stickRef.current;
    if (!el) return;
    el.style.display = "block";
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    const knob = el.firstElementChild as HTMLElement | null;
    if (knob) knob.style.transform = `translate(${kx}px, ${ky}px)`;
  };
  const onPointerDown = (e: PointerEvent) => {
    if (screenRef.current !== "playing") return;
    // Tap games: the game decides what a tap hits.
    if (def.control === "tap") {
      const box = canvasRef.current?.getBoundingClientRect();
      if (box && gameRef.current && viewRef.current) def.tap?.(gameRef.current, e.clientX - box.left, e.clientY - box.top, viewRef.current);
      setHint(false);
      return;
    }
    if (def.zoomable && e.pointerType === "touch") {
      touchesRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touchesRef.current.size === 2) {
        // Two fingers: pinch to zoom instead of swiping.
        const [a, b] = [...touchesRef.current.values()];
        pinchRef.current = Math.hypot(a.x - b.x, a.y - b.y);
        swipesRef.current.clear();
        stickIdRef.current = null;
        lookRef.current = null;
        return;
      }
    }
    // First-person mouse aim: the first click captures the mouse; buttons are handled by onMouseDown.
    if (def.pointerLock && e.pointerType === "mouse") {
      if (document.pointerLockElement !== mainRef.current) lockPointer();
      return;
    }
    // 360° look: a mouse drag anywhere, or a touch on the right of the screen (one look finger at a time).
    if (def.look3d && !lookRef.current && (e.pointerType === "mouse" || !stick || e.clientX > window.innerWidth * 0.55)) {
      lookRef.current = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
      (e.currentTarget as Element | null)?.setPointerCapture?.(e.pointerId);
      return;
    }
    swipesRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY, done: false, t: performance.now() });
    // The first finger down drives the joystick; a second one is free to tap.
    if (stick && stickIdRef.current === null) {
      stickIdRef.current = e.pointerId;
      placeStick(e.clientX, e.clientY, 0, 0);
    }
  };
  const onPointerMove = (e: PointerEvent) => {
    if (def.pointerLock && e.pointerType === "mouse") {
      if (document.pointerLockElement === mainRef.current && screenRef.current === "playing") {
        gameRef.current?.look?.(-e.movementX * 0.0024, -e.movementY * 0.0024);
      }
      return;
    }
    if (touchesRef.current.has(e.pointerId)) touchesRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinchRef.current !== null && touchesRef.current.size >= 2) {
      const [a, b] = [...touchesRef.current.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (d > 0 && pinchRef.current > 0) gameRef.current?.zoomBy?.(d / pinchRef.current);
      pinchRef.current = d;
      return;
    }
    const lk = lookRef.current;
    if (lk && lk.id === e.pointerId) {
      const dx = e.clientX - lk.x;
      const dy = e.clientY - lk.y;
      if (Math.abs(dx) + Math.abs(dy) > 2) lk.moved = true;
      // The view moves with the finger (or mouse), like dragging a map: drag right and the scene slides right,
      // drag down and it slides down. The game turns its camera to match (scene3d.ts, each view).
      gameRef.current?.look?.(dx * 0.006, dy * 0.004);
      lk.x = e.clientX;
      lk.y = e.clientY;
      return;
    }
    const sw = swipesRef.current.get(e.pointerId);
    if (!sw) return;
    if (stick) {
      if (screenRef.current !== "playing") return;
      if (stickIdRef.current !== e.pointerId) {
        // A second finger that slides is not a tap.
        if (Math.hypot(e.clientX - sw.x, e.clientY - sw.y) > 12) sw.done = true;
        return;
      }
      const dx = e.clientX - sw.x;
      const dy = e.clientY - sw.y;
      const len = Math.hypot(dx, dy);
      if (len < 6) return;
      sw.done = true;
      const k = Math.min(1, len / STICK_PX);
      gameRef.current?.steer?.((dx / len) * k, (dy / len) * k);
      const knob = Math.min(len, STICK_PX);
      placeStick(sw.x, sw.y, (dx / len) * knob, (dy / len) * knob);
      setHint(false);
      return;
    }
    if (sw.done) return;
    const dx = e.clientX - sw.x;
    const dy = e.clientY - sw.y;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE_PX) return;
    sw.done = true;
    if (Math.abs(dx) > Math.abs(dy)) act(dx < 0 ? "left" : "right");
    else act(dy < 0 ? "up" : "down");
  };
  const onPointerUp = (e: PointerEvent) => {
    if (def.pointerLock && e.pointerType === "mouse") return;
    touchesRef.current.delete(e.pointerId);
    if (pinchRef.current !== null) {
      if (touchesRef.current.size < 2) pinchRef.current = null;
      return;
    }
    const lk = lookRef.current;
    if (lk && lk.id === e.pointerId) {
      lookRef.current = null;
      // In stick games a tap without dragging still counts as the action.
      if (!lk.moved && stick) act("up");
      return;
    }
    const sw = swipesRef.current.get(e.pointerId);
    swipesRef.current.delete(e.pointerId);
    if (stick && sw) {
      const isStick = stickIdRef.current === e.pointerId;
      // A quick tap is the action; with the other thumb on the joystick, any tap that didn't slide.
      if (!sw.done && (!isStick || performance.now() - sw.t < 300)) act("up");
      if (isStick) {
        stickIdRef.current = null;
        gameRef.current?.steer?.(0, 0);
        if (stickRef.current) stickRef.current.style.display = "none";
      }
    }
  };

  const style = { "--game": def.color } as React.CSSProperties;

  return (
    <main
      ref={mainRef}
      className={screen === "playing" && hud.photo ? "game photo-mode" : "game"}
      style={style}
      onMouseDown={(e) => {
        if (!def.pointerLock || document.pointerLockElement !== mainRef.current) return;
        if (e.button === 0) {
          act("punch");
          holdAction("punch", true);
        } else if (e.button === 2) holdAction("special", true);
      }}
      onMouseUp={(e) => {
        if (!def.pointerLock) return;
        if (e.button === 0) holdAction("punch", false);
        else if (e.button === 2) holdAction("special", false);
      }}
      onContextMenu={(e) => {
        if (def.pointerLock) e.preventDefault();
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onWheel={(e) => {
        if (def.zoomable && screenRef.current === "playing") gameRef.current?.zoomBy?.(e.deltaY < 0 ? 1.1 : 1 / 1.1);
      }}
    >
      {def.scene3d && <canvas ref={glRef} className="game-canvas" aria-hidden />}
      <canvas ref={canvasRef} className="game-canvas" aria-label={def.canvasLabel} role="img" />
      {screen === "playing" && hud.photo && (
        <button
          type="button"
          className="photo-exit"
          title="Leave photo mode (K)"
          aria-label="Leave photo mode"
          onPointerDown={(e) => {
            e.stopPropagation();
            e.preventDefault();
            gameRef.current?.endPhoto?.();
          }}
        >
          ✕
        </button>
      )}

      {screen === "playing" && !hud.photo && offerLabel && rewardedAdsAvailable() && (
        <button
          type="button"
          className="reward-offer"
          disabled={adBusy}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            void watchAdForOffer();
          }}
        >
          ▶ {offerLabel}
        </button>
      )}

      {screen === "playing" && (
        <>
          <div className={def.hud === "minimal" ? "hud hud-minimal" : "hud"}>
            <div className="hud-card hud-score-card">
              <span className="hud-label">Score</span>
              <span className="hud-score" aria-label="Score">
                {hud.score.toLocaleString()}
              </span>
              <span className="hud-sub">
                <span className="hud-chip">
                  <span className="coin-icon" aria-hidden /> <span aria-label="Coins">{hud.coins}</span>
                </span>
                <span className="hud-chip">{hud.distance.toLocaleString()} m</span>
              </span>
            </div>
            <div className="hud-right">
              <span className="hud-card hud-lives" aria-label={`${hud.lifelines} lifelines`}>
                {Array.from({ length: MAX_LIFELINES }, (_, i) => (
                  <span key={i} className={i < hud.lifelines ? "life on" : "life"} aria-hidden>
                    ♥
                  </span>
                ))}
              </span>
              <button type="button" className="icon-btn" onClick={pause} onPointerDown={(e) => e.stopPropagation()} aria-label="Pause">
                <span className="pause-icon" aria-hidden />
              </button>
            </div>
          </div>
          {hud.chase && def.hud !== "minimal" && <div className="chase-banner">{def.chaseText}</div>}
          {sceneBusy && (
            <div className="scene-loading" role="status">
              <RunningTrain className="mini" />
              <span>Loading trains…</span>
            </div>
          )}
          {showFps && fps > 0 && (
            <div className={`fps-meter ${fps >= 50 ? "good" : fps >= 30 ? "ok" : "low"}`} aria-label={`${fps} frames per second`}>
              {fps} <small>FPS</small>
            </div>
          )}
          {def.timeOfDay && (
            <TimeOfDay
              def={def.timeOfDay}
              hour={hud.hour}
              onPick={(h, label) => {
                const g = gameRef.current;
                if (!g || !def.timeOfDay) return;
                def.timeOfDay.set(g, h, label);
                setHud(readHud(g));
              }}
            />
          )}
          {def.camSlide && hud.camSlide !== null && (
            <label className="cam-slide">
              <span>{def.camSlide.from}</span>
              <input
                type="range"
                min={0}
                max={1000}
                value={Math.round(hud.camSlide * 1000)}
                aria-label={`Camera position, ${def.camSlide.from} to ${def.camSlide.to}`}
                onPointerDown={(e) => e.stopPropagation()}
                onChange={(e) => {
                  const g = gameRef.current;
                  if (!g || !def.camSlide) return;
                  def.camSlide.set(g, Number(e.target.value) / 1000);
                  setHud(readHud(g));
                }}
              />
              <span>{def.camSlide.to}</span>
            </label>
          )}
          {def.lever && (
            <Lever
              def={def.lever}
              value={hud.lever}
              onSet={(v) => {
                const g = gameRef.current;
                if (!g || !def.lever) return;
                def.lever.set(g, v);
                setHud(readHud(g));
                setHint(false);
              }}
            >
              {def.dash?.map((d, i) =>
                d.group === "lever" ? (
                  <button
                    key={d.id}
                    type="button"
                    title={`${d.title} (${d.keys.map(shownCode).join(" / ")})`}
                    aria-label={d.title}
                    aria-pressed={!!hud.dash[i]}
                    className={`lever-rev${hud.dash[i] ? " rev" : ""}`}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      e.preventDefault();
                      pressDash(d.id);
                    }}
                  >
                    <span className="lever-rev-f">F</span>
                    <span className="lever-rev-slot">
                      <span className="lever-rev-knob" />
                    </span>
                    <span className="lever-rev-r">R</span>
                    <span className="lever-rev-label">{d.label}</span>
                  </button>
                ) : null,
              )}
            </Lever>
          )}
          {def.buttons && (
            <div className={`${def.pad ? `action-pad pad-${def.pad}` : "action-pad"}${def.lever ? " with-lever" : ""}`} role="group" aria-label="Moves">
              {def.buttons.filter((b) => b.touch !== false).map((b) => (
                <button
                  key={b.action}
                  type="button"
                  className={`act-btn act-${b.action}`}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    e.preventDefault();
                    act(b.action);
                    holdAction(b.action, true);
                  }}
                  onPointerUp={(e) => {
                    e.stopPropagation();
                    holdAction(b.action, false);
                  }}
                  onPointerCancel={() => holdAction(b.action, false)}
                  onPointerLeave={() => holdAction(b.action, false)}
                >
                  {b.icon ? (
                    <>
                      <ButtonGlyph icon={b.icon} />
                      <span className="act-label">{b.label}</span>
                    </>
                  ) : (
                    b.label
                  )}
                </button>
              ))}
            </div>
          )}
          {def.dash && !def.dash.some((d) => d.group) && (
            <div className={def.dashAt === "top" ? "dash-row top" : "dash-row"} role="group" aria-label="Dashboard">
              {def.dash.map((d, i) => {
                const on = !!hud.dash[i];
                return (
                  <button
                    key={d.id}
                    type="button"
                    title={`${d.title} (${d.keys.map(shownCode).join(" / ")})`}
                    aria-label={d.title}
                    aria-pressed={on}
                    className={`dash-btn dash-${d.id}${on ? " on" : ""}${on && d.blink ? " blink" : ""}`}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      e.preventDefault();
                      const g = gameRef.current;
                      if (!g) return;
                      g.dash?.(d.id);
                      setHud(readHud(g));
                    }}
                  >
                    {d.label}
                  </button>
                );
              })}
            </div>
          )}
          {def.dash?.some((d) => d.group) &&
            (["left", "right"] as const).map((grp) => (
              <DashPanel key={grp} grp={grp} dash={def.dash!} on={hud.dash} labels={hud.dashLabels} onPress={pressDash} />
            ))}
          {hud.meter && <MeterBar meter={hud.meter} />}
          {def.pointerLock && !locked && !hud.menu && <div className="aim-hint">Click to aim</div>}
          {hud.menu && <GameMenuPanel menu={hud.menu} onClose={lockPointer} />}
          <div className="stick" ref={stickRef} aria-hidden>
            <span />
          </div>
          {hint && (
            <div className="swipe-hint" aria-hidden>
              <div className="swipe-hand" />
              <p>{def.hint ? def.hint : def.control === "tap" ? "Tap to play" : def.pad === "drive" ? "Steer with ◀ ▶, drive with the pedals" : def.look3d ? (stick ? "Left thumb: move • Right thumb: look • Use both at once" : def.lever ? "Drag the controller to power and brake • Drag the view to look around • VIEW → Free camera to zoom" : "Drag to look around") : stick ? "One thumb drags to move • Tap with the other" : "Swipe anywhere, with one or two thumbs"}</p>
              <ul>
                {def.gestures.map(([g, t]) => (
                  <li key={g}>
                    <b>{g.replace("Swipe ", "")}</b> {t}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}

      {screen === "home" && (
        <section className="overlay home home-custom" aria-label={`${def.title} ${def.titleAccent}`}>
          {/* The game's own main menu (Indian Rail Simulator), or the arcade menu built from the game's description. */}
          {HomeUi ? (
            <HomeUi {...homeProps} />
          ) : (
            <ArcadeMenu def={def} ui={homeProps} />
          )}
        </section>
      )}

      {screen === "paused" && (
        <section className="overlay" aria-labelledby="paused-title">
          <div className="panel small">
            <h2 id="paused-title" className="headline">
              PAUSED
            </h2>
            <button
              type="button"
              className="play-btn"
              onClick={() => {
                go("playing");
                lockPointer();
              }}
              autoFocus
            >
              ▶ RESUME
            </button>
            <div className="home-actions">
              <button type="button" className="ghost-btn" onClick={() => void start()} disabled={adBusy}>
                ↻ Restart
              </button>
              {!PLAYABLES_BUILD && (
                <button type="button" className="ghost-btn" onClick={toggleMute} aria-pressed={muted}>
                  {muted ? "🔇 Sound off" : "🔊 Sound on"}
                </button>
              )}
              <button type="button" className="ghost-btn" onClick={home}>
                ⌂ Title
              </button>
            </div>
          </div>
        </section>
      )}

      {adBusy && (
        <div className="ad-curtain" role="status" aria-live="polite">
          Advertisement
        </div>
      )}

      {screen === "crashed" && crash && (
        <section className="overlay" aria-labelledby="busted-title" role="alertdialog">
          <div className="panel small">
            <h2 id="busted-title" className="headline busted">
              {def.crashTitle}
            </h2>
            <p className="reason">{def.crashText[crash]}</p>
            {hud.lifelines > 0 ? (
              <button type="button" className="play-btn lifeline-btn" onClick={spendLifeline} autoFocus>
                ♥ USE LIFELINE <small>({hud.lifelines} left)</small>
              </button>
            ) : (
              <button type="button" className="play-btn lifeline-btn" onClick={() => void watchAdForLife()} disabled={adBusy} autoFocus>
                ▶ WATCH AN AD <small>for an extra life</small>
              </button>
            )}
            <button type="button" className="ghost-btn" onClick={finish} disabled={adBusy}>
              Give up
            </button>
          </div>
        </section>
      )}

      {screen === "over" && result && (
        <section className="overlay" aria-labelledby="over-title">
          <div className="panel small">
            <h2 id="over-title" className="headline busted">
              {def.overTitle}
            </h2>
            {crash && <p className="reason">{def.crashText[crash]}</p>}
            <p className="final-score">{result.score.toLocaleString()}</p>
            {result.newBest ? <p className="new-best">New best score!</p> : <p className="best">Best: {best.toLocaleString()}</p>}
            {result.extra && <p className="result-extra">{result.extra}</p>}
            <dl className="stats">
              <div>
                <dt>{result.labels[0]}</dt>
                <dd>
                  {result.distance.toLocaleString()}
                  {result.unit}
                </dd>
              </div>
              <div>
                <dt>{result.labels[1]}</dt>
                <dd>{result.coins}</dd>
              </div>
            </dl>
            <button type="button" className="play-btn" onClick={() => void start()} disabled={adBusy} autoFocus>
              ↻ PLAY AGAIN
            </button>
            <div className="home-actions">
              <button type="button" className="ghost-btn" onClick={home}>
                ⌂ Title
              </button>
            </div>
          </div>
        </section>
      )}
    </main>
  );
}

function MeterBar({ meter }: { meter: Meter }) {
  const filled = meter.value * meter.segments;
  return (
    <div className={meter.active ? "meter active" : "meter"} aria-label={`${meter.label} ${Math.round(meter.value * 100)}%`}>
      <span className="meter-label">{meter.label}</span>
      <span className="meter-cells">
        {Array.from({ length: meter.segments }, (_, i) => (
          <span key={i} className="meter-cell">
            <span style={{ transform: `scaleX(${Math.max(0, Math.min(1, filled - i))})` }} />
          </span>
        ))}
      </span>
    </div>
  );
}

/** The time-of-day button under the pause button: a sun by day, a moon by night; its list moves the clock. */
function TimeOfDay({ def, hour, onPick }: { def: NonNullable<GameDef["timeOfDay"]>; hour: number; onPick: (hour: number, label: string) => void }) {
  const [open, setOpen] = useState(false);
  const day = hour >= 6 && hour < 18.3;
  // The choice the clock is nearest to now (counting round midnight).
  const near = def.options.reduce((best, o, i) => {
    const d = (x: number) => Math.min(Math.abs(x - hour), 24 - Math.abs(x - hour));
    return d(o.hour) < d(def.options[best].hour) ? i : best;
  }, 0);
  const fmt = (h: number) => `${String(Math.floor(h)).padStart(2, "0")}:${String(Math.round((h % 1) * 60)).padStart(2, "0")}`;
  return (
    <div className="tod" onPointerDown={(e) => e.stopPropagation()}>
      <button type="button" className="icon-btn tod-btn" aria-label="Time of day" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {day ? (
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden>
            <circle cx="12" cy="12" r="4.5" fill="#ffd447" />
            {Array.from({ length: 8 }, (_, i) => {
              const a = (i * Math.PI) / 4;
              return <line key={i} x1={12 + Math.cos(a) * 7} y1={12 + Math.sin(a) * 7} x2={12 + Math.cos(a) * 9.5} y2={12 + Math.sin(a) * 9.5} stroke="#ffd447" strokeWidth="2" strokeLinecap="round" />;
            })}
          </svg>
        ) : (
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden>
            <path d="M15.5 3.5a8.5 8.5 0 1 0 5 15 7 7 0 0 1-5-15z" fill="#cdd8ff" />
          </svg>
        )}
      </button>
      {open && (
        <div className="tod-menu" role="menu" aria-label="Time of day">
          {def.options.map((o, i) => (
            <button
              key={o.label}
              type="button"
              role="menuitemradio"
              aria-checked={i === near}
              className={i === near ? "on" : ""}
              onClick={() => {
                onPick(o.hour, o.label);
                setOpen(false);
              }}
            >
              <b>{o.label}</b>
              <small>{fmt(o.hour)}</small>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** One group of cab switches (DashSwitch.group), always out: each a picture with its name under it. */
function DashPanel({ grp, dash, on, labels, onPress }: { grp: "left" | "right"; dash: NonNullable<GameDef["dash"]>; on: boolean[]; labels: (string | null)[]; onPress: (id: string) => void }) {
  const items = dash.map((d, i) => ({ d, i })).filter((x) => (x.d.group ?? "left") === grp);
  if (!items.length) return null;
  return (
    <div className={`dash-panel dash-${grp}`} role="group" aria-label={grp === "left" ? "Traction switches" : "Lights, wipers and views"}>
      {items.map(({ d, i }) => (
          <button
            key={d.id}
            type="button"
            title={`${d.title} (${d.keys.map(shownCode).join(" / ")})`}
            aria-label={d.title}
            aria-pressed={!!on[i]}
            className={`dash-btn dash-${d.id}${on[i] ? " on" : ""}${on[i] && d.blink ? " blink" : ""}`}
            onPointerDown={(e) => {
              e.stopPropagation();
              e.preventDefault();
              onPress(d.id);
            }}
          >
            {d.icon && <DashIconSvg icon={d.icon} />}
            <span className="dash-label">{labels[i] ?? (on[i] && d.labelOn ? d.labelOn : d.label)}</span>
          </button>
        ))}
    </div>
  );
}

/** The pictures on the cab switches. */
function DashIconSvg({ icon }: { icon: DashIcon }) {
  const line = { fill: "none", stroke: "currentColor", strokeWidth: 1.9, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  return (
    <svg className="dash-icon" viewBox="0 0 24 24" aria-hidden="true">
      {icon === "power" && (
        <>
          <path d="M12 3v8" {...line} />
          <path d="M7.5 6.2a7 7 0 1 0 9 0" {...line} />
        </>
      )}
      {icon === "regen" && (
        <>
          <path d="M4 12a8 8 0 0 1 13.7-5.6M20 12a8 8 0 0 1-13.7 5.6" {...line} />
          <path d="M18 3v4h-4M6 21v-4h4" {...line} />
        </>
      )}
      {icon === "brake" && (
        <>
          <circle cx="12" cy="12" r="5.5" {...line} />
          <path d="M5 7.5a8.5 8.5 0 0 0 0 9M19 7.5a8.5 8.5 0 0 1 0 9" {...line} />
        </>
      )}
      {icon === "sand" && (
        <>
          <path d="M8 4h8l-1.5 5h-5z" {...line} />
          <circle cx="9" cy="14" r="1.2" fill="currentColor" />
          <circle cx="13" cy="16" r="1.2" fill="currentColor" />
          <circle cx="11" cy="19.5" r="1.2" fill="currentColor" />
          <circle cx="15" cy="20" r="1.2" fill="currentColor" />
        </>
      )}
      {icon === "light" && (
        <>
          <path d="M4 7.5c4 0 6 1.8 6 4.5s-2 4.5-6 4.5z" {...line} />
          <path d="M13 8l7-2M13 12h8M13 16l7 2" {...line} />
        </>
      )}
      {icon === "hazard" && (
        <>
          <path d="M12 4l9 16H3z" {...line} />
          <path d="M12 9.5l4.2 7.5H7.8z" {...line} />
        </>
      )}
      {icon === "wiper" && (
        <>
          <path d="M3 18a9 9 0 0 1 18 0" {...line} />
          <path d="M12 18l5.5-7.5" {...line} />
          <circle cx="12" cy="18" r="1.4" fill="currentColor" />
        </>
      )}
      {icon === "camera" && (
        <>
          <path d="M4 8h3l1.6-2.4h6.8L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z" {...line} />
          <circle cx="12" cy="13.2" r="3.4" {...line} />
        </>
      )}
      {icon === "map" && (
        <>
          <path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2z" {...line} />
          <path d="M9 4v14M15 6v14" {...line} />
        </>
      )}
      {icon === "reverse" && (
        <>
          <path d="M5 8h13l-3-3M19 16H6l3 3" {...line} />
        </>
      )}
    </svg>
  );
}

/** The pictures on the touch buttons: an air horn, a camera. */
function ButtonGlyph({ icon }: { icon: ButtonIcon }) {
  return (
    <svg className="act-icon" viewBox="0 0 24 24" aria-hidden="true">
      {icon === "horn" ? (
        <>
          <path d="M3 10h3l9-5v14l-9-5H3z" fill="currentColor" />
          <path d="M18 8.5a5 5 0 0 1 0 7M20.5 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </>
      ) : (
        <>
          <path d="M4 8h3l1.6-2.4h6.8L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
          <circle cx="12" cy="13.2" r="3.4" fill="none" stroke="currentColor" strokeWidth="1.8" />
        </>
      )}
    </svg>
  );
}

/** A game's own shop, over the play view. Buttons work with mouse, touch and keyboard (1-9 buy, Enter continues). */
function GameMenuPanel({ menu, onClose }: { menu: GameMenu; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const n = Number(e.key);
      if (n >= 1 && n <= menu.items.length && menu.items[n - 1].state === "buy") {
        e.preventDefault();
        menu.buy(menu.items[n - 1].id);
      } else if (e.code === "Enter") {
        e.preventDefault();
        menu.close();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [menu, onClose]);
  return (
    <section className="overlay game-menu" aria-labelledby="menu-title" onPointerDown={(e) => e.stopPropagation()}>
      <div className="panel">
        <h2 id="menu-title" className="headline">
          {menu.title}
        </h2>
        {menu.subtitle && <p className="reason">{menu.subtitle}</p>}
        <ul className="menu-items">
          {menu.items.map((it, i) => (
            <li key={it.id} className={`menu-item ${it.state}`}>
              <div className="menu-text">
                <b>
                  <kbd>{i + 1}</kbd> {it.title}
                </b>
                {it.level && <span className="menu-level">{it.level}</span>}
                <small>{it.desc}</small>
              </div>
              <button type="button" className="ghost-btn" disabled={it.state !== "buy"} onClick={() => menu.buy(it.id)}>
                {it.state === "owned" ? "✔ Owned" : `₹${it.price}`}
              </button>
            </li>
          ))}
        </ul>
        <button
          type="button"
          className="play-btn"
          onClick={() => {
            menu.close();
            onClose();
          }}
          autoFocus
        >
          {menu.closeLabel}
        </button>
      </div>
    </section>
  );
}
