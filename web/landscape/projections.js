// The projections, each defined once, for the species, their labels, the
// frame and the pointer alike (a new one needs only an entry here, and in
// main.js's point shader, which places the species on the GPU):
// shared by main.js and cut.worker.js, which places the species in view
// for the cut itself, off the page's thread.
// `place(x, y, z, out)` takes a point of the sphere already turned (see
// turn: x towards the viewer, y to the right, z up) to out = [x, y, depth]
// on a projection of radius 1, y downwards, depth how squarely the surface
// faces the line of sight there (1 facing it, 0 edge-on), and returns 1
// where the projection shows it, −1 where it lies behind a globe (out then
// where it shows through), 0 where it is not shown; `invert(X, Y, out,
// side)` the other way, a point of the projection back to out = [x, y, z]
// on the sphere, on the near side or (side −1) the far one, or false off
// it; `scale(side)` the radius that fits it in a frame `side` across;
// `centre` its magnification at the centre; `depth(x)` the depth of a point
// of the sphere x towards the viewer; `within(dx, dy, f)` whether a
// point that far from the centre is inside the outline, `f` its half side
// (see onScreen, which adds the window);
// `outline(ctx, cx, cy, f)` the frame's path. Mercator: cut at the
// latitude that makes it square (±85.05°, as web maps are), 2π a side, in
// a square frame; its y, −ln tan(π/4 + φ/2), is −atanh(sin φ), the sine
// being the point's z, and it is cut where that sine passes tanh(π).
export const MAX_LAT = 2 * Math.atan(Math.exp(Math.PI)) - Math.PI / 2, MAX_Z = Math.tanh(Math.PI);
const round = {
  within: (dx, dy, f) => dx * dx + dy * dy <= f * f,
  outline: (ctx, cx, cy, f) => ctx.arc(cx, cy, f, 0, 2 * Math.PI),
};
const square = {
  within: (dx, dy, f) => Math.abs(dx) <= f && Math.abs(dy) <= f,
  outline: (ctx, cx, cy, f) => ctx.rect(cx - f, cy - f, 2 * f, 2 * f),
};
// A globe in a round frame, seen from `D` radii from its centre (a central
// projection, as Giant Shoulders' globe), or from afar (D infinite:
// orthographic). From D, the near side swells (F / (D − 1), 1.22× at 5)
// and the far side shrinks, so the globe reads as a ball; the eye sees a
// cap a little less than a hemisphere (to x = 1 / D), and F = √(D² − 1)
// keeps its outline at radius 1, as orthographic's.
export const PERSPECTIVE = 5;
function globe(D) {
  const ortho = !Number.isFinite(D), F = ortho ? 1 : Math.sqrt(D * D - 1), horizon = ortho ? 0 : 1 / D;
  // (a line of sight meets the sphere at the same angle going in and coming
  // out, so the far side shares this with the near one)
  const depth = ortho ? (x) => Math.min(1, Math.abs(x))
    : (x) => Math.min(1, Math.abs(D * x - 1) / Math.sqrt(1 + D * D - 2 * D * x));
  return {
    ...round,
    scale: (side) => side / 2,
    centre: ortho ? 1 : F / (D - 1),
    depth,
    place(x, y, z, out) {
      const k = ortho ? 1 : F / (D - x);
      out[0] = k * y; out[1] = -k * z; out[2] = depth(x);
      return x > horizon ? 1 : -1;
    },
    // (along the line of sight through (X, Y), where it meets the sphere:
    // the nearer of the two points, or the farther)
    invert(X, Y, out, side = 1) {
      const r2 = X * X + Y * Y;
      if (ortho) {
        if (r2 > 1) return false;
        out[0] = side * Math.sqrt(1 - r2); out[1] = X; out[2] = -Y;
        return true;
      }
      const q = r2 / (F * F), disc = 1 + q - q * D * D;
      if (disc < 0) return false;
      const x = (D * q + side * Math.sqrt(disc)) / (1 + q), k = (D - x) / F;
      out[0] = x; out[1] = X * k; out[2] = -Y * k;
      return true;
    },
  };
}
export const PROJECTIONS = {
  globe: globe(Infinity),
  perspective: globe(PERSPECTIVE),
  mercator: {
    ...square,
    scale: (side) => side / (2 * Math.PI),
    centre: 1,
    depth: () => 1,
    place(x, y, z, out) {
      if (!(Math.abs(z) <= MAX_Z)) return 0;
      out[0] = Math.atan2(y, x); out[1] = -Math.atanh(z); out[2] = 1;
      return 1;
    },
    invert(X, Y, out) {
      const lat = 2 * Math.atan(Math.exp(-Y)) - Math.PI / 2;
      if (Math.abs(X) > Math.PI || Math.abs(lat) > MAX_LAT) return false;
      out[0] = Math.cos(lat) * Math.cos(X); out[1] = Math.cos(lat) * Math.sin(X); out[2] = Math.sin(lat);
      return true;
    },
  },
};
// The sphere turned by `lon` about its axis and then tilted by `lat`
// (radians), so that the point then at longitude and latitude 0 faces the
// viewer: the point (px, py, pz) turned into `out`, in the axes of point
// above.
export function turn({ lon, lat }, px, py, pz, out) {
  const cl = Math.cos(lon), sl = Math.sin(lon), cp = Math.cos(lat), sp = Math.sin(lat);
  const a = px * cl + py * sl;
  out[0] = a * cp + pz * sp; out[1] = -px * sl + py * cl; out[2] = -a * sp + pz * cp;
}
// (turn undone: a point in the viewer's axes back to the sphere's)
export function unturn({ lon, lat }, x, y, z, out) {
  const cl = Math.cos(lon), sl = Math.sin(lon), cp = Math.cos(lat), sp = Math.sin(lat);
  const a = x * cp - z * sp;
  out[0] = a * cl - y * sl; out[1] = a * sl + y * cl; out[2] = x * sp + z * cp;
}
// (whether a point (dx, dy) from the view's centre shows: inside the
// projection's outline, `frame` from the centre, and inside the window,
// `hw` and `hh` from it; both by `pad` less)
export const onScreen = (p, view, dx, dy, pad = 0) =>
  Math.abs(dx) <= view.hw - pad && Math.abs(dy) <= view.hh - pad && p.within(dx, dy, view.frame - pad);
// The species (unit vectors ux, uy, uz) as projection `p` draws them, in
// `view` (lon, lat, and r, cx, cy, frame, hw, hh in its units), into `front`
// those on the near side that show (see onScreen), 1 each, and where (`sx`,
// `sy`), and with `back` (else null) those behind the globe likewise; the
// others 0.
export function projectAll(p, view, ux, uy, uz, front, back, sx, sy) {
  const out = [0, 0, 0], { r, cx, cy } = view, n = ux.length;
  const cl = Math.cos(view.lon), sl = Math.sin(view.lon), cp = Math.cos(view.lat), sp = Math.sin(view.lat);
  front.fill(0);
  back?.fill(0);
  for (let k = 0; k < n; k++) {
    const x = ux[k], y = uy[k], z = uz[k], a = x * cl + y * sl;
    const side = p.place(a * cp + z * sp, -x * sl + y * cl, -a * sp + z * cp, out);
    if (side === 0 || (side < 0 && !back)) continue;
    const dx = r * out[0], dy = r * out[1];
    if (!onScreen(p, view, dx, dy)) continue;
    (side > 0 ? front : back)[k] = 1;
    sx[k] = cx + dx; sy[k] = cy + dy;
  }
}
