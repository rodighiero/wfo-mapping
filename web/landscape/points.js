// The species, drawn by WebGL as points on the landscape's canvas
// (index.html: #points): each projected by the shader, as projections.js
// does it, the species' places on the sphere uploaded once (`places`, and
// again when the layout changes) and their colors when they change, so that
// the page uploads nothing as the view moves.

import { EE_X, EE_Y, MAX_Z, PERSPECTIVE } from "./projections.js";

// A taxon selected: every species faded to DIM, then its own over them (see
// draw). Behind the globe, the species translucent, from BACK_SHADE[0] at the
// outline to BACK_SHADE[1] at the far side's centre (see main.js:
// drawFarSide).
export const DIM = 0.15, BACK_SHADE = [0.08, 0.16];

// The points of the species at ux, uy, uz (unit vectors, one per species),
// on `gl`: their colors colorsOf() (r, g, b, a bytes per species, uploaded
// again when it is another array), drawn while dotsShown(), the run of
// lit() ({ lo, hi }, or null) standing out. Returns { places, draw }.
export function createPoints(gl, ux, uy, uz, { colorsOf, dotsShown, lit }) {
  const n = ux.length;
  const shader = (type, source) => {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, source);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
    return sh;
  };
  // Each species projected here, on the GPU, as projections.js does it
  // (`mode`: 0 the globe, 1 in perspective, 2 Mercator, 3 Equal Earth; the view's turn as
  // its three rows), so that the page uploads nothing as the view moves:
  // x, y in device pixels from the top left, the shade (on the near side,
  // positive, the color's share, from 0.35 at the outline to 1; behind the
  // globe, negative, its opacity, BACK_SHADE; 0 hides: off the map, the
  // frame or the window), and how squarely the surface faces the viewer
  // there (1 facing, 0 edge-on). Each side drawn on its own (`side`, 1 or −1).
  // Square points of `size` pixels (`shift` the half of it that centres
  // them); or, `shaped`, foreshortened, as if
  // lying on the globe, as Giant Shoulders' stars are: discs `size` across
  // at the depth of 1 (FORESHORTEN: from 1.2 × facing to 0.6 × edge-on;
  // behind, 0.5 × to 0.6 ×), squashed along the line to the globe's centre
  // by the depth (never under SQUASH_MIN), soft at the edge, the smallest
  // spread over the pixels they straddle by their area, so that they
  // dim as they shrink.
  const program = gl.createProgram();
  gl.attachShader(program, shader(gl.VERTEX_SHADER, `#version 300 es
    in vec3 sphere; in vec4 color;
    uniform vec3 row0; uniform vec3 row1; uniform vec3 row2;
    uniform int mode; uniform float radius; uniform float frame; uniform vec2 window; uniform vec2 backShade;
    uniform vec2 pixel; uniform float size; uniform float shift; uniform float side; uniform float shaped; uniform vec2 centre;
    uniform float fade;
    out vec4 tint; out vec2 dir; out float along; out float across; out float box;
    const float D = ${PERSPECTIVE.toFixed(1)}, MAX_Z = ${MAX_Z}, EE_ASPECT = ${EE_Y / EE_X};
    const float A1 = 1.340264, A2 = -0.081106, A3 = 0.000893, A4 = 0.003796;
    // (x, y in device pixels, the shade, the depth; the shade 0 where hidden)
    vec4 project() {
      vec3 t = vec3(dot(row0, sphere), dot(row1, sphere), dot(row2, sphere));
      vec2 o; float depth; bool near;
      if (mode == 2) {
        float z = clamp(t.z, -1.0, 1.0);
        if (abs(z) > MAX_Z) return vec4(0.0);
        o = vec2(atan(t.y, t.x), -0.5 * log((1.0 + z) / (1.0 - z)));
        depth = 1.0; near = true;
      } else if (mode == 3) {
        // (Equal Earth, see projections.js)
        float th = asin(0.8660254 * clamp(t.z, -1.0, 1.0)), t2 = th * th, t6 = t2 * t2 * t2;
        o = vec2(3.4641016 * atan(t.y, t.x) * cos(th) / (3.0 * (A1 + 3.0 * A2 * t2 + t6 * (7.0 * A3 + 9.0 * A4 * t2))),
          -th * (A1 + A2 * t2 + t6 * (A3 + A4 * t2)));
        depth = 1.0; near = true;
      } else if (mode == 0) {
        o = vec2(t.y, -t.z); depth = min(1.0, abs(t.x)); near = t.x > 0.0;
      } else {
        o = sqrt(D * D - 1.0) / (D - t.x) * vec2(t.y, -t.z);
        depth = min(1.0, abs(D * t.x - 1.0) / sqrt(1.0 + D * D - 2.0 * D * t.x)); near = t.x > 1.0 / D;
      }
      vec2 d = radius * o;
      if (abs(d.x) > window.x || abs(d.y) > window.y) return vec4(0.0);
      if (mode == 2 ? max(abs(d.x), abs(d.y)) > frame : mode == 3 ? abs(d.x) > frame || abs(d.y) > frame * EE_ASPECT
        : dot(d, d) > frame * frame) return vec4(0.0);
      float shade = near ? 0.35 + 0.65 * depth : -(backShade.x + (backShade.y - backShade.x) * depth);
      return vec4(centre + d + shift, shade, depth);
    }
    void main() {
      vec4 place = project();
      float s = place.z * side;
      dir = vec2(1.0, 0.0); along = 0.0; across = 0.0; box = 1.0;
      // (a species of a group hidden: its color's alpha 0)
      if (color.a <= 0.0) s = 0.0;
      if (s <= 0.0) { gl_Position = vec4(2.0, 2.0, 0.0, 1.0); gl_PointSize = 1.0; tint = vec4(0.0); return; }
      gl_Position = vec4(place.x * pixel.x - 1.0, 1.0 - place.y * pixel.y, 0.0, 1.0);
      if (shaped > 0.0) {
        across = size * (side > 0.0 ? mix(0.6, 1.2, place.w) : mix(0.6, 0.5, place.w)) / 2.0;
        along = across * max(0.3, place.w);
        vec2 v = place.xy - centre;
        float len = length(v);
        if (len > 0.0) dir = v / len;
        box = ceil(2.0 * across) + 2.0;
        gl_PointSize = box;
        tint = vec4(color.rgb * s, s);
      } else {
        gl_PointSize = size;
        tint = side > 0.0 ? vec4(color.rgb * s, 1.0) : vec4(color.rgb * s, s);
      }
      tint *= fade;
    }`));
  gl.attachShader(program, shader(gl.FRAGMENT_SHADER, `#version 300 es
    precision highp float;
    uniform float shaped;
    in vec4 tint; in vec2 dir; in float along; in float across; in float box;
    out vec4 outColor;
    void main() {
      if (shaped <= 0.0) { outColor = tint; return; }
      vec2 p = (gl_PointCoord - 0.5) * box;
      float a = dot(p, dir), b = dot(p, vec2(-dir.y, dir.x)), cover;
      if (along < 1.0) {
        vec2 t = max(vec2(0.0), 1.0 - abs(p));
        cover = min(1.0, 3.14159 * along * across) * t.x * t.y;
      } else {
        cover = clamp((1.0 - length(vec2(a / along, b / across))) * along + 0.5, 0.0, 1.0);
      }
      if (cover <= 0.0) discard;
      outColor = tint * cover;
    }`));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const sphereBuf = gl.createBuffer(), colorBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, sphereBuf);
  const sphereAt = gl.getAttribLocation(program, "sphere");
  gl.enableVertexAttribArray(sphereAt);
  gl.vertexAttribPointer(sphereAt, 3, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, colorBuf);
  const colorAt = gl.getAttribLocation(program, "color");
  gl.enableVertexAttribArray(colorAt);
  gl.vertexAttribPointer(colorAt, 4, gl.UNSIGNED_BYTE, true, 0, 0);
  const u = Object.fromEntries(["row0", "row1", "row2", "mode", "radius", "frame", "window", "backShade",
    "pixel", "size", "shift", "side", "shaped", "centre", "fade"].map((name) => [name, gl.getUniformLocation(program, name)]));
  const MODES = { globe: 0, perspective: 1, mercator: 2, equalEarth: 3 };
  let shownColors = null;
  return {
    // the species' places on the sphere, once, and again when the layout changes
    places() {
      const xyz = new Float32Array(3 * n);
      for (let k = 0; k < n; k++) { xyz[3 * k] = ux[k]; xyz[3 * k + 1] = uy[k]; xyz[3 * k + 2] = uz[k]; }
      gl.bindBuffer(gl.ARRAY_BUFFER, sphereBuf);
      gl.bufferData(gl.ARRAY_BUFFER, xyz, gl.STATIC_DRAW);
    },
    // one side, in view `d` (device pixels): the near one opaque, the far one
    // blended, its points translucent; foreshortened (`shaped`), both blended
    draw(W, H, pointSize, side, shaped, d, name) {
      const colors = colorsOf();
      if (shownColors !== colors) {
        gl.bindBuffer(gl.ARRAY_BUFFER, colorBuf);
        gl.bufferData(gl.ARRAY_BUFFER, colors, gl.STATIC_DRAW);
        shownColors = colors;
      }
      const cl = Math.cos(d.lon), sl = Math.sin(d.lon), cp = Math.cos(d.lat), sp = Math.sin(d.lat);
      gl.uniform3f(u.row0, cl * cp, sl * cp, sp);
      gl.uniform3f(u.row1, -sl, cl, 0);
      gl.uniform3f(u.row2, -cl * sp, -sl * sp, cp);
      gl.uniform1i(u.mode, MODES[name]);
      gl.uniform1f(u.radius, d.r);
      gl.uniform1f(u.frame, d.frame);
      gl.uniform2f(u.window, d.hw, d.hh);
      gl.uniform2f(u.backShade, BACK_SHADE[0], BACK_SHADE[1]);
      gl.viewport(0, 0, W, H);
      gl.uniform2f(u.pixel, 2 / W, 2 / H);
      gl.uniform1f(u.size, pointSize);
      gl.uniform1f(u.shift, shaped ? 0 : pointSize / 2);
      gl.uniform1f(u.side, side);
      gl.uniform1f(u.shaped, shaped ? 1 : 0);
      gl.uniform2f(u.centre, d.cx, d.cy);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      // (a taxon selected: every species faded to DIM, then its own over
      // them, as they are, its species being one run of umapRows)
      const chosen = lit();
      gl.uniform1f(u.fade, chosen ? DIM : 1);
      if (side < 0 || shaped || chosen) { gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); } else gl.disable(gl.BLEND);
      if (!dotsShown()) return;
      gl.drawArrays(gl.POINTS, 0, n);
      if (chosen) {
        gl.uniform1f(u.fade, 1);
        gl.drawArrays(gl.POINTS, chosen.lo, chosen.hi - chosen.lo);
      }
    },
  };
}
