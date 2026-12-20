import * as THREE from "three";

/**
 * The loco cab desk as a live picture: the speedometer and its recorder, the two driver display units, the brake
 * pipe and brake cylinder gauges, the indicator lamps and the switch labels. One canvas texture shared by the
 * loco cabs; drawDesk() repaints it from the game a few times a second while the cab view is on.
 */

export interface DeskState {
  kmh: number;
  limit: number;
  notch: number;
  teKn: number;
  bp: number;
  bc: number;
  mr: number;
  kv: number;
  panto: boolean;
  vcb: boolean;
  sand: boolean;
  slip: boolean;
  head: boolean;
  sigText: string;
  sigColor: string;
  clock: string;
  cls: string;
  diesel: boolean;
}

let canvas: HTMLCanvasElement | null = null;
let texture: THREE.CanvasTexture | null = null;

export function deskTexture() {
  if (!texture) {
    canvas = document.createElement("canvas");
    canvas.width = 1024;
    canvas.height = 256;
    texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    drawDesk({ kmh: 0, limit: 110, notch: 0, teKn: 0, bp: 5, bc: 0, mr: 9, kv: 25, panto: true, vcb: true, sand: false, slip: false, head: false, sigText: "", sigColor: "#2bff6a", clock: "", cls: "WAP-7", diesel: false });
  }
  return texture;
}

const mono = (px: number, w = 700) => `${w} ${px}px ui-monospace, Consolas, monospace`;

function dial(c: CanvasRenderingContext2D, x: number, y: number, r: number, label: string, v: number, max: number, ticks: number, red?: number) {
  c.fillStyle = "#f4f1e8";
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fill();
  c.strokeStyle = "#111";
  c.lineWidth = 3;
  c.stroke();
  c.lineWidth = 2;
  for (let i = 0; i <= ticks; i++) {
    const a = Math.PI * 0.75 + (i / ticks) * Math.PI * 1.5;
    c.strokeStyle = red !== undefined && (i / ticks) * max >= red ? "#d62828" : "#111";
    c.beginPath();
    c.moveTo(x + Math.cos(a) * r * 0.78, y + Math.sin(a) * r * 0.78);
    c.lineTo(x + Math.cos(a) * r * 0.95, y + Math.sin(a) * r * 0.95);
    c.stroke();
    if (r > 50 && i % 2 === 0) {
      c.fillStyle = "#111";
      c.font = "700 11px system-ui";
      c.textAlign = "center";
      c.fillText(String(Math.round((i / ticks) * max)), x + Math.cos(a) * r * 0.62, y + Math.sin(a) * r * 0.62 + 4);
    }
  }
  const a = Math.PI * 0.75 + Math.max(0, Math.min(1, v / max)) * Math.PI * 1.5;
  c.strokeStyle = "#d62828";
  c.lineWidth = 3;
  c.beginPath();
  c.moveTo(x, y);
  c.lineTo(x + Math.cos(a) * r * 0.8, y + Math.sin(a) * r * 0.8);
  c.stroke();
  c.fillStyle = "#111";
  c.beginPath();
  c.arc(x, y, 5, 0, Math.PI * 2);
  c.fill();
  c.font = "800 12px system-ui";
  c.textAlign = "center";
  c.fillText(label, x, y + r * 0.45);
  c.textAlign = "left";
}

function screen(c: CanvasRenderingContext2D, x: number, title: string, rows: [string, string, string?][]) {
  c.fillStyle = "#111518";
  c.beginPath();
  c.roundRect(x - 6, 12, 232, 162, 10);
  c.fill();
  c.fillStyle = "#06202d";
  c.fillRect(x, 18, 220, 150);
  c.fillStyle = "#4cc9f0";
  c.font = mono(14, 800);
  c.fillText(title, x + 10, 36);
  c.fillStyle = "rgba(76,201,240,0.35)";
  c.fillRect(x + 10, 42, 200, 1);
  rows.forEach(([k, v, col], i) => {
    c.fillStyle = "#9fb7c6";
    c.font = mono(13);
    c.fillText(k, x + 10, 64 + i * 22);
    c.fillStyle = col ?? "#e9f5ff";
    c.font = mono(15, 800);
    c.textAlign = "right";
    c.fillText(v, x + 210, 64 + i * 22);
    c.textAlign = "left";
  });
}

export function drawDesk(s: DeskState) {
  const c = canvas?.getContext("2d");
  if (!c || !texture) return;
  c.fillStyle = "#2b343a";
  c.fillRect(0, 0, 1024, 256);
  // Speedometer, red past the limit, and the recorder's counter under it.
  dial(c, 110, 96, 76, "km/h", s.kmh, 160, 16, s.limit);
  c.fillStyle = "#111";
  c.fillRect(84, 182, 52, 22);
  c.fillStyle = "#ffd447";
  c.font = mono(16, 800);
  c.textAlign = "center";
  c.fillText(String(Math.round(s.kmh)).padStart(3, "0"), 110, 199);
  c.textAlign = "left";
  const notchName = s.notch > 0 ? `P${s.notch}` : s.notch === 0 ? "N" : s.notch <= -5 ? "EB" : `B${-s.notch}`;
  screen(c, 300, `DDU  ${s.cls}`, [
    ["SPEED", `${Math.round(s.kmh)} km/h`, s.kmh > s.limit + 3 ? "#ff5a5a" : undefined],
    ["LIMIT", `${s.limit} km/h`, "#ffd447"],
    ["NOTCH", notchName, s.notch < 0 ? "#ff9f1c" : s.notch > 0 ? "#2ec4b6" : undefined],
    ["SIGNAL", s.sigText || "-", s.sigColor],
    ["TIME", s.clock],
  ]);
  screen(c, 560, s.diesel ? "ENGINE" : "TRACTION", [
    ["TE", `${Math.round(s.teKn)} kN`],
    s.diesel ? ["ENGINE", s.panto ? "RUN" : "STOP", s.panto ? "#2bd46a" : "#ff5a5a"] : ["LINE", `${s.kv.toFixed(1)} kV`, s.kv > 1 ? "#2bd46a" : "#ff5a5a"],
    ["MR", `${s.mr.toFixed(1)} kg`, s.mr < 6 ? "#ff5a5a" : undefined],
    ["BP", `${s.bp.toFixed(1)} kg`],
    ["BC", `${s.bc.toFixed(1)} kg`, s.bc > 0.3 ? "#ff9f1c" : undefined],
  ]);
  dial(c, 866, 62, 46, "BP", s.bp, 10, 10);
  dial(c, 966, 62, 46, "BC", s.bc, 5, 10);
  const lamps: [string, boolean, string][] = [
    [s.diesel ? "ENGINE" : "PANTO", s.panto, "#2bd46a"],
    ["VCB", s.vcb, "#2bd46a"],
    ["SAND", s.sand, "#f2b705"],
    ["SLIP", s.slip, "#ff3b30"],
    ["BRAKE", s.bc > 0.3, "#ff3b30"],
    ["HEAD", s.head, "#4cc9f0"],
  ];
  lamps.forEach(([name, on, col], i) => {
    const x = 832 + (i % 3) * 62;
    const y = 140 + Math.floor(i / 3) * 52;
    c.fillStyle = on ? col : "#3a4247";
    if (on) {
      c.shadowColor = col;
      c.shadowBlur = 12;
    }
    c.beginPath();
    c.arc(x, y, 11, 0, Math.PI * 2);
    c.fill();
    c.shadowBlur = 0;
    c.fillStyle = "#c9ced4";
    c.font = "800 10px system-ui";
    c.textAlign = "center";
    c.fillText(name, x, y + 26);
    c.textAlign = "left";
  });
  c.fillStyle = "#1a1f23";
  c.fillRect(260, 196, 520, 44);
  c.fillStyle = "#c9ced4";
  c.font = "800 13px system-ui";
  c.fillText("HEAD LIGHT  FLASHER  WIPER  HORN  SANDER  VCB  PANTO  EMERG", 272, 223);
  texture.needsUpdate = true;
}
