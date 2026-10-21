import { settings } from "./settings.js";
import { DATE_STEPS, oklchRgb, theme } from "./colors.js";

// The glow (see settings.showGlow), as of a screen lit from behind: the
// tree's band, from the ring its lines start on to the rim (`band`: the
// centre on screen, X and Y, and their radii, r0 and r1, in screen px),
// tinted behind its lines with their colors, behind all that is drawn in
// `ctx`, as far as w × h. It tints with what the lines stand for, not with
// their colors mixed, so that it shows no color the legend lacks: `tint`
// gives each line color's class (see draw), a category or, with `ramp`, a
// date's step on that ramp (see dateScale), and with `hues`, each
// category's hue; a color it lacks (grey, black) stands for none. The
// lines, `strokes` (see drawTree), are drawn on a grid of cells a few px
// wide, a line's width each, class by class, and how much of each cell they
// cover blurred (three passes of a box blur, nearly a Gaussian), glowBlur
// wide, so that the tint shades from one part of the tree to the next: a
// category's, the hue of the one that covers most round it; a date's, the
// ramp's hue at the dates' mean. Its chroma, as far as the lines round it
// agree (none where a third of them or fewer are of one category, or where
// two thirds stand for none; less as the dates spread), so that where they are mixed it
// goes grey, as their lines, and fainter (GLOW_GREY of its opacity where
// grey); its lightness always theme.glowL, apart enough from the lines' for
// any to stand out on it: light by day, dark by night. Its opacity, how many lines there are nearer it, GLOW_NEAR of
// glowBlur (all where they are dense, as settings.glowOpacity, little where
// one is alone), fading out over as far past the band's edges. The grid, drawn over the window, smooths out
// between cells. Without `paths` (null), the grid of the last drawing is
// drawn again.
const GLOW_NEAR = 0.25;
const GLOW_C = 0.07;   // the tint's OKLCH chroma where the lines agree
const GLOW_GREY = 0.4;
const glowGrid = document.createElement("canvas");
const glowCtx = glowGrid.getContext("2d", { willReadFrequently: true });
// its grid's arrays, kept from one frame to the next while the grid and the
// classes stay as many: { key, cover, across, image, used: the covers last
// written, to clear }
let glowKept = null;
export function drawGlow(ctx, paths, w, h, band, tint) {
  // cells half the nearer blur, so it spans two of them, from 2 to 8 px
  const blur = settings.glowBlur, near = blur * GLOW_NEAR, S = Math.max(2, Math.min(8, Math.round(near / 2)));
  const gw = Math.ceil(w / S), gh = Math.ceil(h / S);
  if (paths) glowOn(paths, gw, gh, S, blur, near, band, tint);
  ctx.save();
  ctx.globalCompositeOperation = "destination-over";
  ctx.globalAlpha = settings.glowOpacity;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(glowGrid, 0, 0, gw * S, gh * S);
  ctx.restore();
}
// (the grid, gw × gh cells of S px, worked out from `paths`)
function glowOn(paths, gw, gh, S, blur, near, band, { classes, hues, ramp }) {
  const n = gw * gh;
  if (glowGrid.width !== gw || glowGrid.height !== gh) [glowGrid.width, glowGrid.height] = [gw, gh];
  const g = glowCtx;
  // the paths by class (-1: none)
  const byClass = new Map();
  for (const [color, p] of paths) {
    const k = classes.get(color) ?? -1;
    if (!byClass.has(k)) byClass.set(k, []);
    byClass.get(k).push(p);
  }
  // how much of each cell the lines cover: per category, or of the dates,
  // all of them, times their step and its square (for their mean and
  // spread); then of none; then of any, to blur nearer. A cover no line
  // writes stays empty, and is neither cleared, blurred nor compared.
  const K = ramp ? 3 : hues.length, NONE = K, ANY = K + 1, key = `${gw}×${gh}×${K}`;
  if (glowKept?.key !== key) {
    glowKept = { key, cover: Array.from({ length: K + 2 }, () => new Float32Array(n)), across: new Float32Array(n),
      image: g.createImageData(gw, gh), used: new Uint8Array(K + 2) };
  }
  const { cover, across, image, used } = glowKept;
  for (let c = 0; c < K + 2; c++) if (used[c]) cover[c].fill(0);
  used.fill(0);
  g.lineWidth = S;
  for (const [k, paths] of byClass) {
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, gw, gh);
    g.setTransform(1 / S, 0, 0, 1 / S, 0, 0);
    for (const p of paths) g.stroke(p);
    const px = g.getImageData(0, 0, gw, gh).data;
    let any = false;
    for (let i = 0; i < n; i++) {
      const a = px[4 * i + 3] / 255;
      if (a === 0) continue;
      any = true;
      cover[ANY][i] += a;
      if (k < 0) cover[NONE][i] += a;
      else if (!ramp) cover[k][i] += a;
      else {
        cover[0][i] += a;
        cover[1][i] += a * k;
        cover[2][i] += a * k * k;
      }
    }
    if (!any) continue;
    used[ANY] = 1;
    if (k < 0) used[NONE] = 1;
    else if (!ramp) used[k] = 1;
    else used[0] = used[1] = used[2] = 1;
  }
  // (three passes of radius r: a standard deviation of about r cells)
  const wide = Math.max(1, Math.round(blur / S)), close = Math.max(1, Math.round(near / S));
  cover.forEach((v, c) => {
    if (used[c]) for (let pass = 0; pass < 3; pass++) boxBlur(v, across, gw, gh, c < ANY ? wide : close);
  });
  // (the categories with lines, in order: the others cover nothing, so are
  // never the most covered, or, all covering nothing, give no color either)
  const shown = [];
  for (let k = 0; k < (ramp ? 0 : K); k++) if (used[k]) shown.push(k);
  // (how far into the band a point at radius r is, 0 to 1 over `near` past its edges)
  const fade = (d) => Math.min(1, Math.max(0, 1 + d / near));
  const agree = (share) => Math.max(0, (3 * share - 1) / 2);
  const px = image.data, rgb = [0, 0, 0];
  px.fill(0);
  for (let y = 0, i = 0; y < gh; y++) {
    for (let x = 0; x < gw; x++, i++) {
      const r = Math.hypot((x + 0.5) * S - band.X, (y + 0.5) * S - band.Y);
      const alpha = Math.min(1, cover[ANY][i]) * fade(r - band.r0) * fade(band.r1 - r);
      if (alpha <= 0) continue;
      let hue = 0, chroma = 0;
      if (ramp) {
        const dated = cover[0][i], last = DATE_STEPS - 1;
        if (dated > 0) {
          const mean = cover[1][i] / dated, spread = Math.sqrt(Math.max(0, cover[2][i] / dated - mean * mean)) / last;
          hue = ramp[0][2] + (ramp[1][2] - ramp[0][2]) * (mean / last);
          chroma = agree(dated / (dated + cover[NONE][i])) * Math.max(0, 1 - 2 * spread);
        }
      } else {
        let best = -1, all = cover[NONE][i];
        for (const k of shown) {
          all += cover[k][i];
          if (best < 0 || cover[k][i] > cover[best][i]) best = k;
        }
        if (all > 0 && best >= 0) [hue, chroma] = [hues[best], agree(cover[best][i] / all)];
      }
      oklchRgb(theme.glowL, GLOW_C * chroma, hue, rgb);
      px[4 * i] = rgb[0];
      px[4 * i + 1] = rgb[1];
      px[4 * i + 2] = rgb[2];
      px[4 * i + 3] = 255 * alpha * (GLOW_GREY + (1 - GLOW_GREY) * chroma);
    }
  }
  g.putImageData(image, 0, 0);
}
// One pass of a box blur 2r + 1 cells wide over v, a w × h grid, across
// (into `across`) then down (back into v), the cells past the edges as those
// on them.
function boxBlur(v, across, w, h, r) {
  const k = 1 / (2 * r + 1);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let sum = v[row] * (r + 1);
    for (let x = 1; x <= r; x++) sum += v[row + Math.min(x, w - 1)];
    for (let x = 0; x < w; x++) {
      across[row + x] = sum * k;
      sum += v[row + Math.min(x + r + 1, w - 1)] - v[row + Math.max(x - r, 0)];
    }
  }
  for (let x = 0; x < w; x++) {
    let sum = across[x] * (r + 1);
    for (let y = 1; y <= r; y++) sum += across[Math.min(y, h - 1) * w + x];
    for (let y = 0; y < h; y++) {
      v[y * w + x] = sum * k;
      sum += across[Math.min(y + r + 1, h - 1) * w + x] - across[Math.max(y - r, 0) * w + x];
    }
  }
}
