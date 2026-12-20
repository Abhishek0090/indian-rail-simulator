import type { RouteId } from "./routes";

/**
 * A schematic map of the Indian Rail Simulator lines: the west coast from Goa to Nashik, with north and central India
 * (Delhi-Agra, and Mumbai to Prayagraj and Sultanpur) in an inset.
 * Positions are real latitudes and longitudes of the main stations, simplified; not a survey map.
 */

type LatLon = [number, number];

/** Main stations along each line, in route order. */
const LINES: Record<RouteId, LatLon[]> = {
  mumbai: [
    [19.235, 73.13],
    [19.19, 72.97],
    [19.07, 72.88],
    [18.94, 72.835],
  ],
  ghat: [
    [18.94, 72.835],
    [19.235, 73.13],
    [18.91, 73.32],
    [18.75, 73.41],
    [18.53, 73.87],
  ],
  agra: [
    [28.588, 77.254],
    [28.41, 77.31],
    [27.48, 77.67],
    [27.157, 77.99],
  ],
  konkan: [
    [17.53, 73.52],
    [16.99, 73.31],
    [16.55, 73.5],
    [16.01, 73.69],
    [15.27, 73.96],
  ],
  dudhsagar: [
    [15.27, 73.96],
    [15.35, 74.24],
    [15.4, 74.33],
    [15.46, 74.51],
  ],
  nashik: [
    [19.235, 73.13],
    [19.64, 73.48],
    [19.7, 73.56],
    [19.95, 73.84],
  ],
  prayagraj: [
    [19.07, 72.89],
    [19.235, 73.13],
    [19.65, 73.47],
    [19.95, 73.84],
    [20.25, 74.44],
    [21.05, 75.79],
    [21.82, 76.35],
    [22.61, 77.77],
    [23.27, 77.41],
    [24.17, 78.19],
    [25.44, 78.55],
    [25.31, 79.85],
    [25.48, 80.33],
    [25.06, 81.09],
    [25.45, 81.83],
    [25.91, 82.0],
    [26.27, 82.07],
  ],
};

const CITIES: { name: string; at: LatLon; dx?: number; dy?: number; anchor?: "start" | "end" }[] = [
  { name: "Mumbai", at: [18.94, 72.835], dx: -8, anchor: "end" },
  { name: "Kalyan", at: [19.235, 73.13], dx: 8 },
  { name: "Pune", at: [18.53, 73.87], dx: 8 },
  { name: "Nashik", at: [19.95, 73.84], dx: -8, anchor: "end" },
  { name: "Chiplun", at: [17.53, 73.52], dx: 8 },
  { name: "Ratnagiri", at: [16.99, 73.31], dx: -8, anchor: "end" },
  { name: "Madgaon", at: [15.27, 73.96], dx: -8, anchor: "end" },
  { name: "Londa", at: [15.46, 74.51], dx: 8 },
];

/** The coast north to south, for the sea on the left. */
const COAST: LatLon[] = [
  [20.6, 72.88],
  [20.0, 72.74],
  [19.45, 72.8],
  [19.0, 72.8],
  [18.6, 72.9],
  [18.1, 73.0],
  [17.6, 73.12],
  [17.0, 73.26],
  [16.4, 73.38],
  [15.9, 73.6],
  [15.45, 73.8],
  [15.0, 73.96],
  [14.6, 74.08],
];

// Main map: lat 14.6..20.6, lon 72.4..75.0 into a 300 x 400 box.
const W = 300;
const H = 400;
const main = ([lat, lon]: LatLon) => [((lon - 72.4) / (75.0 - 72.4)) * W, ((20.6 - lat) / (20.6 - 14.6)) * H] as const;
// Inset for north and central India: lat 18.6..29.0, lon 72.4..82.8 into a 100 x 120 box at the top right.
const IX = 196;
const IY = 8;
const inset = ([lat, lon]: LatLon) => [IX + ((lon - 72.4) / (82.8 - 72.4)) * 96, IY + ((29.0 - lat) / (29.0 - 18.6)) * 120] as const;
/** Lines drawn in the inset (the rest are on the main map). */
const NORTH: RouteId[] = ["agra", "prayagraj"];

const path = (pts: LatLon[], proj: (p: LatLon) => readonly [number, number]) => pts.map((p, i) => `${i ? "L" : "M"}${proj(p).map((v) => v.toFixed(1)).join(" ")}`).join(" ");

export function RouteMap({ selected, onPick, names }: { selected: RouteId; onPick: (id: RouteId) => void; names: Record<RouteId, string> }) {
  const sea = `${path(COAST, main)} L 0 ${H} L 0 0 Z`;
  return (
    <svg className="ym-map" viewBox={`0 0 ${W} ${H}`} role="group" aria-label="Map of the routes">
      <rect width={W} height={H} className="ym-map-land" />
      <path d={sea} className="ym-map-sea" />
      <text x={16} y={H - 60} className="ym-map-sea-label">
        Arabian Sea
      </text>
      {(Object.keys(LINES) as RouteId[])
        .filter((id) => !NORTH.includes(id))
        .map((id) => (
          <g key={id} className={selected === id ? "ym-map-line on" : "ym-map-line"} onClick={() => onPick(id)}>
            <title>{names[id]}</title>
            <path d={path(LINES[id], main)} className="hit" />
            <path d={path(LINES[id], main)} />
          </g>
        ))}
      {CITIES.map((c) => {
        const [x, y] = main(c.at);
        return (
          <g key={c.name} className="ym-map-city">
            <circle cx={x} cy={y} r={3.4} />
            <text x={x + (c.dx ?? 6)} y={y + (c.dy ?? 4)} textAnchor={c.anchor ?? "start"}>
              {c.name}
            </text>
          </g>
        );
      })}
      {/* North and central India: Delhi-Agra, and Mumbai to Prayagraj and Sultanpur. */}
      <rect x={IX - 4} y={IY - 4} width={104} height={128} rx={8} className="ym-map-inset" />
      {NORTH.map((id) => (
        <g key={id} className={selected === id ? "ym-map-line on" : "ym-map-line"} onClick={() => onPick(id)}>
          <title>{names[id]}</title>
          <path d={path(LINES[id], inset)} className="hit" />
          <path d={path(LINES[id], inset)} />
        </g>
      ))}
      {(
        [
          ["Delhi", LINES.agra[0], 5, "start"],
          ["Agra", LINES.agra[3], -5, "end"],
          ["Mumbai", LINES.prayagraj[0], 5, "start"],
          ["Jhansi", LINES.prayagraj[10], -5, "end"],
          ["Prayagraj", LINES.prayagraj[14], -5, "end"],
          ["Sultanpur", LINES.prayagraj[16], -5, "end"],
        ] as [string, LatLon, number, "start" | "end"][]
      ).map(([name, at, dx, anchor]) => {
        const [x, y] = inset(at);
        return (
          <g key={name} className="ym-map-city">
            <circle cx={x} cy={y} r={3} />
            <text x={x + dx} y={y + 4} textAnchor={anchor}>
              {name}
            </text>
          </g>
        );
      })}
      <text x={IX + 48} y={IY + 134} textAnchor="middle" className="ym-map-note">
        North and central India
      </text>
    </svg>
  );
}
