// The names, drawn by WebGL rather than letter by letter on a 2D canvas: each
// letter a quad cut from one atlas of signed distance fields, made by Mapbox's
// tiny-sdf from the canvas's own fonts as letters are first needed, so that one
// letter serves every size and its halo comes from the same field. A letter is
// set by a matrix from its own text pixels (origin at the middle of its
// advance, on the middle of its line, as a canvas sets text with
// textBaseline "middle") to CSS pixels, as main.js's curvedLabel gives it, so
// that flat and curved names are drawn alike: all of a side's letters in two
// instanced draws, the halos first, so that no halo covers a letter beside
// it, then the ink.

import TinySDF from "@mapbox/tiny-sdf";

// The atlas's letters drawn at SIZE px, with BUFFER px round each; the field
// reaches RADIUS px, the outline at 1 − CUTOFF, so that a halo reaches
// (1 − CUTOFF) · RADIUS atlas pixels outside it (about 3 px round a 10 px name).
const SIZE = 32, BUFFER = 10, RADIUS = 12, CUTOFF = 0.25, ATLAS = 1024;
const FLOATS = 16;   // per letter: matrix (4), offset (2), quad (4), atlas box (4), alpha, scale

export function createGlyphs(canvas) {
  const gl = canvas.getContext("webgl2", { premultipliedAlpha: true, antialias: false });
  const shader = (type, source) => {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, source);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
    return sh;
  };
  const program = gl.createProgram();
  gl.attachShader(program, shader(gl.VERTEX_SHADER, `#version 300 es
    in vec4 m; in vec2 t; in vec4 quad; in vec4 box; in vec2 misc;
    uniform vec2 view;
    out vec2 uv; out float alpha; out float scale;
    void main() {
      vec2 c = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1));
      vec2 p = mix(quad.xy, quad.zw, c);
      vec2 s = vec2(m.x * p.x + m.z * p.y + t.x, m.y * p.x + m.w * p.y + t.y);
      gl_Position = vec4(s.x * view.x - 1.0, 1.0 - s.y * view.y, 0.0, 1.0);
      uv = mix(box.xy, box.zw, c);
      alpha = misc.x; scale = misc.y;
    }`));
  // d: how far outside the outline, in text pixels; anti-aliased over a
  // screen pixel (fwidth); the halo a band halo / 2 wide round it, as a
  // canvas stroke of that width
  gl.attachShader(program, shader(gl.FRAGMENT_SHADER, `#version 300 es
    precision highp float;
    uniform sampler2D atlas; uniform float halo; uniform float ink; uniform vec3 inkColor; uniform vec3 paperColor;
    in vec2 uv; in float alpha; in float scale;
    out vec4 outColor;
    void main() {
      float d = (${(1 - CUTOFF).toFixed(4)} - texture(atlas, uv).r) * ${RADIUS.toFixed(1)} * scale;
      float w = max(fwidth(d), 1e-3);
      float a = alpha * clamp(0.5 - (ink > 0.5 ? d : d - halo * 0.5) / w, 0.0, 1.0);
      if (a <= 0.0) discard;
      outColor = vec4((ink > 0.5 ? inkColor : paperColor) * a, a);
    }`));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);

  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  let offset = 0;
  for (const [name, n] of [["m", 4], ["t", 2], ["quad", 4], ["box", 4], ["misc", 2]]) {
    const at = gl.getAttribLocation(program, name);
    gl.enableVertexAttribArray(at);
    gl.vertexAttribPointer(at, n, gl.FLOAT, false, FLOATS * 4, offset * 4);
    gl.vertexAttribDivisor(at, 1);
    offset += n;
  }
  const u = (name) => gl.getUniformLocation(program, name);
  const U = { view: u("view"), halo: u("halo"), ink: u("ink"), inkColor: u("inkColor"), paperColor: u("paperColor"), atlas: u("atlas") };

  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
    [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);

  // The atlas: per face (family, weight, style), its tiny-sdf, where its
  // line's middle lies over the baseline, and its letters, each its advance
  // and, unless blank, its quad round its middle and its box in the atlas;
  // packed in shelves, and begun again, every face, once full.
  let faces, shelf;
  function reset() {
    faces = new Map();
    shelf = { x: 0, y: 0, h: 0 };
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, ATLAS, ATLAS, 0, gl.RED, gl.UNSIGNED_BYTE, null);
  }
  reset();
  function faceOf({ family, weight, style }) {
    const key = `${style}|${weight}|${family}`;
    let face = faces.get(key);
    if (!face) {
      const sdf = new TinySDF({ fontSize: SIZE, buffer: BUFFER, radius: RADIUS, cutoff: CUTOFF,
        fontFamily: family, fontWeight: weight, fontStyle: style });
      const mt = sdf.ctx.measureText("H");
      face = { sdf, mid: (mt.fontBoundingBoxAscent - mt.fontBoundingBoxDescent) / 2, letters: new Map() };
      faces.set(key, face);
    }
    return face;
  }
  function letterOf(face, ch) {
    let g = face.letters.get(ch);
    if (g) return g;
    const s = face.sdf.draw(ch);
    g = { adv: s.glyphAdvance };
    if (s.glyphWidth > 0 && s.glyphHeight > 0) {
      if (shelf.x + s.width > ATLAS) shelf = { x: 0, y: shelf.y + shelf.h, h: 0 };
      if (shelf.y + s.height > ATLAS) { reset(); return letterOf(faceOf(face.spec ?? {}), ch); }
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, shelf.x, shelf.y, s.width, s.height, gl.RED, gl.UNSIGNED_BYTE,
        new Uint8Array(s.data.buffer, s.data.byteOffset, s.data.length));
      // the quad in atlas pixels, from the middle of the advance and of the line
      const left = -BUFFER - s.glyphAdvance / 2, top = face.mid - s.glyphTop - BUFFER;
      g.quad = [left, top, left + s.width, top + s.height];
      g.box = [shelf.x / ATLAS, shelf.y / ATLAS, (shelf.x + s.width) / ATLAS, (shelf.y + s.height) / ATLAS];
      shelf.x += s.width;
      shelf.h = Math.max(shelf.h, s.height);
    }
    face.letters.set(ch, g);
    return g;
  }

  return {
    // forget every letter (the fonts have loaded, or changed)
    reset,
    // a letter's advance in text pixels at `size`
    advance(spec, ch, size) {
      const face = faceOf(spec);
      face.spec = spec;
      return (letterOf(face, ch).adv * size) / SIZE;
    },
    // a letter into `batch`: at `size` px, set by m = [a, b, c, d, e, f] (a
    // canvas transform from its text pixels to CSS pixels), at `alpha`
    push(batch, spec, ch, size, m, alpha) {
      const face = faceOf(spec);
      face.spec = spec;
      const g = letterOf(face, ch);
      if (!g.quad) return;
      const k = size / SIZE;
      batch.push(m[0], m[1], m[2], m[3], m[4], m[5],
        g.quad[0] * k, g.quad[1] * k, g.quad[2] * k, g.quad[3] * k,
        g.box[0], g.box[1], g.box[2], g.box[3], alpha, k);
    },
    // a batch drawn, the canvas cleared first: W × H device pixels, its
    // letters in CSS pixels; colors as [r, g, b] from 0 to 1, the halo in
    // text pixels (0: none)
    render(batch, W, H, dpr, { ink, paper, halo }) {
      gl.viewport(0, 0, W, H);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      const count = batch.length / FLOATS;
      if (!count) return;
      gl.useProgram(program);
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(batch), gl.DYNAMIC_DRAW);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.uniform1i(U.atlas, 0);
      gl.uniform2f(U.view, (2 * dpr) / W, (2 * dpr) / H);
      gl.uniform3f(U.inkColor, ...ink);
      gl.uniform3f(U.paperColor, ...paper);
      gl.uniform1f(U.halo, halo);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      if (halo > 0) {
        gl.uniform1f(U.ink, 0);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
      }
      gl.uniform1f(U.ink, 1);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
    },
  };
}
