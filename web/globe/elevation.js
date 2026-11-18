// The elevation: the species' density on the sphere, as Sewall Wright's
// landscapes rise where the forms are many: each species a Gaussian bump of
// lines.smoothing (an angle, in degrees) about it, summed on a grid of DEM_CELL (longitude by
// latitude). Separable: first along each parallel, the bump as wide in
// longitude as the parallel is short (round the antimeridian; near the poles
// the whole parallel), then along the meridians (none past the poles). No
// share of a cell's area enters, so the small cells near the poles make no
// false peaks. Its lines (lines.count of them) rise geometrically, or
// evenly (lines.spacing), from lines.lowest × the median elevation, by area
// (lower, wider hills that run into each other), to the highest, every
// lines.index-th an index line (none at 0), as the elevation panel says
// (see main.js: remake).
// The lines on it traced once on the sphere, on its own grid (its cells'
// centres, round the antimeridian), whenever it or its levels change (see
// sphereLines): marching squares at each level, a saddle settled by the
// cell's mean, the cells' pieces joined into lines (see traceLevel); a ring
// at most REFINE cells across, round a summit, traced again on a grid
// REFINE_TIMES finer over its box and a cell round it, the elevation
// bicubic there (see gridElevation), so that it reads round. Each line
// drawn as a smooth curve through its points (see smoothLine).

export const DEM_CELL = Math.PI / 360;
export const DEM_LON = 720, DEM_LAT = 360;
export const cosLat = (j) => Math.cos((j + 0.5) * DEM_CELL - Math.PI / 2);
export function makeDem(ux, uy, uz, shows, smoothing) {
  const n = ux.length, sigma = (smoothing * Math.PI) / 180;
  const count = new Float64Array(DEM_LON * DEM_LAT);
  for (let k = 0; k < n; k++) {
    if (!shows(k)) continue;
    const i = Math.min(DEM_LON - 1, Math.floor((Math.atan2(uy[k], ux[k]) + Math.PI) / DEM_CELL));
    const j = Math.min(DEM_LAT - 1, Math.floor((Math.asin(Math.max(-1, Math.min(1, uz[k]))) + Math.PI / 2) / DEM_CELL));
    count[j * DEM_LON + i]++;
  }
  // (a Gaussian of `sigma` cells, its peak 1, at most `max` cells either side)
  const bump = (sigma, max) => {
    const r = Math.min(max, Math.ceil(3 * sigma));
    return Float64Array.from({ length: 2 * r + 1 }, (_, t) => Math.exp(-0.5 * ((t - r) / sigma) ** 2));
  };
  const along = new Float64Array(DEM_LON * DEM_LAT);
  for (let j = 0; j < DEM_LAT; j++) {
    const w = bump(sigma / DEM_CELL / Math.max(1e-3, cosLat(j)), (DEM_LON - 1) / 2 | 0), r = (w.length - 1) / 2;
    const row = j * DEM_LON;
    for (let i = 0; i < DEM_LON; i++) {
      const c = count[row + i];
      if (!c) continue;
      for (let t = -r; t <= r; t++) along[row + ((i + t) % DEM_LON + DEM_LON) % DEM_LON] += c * w[t + r];
    }
  }
  const out = new Float32Array(DEM_LON * DEM_LAT), w = bump(sigma / DEM_CELL, DEM_LAT), r = (w.length - 1) / 2;
  for (let j = 0; j < DEM_LAT; j++) for (let t = -r; t <= r; t++) {
    const jj = j + t;
    if (jj < 0 || jj >= DEM_LAT) continue;
    const wt = w[t + r];
    for (let i = 0; i < DEM_LON; i++) out[j * DEM_LON + i] += wt * along[jj * DEM_LON + i];
  }
  return out;
}
// The levels of the lines on `dem`: `count` of them, rising geometrically,
// or evenly (`spacing`), from `lowest` × its median, by area, to its top.
// (the elevation's median, by area, and its top: once per elevation)
const ranges = new WeakMap();
export function demLevels(dem, { count, lowest, spacing }) {
  if (!ranges.has(dem)) {
    const order = Array.from(dem.keys()).sort((a, b) => dem[a] - dem[b]);
    const area = (c) => cosLat(Math.floor(c / DEM_LON));
    let total = 0, half = 0, median = 0;
    for (const c of order) total += area(c);
    for (const c of order) if ((half += area(c)) >= total / 2) { median = dem[c]; break; }
    ranges.set(dem, { median, top: dem[order[order.length - 1]] });
  }
  const { median, top } = ranges.get(dem), low = Math.min(top * 0.99, Math.max(lowest * median, top * 1e-3));
  const even = spacing === "even";
  return Array.from({ length: count }, (_, t) => (even ? low + (top - low) * (t / count) : low * (top / low) ** (t / count)));
}
// (the elevation, bicubic between the cells'
// centres, Catmull-Rom on the 4 × 4 round it: smooth across the cells'
// sides, so that the lines do not bend at each, as bilinear ones do when
// zoomed in; round the antimeridian, held at the poles' rows)
const catmullRom = (p0, p1, p2, p3, t) =>
  p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)));
// (at a point of the grid, x and y in cells from the first cell's centre)
export function gridElevation(dem, x, y) {
  y = Math.max(0, Math.min(DEM_LAT - 1.001, y));
  const i0 = Math.floor(x), j0 = Math.floor(y), fx = x - i0, fy = y - j0;
  const c0 = ((i0 - 1) % DEM_LON + DEM_LON) % DEM_LON, c1 = (c0 + 1) % DEM_LON, c2 = (c0 + 2) % DEM_LON, c3 = (c0 + 3) % DEM_LON;
  return catmullRom(demRow(dem, j0 - 1, c0, c1, c2, c3, fx), demRow(dem, j0, c0, c1, c2, c3, fx),
    demRow(dem, j0 + 1, c0, c1, c2, c3, fx), demRow(dem, j0 + 2, c0, c1, c2, c3, fx), fy);
}
// (along row j, held at the poles' rows, between columns c1 and c2)
function demRow(dem, j, c0, c1, c2, c3, fx) {
  const r = Math.max(0, Math.min(DEM_LAT - 1, j)) * DEM_LON;
  return catmullRom(dem[r + c0], dem[r + c1], dem[r + c2], dem[r + c3], fx);
}

const REFINE = 4, REFINE_TIMES = 6;
// (a line through `pts`, x, y, … in pixels, into `path`: a centripetal
// Catmull-Rom spline through every point, as cubic Béziers, which keeps to
// the crossings, rounds a ring of a few of them, and neither loops nor
// overshoots where they bunch, as they do at the cells' corners; points
// closer than half a pixel to the one before dropped. A ring closed.)
export function smoothLine(path, pts, ring) {
  const x = [], y = [];
  for (let k = 0; k < pts.length; k += 2) {
    const n = x.length;
    if (n && Math.hypot(pts[k] - x[n - 1], pts[k + 1] - y[n - 1]) < 0.5) continue;
    x.push(pts[k]); y.push(pts[k + 1]);
  }
  if (ring) while (x.length > 2 && Math.hypot(x[0] - x[x.length - 1], y[0] - y[y.length - 1]) < 0.5) { x.pop(); y.pop(); }
  const m = x.length;
  if (m < 2) return;
  path.moveTo(x[0], y[0]);
  if (m < 3) { path.lineTo(x[1], y[1]); return; }
  // (the point k, round a ring, held at an end of a line)
  const at = (k) => (ring ? ((k % m) + m) % m : Math.max(0, Math.min(m - 1, k)));
  const last = ring ? m : m - 1;
  for (let k = 0; k < last; k++) {
    const i0 = at(k - 1), i1 = at(k), i2 = at(k + 1), i3 = at(k + 2);
    const d1 = Math.sqrt(Math.hypot(x[i1] - x[i0], y[i1] - y[i0])), d2 = Math.sqrt(Math.hypot(x[i2] - x[i1], y[i2] - y[i1]));
    const d3 = Math.sqrt(Math.hypot(x[i3] - x[i2], y[i3] - y[i2]));
    let c1x = x[i1], c1y = y[i1], c2x = x[i2], c2y = y[i2];
    if (d1 > 1e-6) {
      const a = 2 * d1 * d1 + 3 * d1 * d2 + d2 * d2, b = 3 * d1 * (d1 + d2);
      c1x = (d1 * d1 * x[i2] - d2 * d2 * x[i0] + a * x[i1]) / b;
      c1y = (d1 * d1 * y[i2] - d2 * d2 * y[i0] + a * y[i1]) / b;
    }
    if (d3 > 1e-6) {
      const a = 2 * d3 * d3 + 3 * d3 * d2 + d2 * d2, b = 3 * d3 * (d3 + d2);
      c2x = (d3 * d3 * x[i1] - d2 * d2 * x[i3] + a * x[i2]) / b;
      c2y = (d3 * d3 * y[i1] - d2 * d2 * y[i3] + a * y[i2]) / b;
    }
    path.bezierCurveTo(c1x, c1y, c2x, c2y, x[i2], y[i2]);
  }
  if (ring) path.closePath();
}
// (the lines at elevation `lev` on a grid of nx × ny nodes `step` apart
// from (x0, y0), its values `v`: marching squares, the cells' pieces joined
// into lines by the sides they share; each { pts: x, y, …, ring, and its
// box: x0, y0, x1, y1 }. Each crossing found on `field(x, y)`, the
// elevation between the nodes, by a few steps of regula falsi along the
// cell's side from where the nodes' values put it: the lines then follow
// the smooth elevation, not the grid's straight steps between its nodes.)
export function traceLevel(v, x0, y0, step, nx, ny, lev, field) {
  // (how far from (ax, ay), its value va, towards (bx, by), vb, the side
  // crosses lev, as a share of it)
  const cross = (ax, ay, bx, by, va, vb) => {
    let lo = 0, hi = 1, flo = va - lev, fhi = vb - lev, t = flo / (flo - fhi);
    for (let it = 0; it < 4; it++) {
      const ft = field(ax + (bx - ax) * t, ay + (by - ay) * t) - lev;
      if (ft === 0) return t;
      if ((ft < 0) === (flo < 0)) { lo = t; flo = ft; fhi /= 2; } else { hi = t; fhi = ft; flo /= 2; }
      t = lo + (hi - lo) * flo / (flo - fhi);
    }
    return t;
  };
  // each piece's two ends, by the cell side each is on (2 × node: the side
  // to the right of the node, 2 × node + 1: the one below it)
  const at1 = new Int32Array(2 * nx * ny).fill(-1), at2 = new Int32Array(2 * nx * ny).fill(-1);
  const ends = [], xy = [];
  for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const a = j * nx + i, b = a + nx;
    const tl = v[a], tr = v[a + 1], bl = v[b], br = v[b + 1];
    const c = (tl >= lev ? 8 : 0) | (tr >= lev ? 4 : 0) | (br >= lev ? 2 : 0) | (bl >= lev ? 1 : 0);
    if (c === 0 || c === 15 || Number.isNaN(tl + tr + bl + br)) continue;
    const x = x0 + i * step, y = y0 + j * step;
    // the crossings on each side: top, right, bottom, left, each [side, x, y]
    const top = () => [2 * a, x + step * cross(x, y, x + step, y, tl, tr), y];
    const right = () => [2 * (a + 1) + 1, x + step, y + step * cross(x + step, y, x + step, y + step, tr, br)];
    const bottom = () => [2 * b, x + step * cross(x, y + step, x + step, y + step, bl, br), y + step];
    const left = () => [2 * a + 1, x, y + step * cross(x, y, x, y + step, tl, bl)];
    const seg = (p, q) => {
      const [ea, ax, ay] = p(), [eb, bx, by] = q(), k = ends.length / 2;
      ends.push(ea, eb); xy.push(ax, ay, bx, by);
      if (at1[ea] < 0) at1[ea] = k; else at2[ea] = k;
      if (at1[eb] < 0) at1[eb] = k; else at2[eb] = k;
    };
    const high = (tl + tr + bl + br) / 4 >= lev;
    switch (c) {
      case 1: case 14: seg(left, bottom); break;
      case 2: case 13: seg(bottom, right); break;
      case 3: case 12: seg(left, right); break;
      case 4: case 11: seg(top, right); break;
      case 6: case 9: seg(top, bottom); break;
      case 7: case 8: seg(left, top); break;
      case 5: if (high) { seg(left, top); seg(bottom, right); } else { seg(left, bottom); seg(top, right); } break;
      case 10: if (high) { seg(top, right); seg(left, bottom); } else { seg(left, top); seg(bottom, right); } break;
    }
  }
  // from each piece not yet taken, onwards through the side it ends on to
  // the piece across it, and back from its start
  // likewise; a line that comes back to its start is a ring
  const pieces = ends.length / 2, out = [], taken = new Uint8Array(pieces);
  const across = (k, e) => { const o = at1[e] === k ? at2[e] : at1[e]; return o >= 0 && !taken[o] ? o : -1; };
  for (let k0 = 0; k0 < pieces; k0++) {
    if (taken[k0]) continue;
    taken[k0] = 1;
    const fwd = [xy[4 * k0], xy[4 * k0 + 1], xy[4 * k0 + 2], xy[4 * k0 + 3]], back = [];
    let ring = false;
    for (let k = k0, e = ends[2 * k0 + 1]; ;) {
      const o = across(k, e);
      if (o < 0) { ring = k !== k0 && e === ends[2 * k0]; break; }
      taken[o] = 1;
      const far = ends[2 * o] === e ? 1 : 0;   // (its other end)
      fwd.push(xy[4 * o + 2 * far], xy[4 * o + 2 * far + 1]);
      e = ends[2 * o + far]; k = o;
    }
    if (!ring) {
      for (let k = k0, e = ends[2 * k0]; ;) {
        const o = across(k, e);
        if (o < 0) break;
        taken[o] = 1;
        const far = ends[2 * o] === e ? 1 : 0;
        back.push(xy[4 * o + 2 * far + 1], xy[4 * o + 2 * far]);   // (y, x: reversed below)
        e = ends[2 * o + far]; k = o;
      }
    }
    const pts = back.length ? [...back.reverse(), ...fwd] : fwd;
    let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
    for (let q = 0; q < pts.length; q += 2) {
      bx0 = Math.min(bx0, pts[q]); bx1 = Math.max(bx1, pts[q]); by0 = Math.min(by0, pts[q + 1]); by1 = Math.max(by1, pts[q + 1]);
    }
    out.push({ pts, ring, x0: bx0, y0: by0, x1: bx1, y1: by1 });
  }
  return out;
}
// The lines on the sphere, per level: each { xyz: its points as unit
// vectors, ring, and the cap holding it: its centre cx, cy, cz and its
// radius, an angle }; made again when the elevation or its levels
// change (contourSet emptied by makeLevels).
// (each point of a line, `xyz`, its significance: how far, in radians, the
// line strays from the chord that Douglas–Peucker draws in its stead, never
// more than the point's that split the line before it, so that the points
// at or above a tolerance are what Douglas–Peucker keeps at it; the ends
// always kept)
function significance(xyz) {
  const m = xyz.length / 3, sig = new Float32Array(m);
  sig[0] = sig[m - 1] = Infinity;
  const stack = [0, m - 1, Infinity];
  while (stack.length) {
    const cap = stack.pop(), b = stack.pop(), a = stack.pop();
    if (b - a < 2) continue;
    const ax = xyz[3 * a], ay = xyz[3 * a + 1], az = xyz[3 * a + 2];
    const dx = xyz[3 * b] - ax, dy = xyz[3 * b + 1] - ay, dz = xyz[3 * b + 2] - az, len2 = dx * dx + dy * dy + dz * dz;
    let far = -1, at = a + 1;
    for (let k = a + 1; k < b; k++) {
      const px = xyz[3 * k] - ax, py = xyz[3 * k + 1] - ay, pz = xyz[3 * k + 2] - az;
      const t = len2 > 0 ? Math.max(0, Math.min(1, (px * dx + py * dy + pz * dz) / len2)) : 0;
      const ex = px - t * dx, ey = py - t * dy, ez = pz - t * dz, d2 = ex * ex + ey * ey + ez * ez;
      if (d2 > far) { far = d2; at = k; }
    }
    const d = Math.min(cap, Math.sqrt(far));
    sig[at] = d;
    stack.push(a, at, d, at, b, d);
  }
  return sig;
}
export function sphereLines(dem, levels) {
  const W = DEM_LON, H = DEM_LAT, at = (x, y) => gridElevation(dem, x, y);
  // (the grid with its first column again after its last, so that the
  // lines run on across the antimeridian, cut there into two)
  const v = new Float32Array((W + 1) * H);
  for (let j = 0; j < H; j++) {
    v.set(dem.subarray(j * W, (j + 1) * W), j * (W + 1));
    v[j * (W + 1) + W] = dem[j * W];
  }
  // (a point of the grid, in cells, to the sphere)
  const toSphere = (pts) => {
    const xyz = new Float32Array((pts.length / 2) * 3);
    let sx = 0, sy = 0, sz = 0;
    for (let q = 0, k = 0; q < pts.length; q += 2, k += 3) {
      const lon = (pts[q] + 0.5) * DEM_CELL - Math.PI, lat = (pts[q + 1] + 0.5) * DEM_CELL - Math.PI / 2;
      const x = Math.cos(lat) * Math.cos(lon), y = Math.cos(lat) * Math.sin(lon), z = Math.sin(lat);
      xyz[k] = x; xyz[k + 1] = y; xyz[k + 2] = z;
      sx += x; sy += y; sz += z;
    }
    const norm = Math.hypot(sx, sy, sz) || 1;
    const cx = sx / norm, cy = sy / norm, cz = sz / norm;
    let cosR = 1;
    for (let k = 0; k < xyz.length; k += 3) cosR = Math.min(cosR, cx * xyz[k] + cy * xyz[k + 1] + cz * xyz[k + 2]);
    return { xyz, sig: significance(xyz), cx, cy, cz, radius: Math.acos(Math.max(-1, cosR)) };
  };
  return levels.map((lev) => {
    const out = [];
    for (const line of traceLevel(v, 0, 0, 1, W + 1, H, lev, at)) {
      if (line.ring && line.x1 - line.x0 < REFINE && line.y1 - line.y0 < REFINE) {
        const step = 1 / REFINE_TIMES, sx = line.x0 - 1, sy = line.y0 - 1;
        const mx = Math.ceil((line.x1 - line.x0 + 2) / step) + 1, my = Math.ceil((line.y1 - line.y0 + 2) / step) + 1;
        const fine = new Float32Array(mx * my);
        for (let j = 0; j < my; j++) for (let i = 0; i < mx; i++) fine[j * mx + i] = at(sx + i * step, sy + j * step);
        const again = traceLevel(fine, sx, sy, step, mx, my, lev, at);
        if (again.length && again.every((r) => r.ring)) {
          for (const r of again) out.push({ ...toSphere(r.pts), ring: true });
          continue;
        }
      }
      out.push({ ...toSphere(line.pts), ring: line.ring });
    }
    return out;
  });
}
