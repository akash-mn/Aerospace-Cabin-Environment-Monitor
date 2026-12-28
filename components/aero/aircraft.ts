import * as T from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
type V = [number, number, number];
const pi = Math.PI;
export const centers = [-5.55, -0.15, 5.25];
// Axis X runs from radome to tail. Angles are measured from the crown.
// Each station describes radius and vertical offset in model units.
const stations = [
  [-12.8, 0.02, -0.35],
  [-12.72, 0.29, -0.34],
  [-12.48, 0.56, -0.3],
  [-12.1, 0.8, -0.21],
  [-11.64, 1.02, -0.14],
  [-10.98, 1.29, -0.04],
  [-10.25, 1.42, 0],
  [-9.4, 1.46, 0],
  [7.8, 1.46, 0],
  [8.6, 1.41, 0.026],
  [9.7, 1.16, 0.16],
  [10.9, 0.78, 0.36],
  [12.35, 0.37, 0.57],
  [13.2, 0.12, 0.67],
];
function hull(x: number, a: number, lift = 0): V {
  const i = stations.findIndex((s) => s[0] >= x);
  const [x1, r1, h1] = stations[Math.max(1, i) - 1],
    [x2, r2, h2] = stations[Math.max(1, i)];
  const t = (x - x1) / (x2 - x1),
    r = r1 + (r2 - r1) * t + lift;
  return [x, h1 + (h2 - h1) * t + r * Math.cos(a), r * Math.sin(a)];
}
export function buildAirframe() {
  const paints = new Map<string, T.BufferGeometry[]>();
  const white = "#e0ecf9",
    metal = "#90a9c4",
    blue = "#183754",
    dark = "#10283e",
    mint = "#20d9bf";
  function put(name: string, geo: T.BufferGeometry, at?: V, rot?: V) {
    if (rot) geo.rotateX(rot[0]).rotateY(rot[1]).rotateZ(rot[2]);
    if (at) geo.translate(...at);
    if (!paints.has(name)) paints.set(name, []);
    const plain = geo.index ? geo.toNonIndexed() : geo;
    plain.deleteAttribute("uv");
    if (!plain.attributes.normal) plain.computeVertexNormals();
    paints.get(name)!.push(plain);
    if (plain !== geo) geo.dispose();
  }
  function box(name: string, size: V, pos: V, r = 0, rot?: V) {
    put(
      name,
      r ? new RoundedBoxGeometry(...size, 1, r) : new T.BoxGeometry(...size),
      pos,
      rot,
    );
  }
  function line(name: string, pts: V[], r = 0.012) {
    put(
      name,
      new T.TubeGeometry(
        new T.CatmullRomCurve3(pts.map((p) => new T.Vector3(...p))),
        Math.max(4, pts.length * 2),
        r,
        5,
        false,
      ),
    );
  }
  function patch(name: string, fn: (u: number, v: number) => V, n = 1, m = 1) {
    const g = new T.BufferGeometry(),
      xyz: number[] = [],
      idx: number[] = [];
    for (let j = 0; j <= m; j++)
      for (let i = 0; i <= n; i++) {
        xyz.push(...fn(i / n, j / m));
        const k = j * (n + 1) + i;
        if (i < n && j < m)
          idx.push(k, k + 1, k + n + 1, k + n + 1, k + 1, k + n + 2);
      }
    g.setAttribute("position", new T.Float32BufferAttribute(xyz, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    put(name, g);
  }
  function skin(paint: string, x: number, y: number, a = 0, b = 2 * pi, o = 0) {
    patch(
      paint,
      (u, v) => hull(x + (y - x) * u, a + (b - a) * v, o),
      Math.ceil((y - x) * 6),
      Math.max(1, Math.ceil((b - a) * 14)),
    );
  }
  skin(white, -12.8, -8.25);
  skin(white, 7.95, 13.2);
  skin(white, -8.25, 7.95, 1.43, 2 * pi - 1.43);
  for (const x of [-8.25, 7.95]) {
    patch(metal, (u, v) => hull(x, v * 2 * pi, -u * 1.46), 1, 72);
    skin(metal, x - 0.026, x + 0.026);
  }
  skin(metal, -12.14, -12.115);
  skin(dark, -12.8, -12.78);
  box(dark, [16.24, 0.11, 2.75], [-0.15, -0.46, 0]);
  for (const sign of [-1, 1]) {
    // Cockpit glazing, sealed entry doors, belt stripe and portholes.
    for (const [from, to, lo, hi] of [
      [0, 0.48, -11.86, -11.5],
      [0.57, 0.93, -11.5, -10.98],
      [1.04, 1.24, -10.98, -10.42],
    ]) {
      patch(
        "#0a223a",
        (u, v) =>
          hull(
            lo + (hi - lo) * u + 0.4 * (1 - v),
            sign * (from + (to - from) * u + 0.34 * v * (1 - 0.55 * from)),
            0.028,
          ),
        10,
        6,
      );
    }
    skin(blue, -11.3, 10.8, sign * 1.87, sign * 2.03, 0.013);
    skin(mint, -11.22, 10.8, sign * 2.035, sign * 2.09, 0.017);
    skin(metal, -8.24, 7.94, sign * 1.433, sign * 1.485, 0.014);
    for (let i = 0; i < 34; i++) {
      const x = -8 + i * 0.475;
      box(metal, [0.247, 0.287, 0.04], [x, -0.205, sign * 1.45], 0.02);
      box("#112940", [0.181, 0.222, 0.056], [x, -0.2, sign * 1.46], 0.026);
    }
    for (const x of [-9.14, 8.46]) {
      const edge: V[] = [];
      for (let i = 0; i <= 48; i++) {
        const t = (pi * 2 * i) / 48,
          sq = (n: number) => Math.sign(n) * Math.pow(Math.abs(n), 0.32);
        edge.push(
          hull(
            x + sq(Math.cos(t)) * 0.39,
            sign * (1.52 + 0.57 * sq(Math.sin(t))),
            0.023,
          ),
        );
      }
      line(metal, edge, 0.021);
      skin(blue, x - 0.113, x + 0.11, sign * 1.255, sign * 1.435, 0.044);
      skin(metal, x - 0.12, x + 0.14, sign * 1.61, sign * 1.648, 0.046);
    }
    // Tapered wing panels with separate upper and lower surfaces.
    const wing = (u: number, v: number, o = 0): V => {
      const t = u ** 0.84;
      return [
        -3.07 + 8.36 * u + v * (5.44 - 4.4 * t),
        -0.68 + u * 0.94 + 0.16 * Math.sin(v * pi) * (1 - u) + o,
        sign * (1 + 9.64 * u),
      ];
    };
    patch("#b6cce1", (u, v) => wing(u, v), 26, 12);
    patch(metal, (u, v) => wing(u, v, -0.22 * (1 - u) - 0.04), 18, 6);
    for (const v of [0, 1])
      patch(metal, (u, k) => wing(u, v, -k * (0.22 * (1 - u) + 0.04)), 22);
    for (const v of [0.09, 0.72, 0.95])
      line(
        "#6c869f",
        Array.from({ length: 19 }, (_, i) => wing(i / 18, v, 0.006)),
        0.012,
      );
    for (const x of [0.22, 0.42, 0.65, 0.81])
      line("#7792ad", [wing(x, 0.715, 0.012), wing(x, 1, 0.012)], 0.012);
    for (const x of [0.24, 0.43, 0.62]) {
      const [px, py, pz] = wing(x, 0.94, -0.18);
      put(white, new T.SphereGeometry(1, 16, 10).scale(0.64, 0.09, 0.09), [
        px,
        py,
        pz,
      ]);
    }
    const end = (u: number, v: number): V => [
      5.29 + 1.02 * u + v * (1.04 - 0.72 * u),
      0.26 + 1.04 * u,
      sign * (10.64 + u * 0.48),
    ];
    patch(blue, end, 6);
    patch(mint, (u, v) => end(0.6 + 0.24 * u, v));
    put(
      sign === 1 ? "#ff7862" : "#37fcd4",
      new T.SphereGeometry(0.071),
      end(0, 0),
    );
    patch(
      white,
      (u, v) => [
        9.42 + 3.0 * u + v * (2.54 - 1.83 * u),
        0.48 + u * 0.6,
        sign * (0.16 + 4.06 * u),
      ],
      6,
    );
    patch(
      metal,
      (u, v) => [
        9.42 + 3 * u + (0.77 + 0.034 * v) * (2.54 - 1.83 * u),
        0.492 + u * 0.6,
        sign * (0.16 + 4.06 * u),
      ],
      6,
    );
    patch(
      blue,
      (u, v) => [
        9.3 + 1.66 * u + v * (3.44 - 2.44 * u),
        1.14 + 3.1 * u,
        sign * (0.115 - 0.08 * u),
      ],
      8,
    );
    for (const [a, b, c] of [
      [0.23, 0.42, mint],
      [0.5, 0.56, white],
    ] as const) {
      patch(
        c,
        (i, v) => {
          const u = a + (b - a) * i + v * 0.32;
          return [
            9.3 + 1.66 * u + v * (3.44 - 2.44 * u),
            1.14 + 3.1 * u,
            sign * (0.121 - 0.08 * u),
          ];
        },
        6,
        6,
      );
    }
    // Turbofan core, nacelle, fan disk, swept blades and pylon.
    const z = sign * 3.81,
      y = -1.22;
    box(metal, [2, 0.82, 0.22], [-0.82, -0.72, z], 0.08, [0, 0, 0.15]);
    const barrel = (
      paint: string,
      a: number,
      b: number,
      r1: number,
      r2: number,
    ) =>
      put(
        paint,
        new T.CylinderGeometry(r2, r1, b - a, 48),
        [(a + b) * 0.5, y, z],
        [0, 0, -pi / 2],
      );
    barrel(metal, -2.49, 0.51, 0.805, 0.49);
    barrel(white, -2.74, -0.49, 0.85, 0.73);
    barrel(blue, -2.81, -2.32, 0.844, 0.85);
    barrel(dark, -2.91, -2.81, 0.77, 0.83);
    put(
      white,
      new T.TorusGeometry(0.787, 0.068, 10, 56),
      [-2.88, y, z],
      [0, pi / 2, 0],
    );
    for (let j = 0; j < 22; j++) {
      const a = (j * 2 * pi) / 22;
      patch(
        "#425c76",
        (u, v) => [
          -2.915,
          0.0 + y + (0.14 + u * 0.55) * Math.cos(a + 0.16 * v - 0.39 * u),
          z + (0.14 + u * 0.55) * Math.sin(a + 0.16 * v - 0.39 * u),
        ],
        4,
      );
    }
    barrel(metal, -3.04, -2.92, 0.056, 0.18);
    barrel(dark, 0.49, 0.91, 0.36, 0.17);
  }
  // Tail fin top and swept leading edge.
  patch(
    blue,
    (u, v) => [
      9.3 + 1.66 * u,
      1.14 + 3.1 * u,
      (0.115 - 0.08 * u) * (v * 2 - 1),
    ],
    8,
  );
  patch(
    metal,
    (u, v) => [
      12.74 - 0.78 * u,
      1.14 + 3.1 * u,
      (0.115 - 0.08 * u) * (v * 2 - 1),
    ],
    8,
  );
  for (let k = 0; k < 3; k++) {
    const x = centers[k],
      c = "area" + k,
      seat = "seat" + k;
    box(c, [5.34, 0.043, 2.74], [x, -0.379, 0]);
    for (const sign of [-1, 1]) {
      box(c, [5.35, 0.045, 0.051], [x, 0.21, 1.438 * sign]);
      box(c, [5.27, 0.053, 0.043], [x, -0.344, 0.235 * sign]);
    }
    for (let i = 0; i < 6; i++) {
      const sx = x + (i - 2.5) * 0.86;
      for (const side of [-1, 1]) {
        box(dark, [0.52, 0.1, 1.08], [sx, -0.208, 0.802 * side]);
        for (let j = 0; j < 3; j++) {
          const z = side * (0.414 + j * 0.38);
          box(seat, [0.42, 0.108, 0.346], [sx, -0.087, z], 0.045);
          box(
            seat,
            [0.147, 0.65, 0.346],
            [sx + 0.205, 0.15, z],
            0.048,
            [0, 0, -0.11],
          );
          box(
            c,
            [0.146, 0.152, 0.271],
            [sx + 0.212, 0.414, z],
            0.039,
            [0, 0, -0.11],
          );
          box(metal, [0.39, 0.033, 0.032], [sx, 0.053, z - side * 0.174]);
        }
      }
    }
  }
  const result = new T.Group();
  for (const [color, geos] of paints) {
    const zone = color.startsWith("area") || color.startsWith("seat");
    const geo = mergeGeometries(geos);
    const material = new T.MeshStandardMaterial({
      color: zone ? mint : color,
      roughness: 0.56,
      metalness: zone ? 0.16 : 0.24,
      side: T.DoubleSide,
    });
    const mesh = new T.Mesh(geo, material);
    mesh.name = color;
    result.add(mesh);
    geos.forEach((g) => g.dispose());
  }
  return result;
}
