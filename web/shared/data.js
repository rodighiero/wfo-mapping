// The data, shared by the globe and the tree: the tree's columns (see load) and the taxa's names, fetched
// once; `data` and `names` once there.

// The data, from data/ at the repository's root (see vite.config.js: the
// build copies them, hashed).
const DATA = {
  inf: new URL("../../data/web_inf.json", import.meta.url),
  int: new URL("../../data/web_int.bin", import.meta.url),
  txt: new URL("../../data/web_txt.txt.gz", import.meta.url),
};
// The tree's columns. A page loaded while web_export.py replaces the two
// files, or from a stale cache, could pair a binary with another export's
// index and misread every column: refuse a binary of the wrong size, or whose
// SHA-256 does not start with the index's `version` (checked where the
// browser offers hashing: on localhost or https).
async function load() {
  const [inf, buf] = await Promise.all([fetch(DATA.inf).then((r) => r.json()),
    fetch(DATA.int).then((r) => r.arrayBuffer())]);
  const refuse = (why) => {
    const message = `data/web_int.bin ${why}: reload the page, or export the data again`;
    document.body.prepend(Object.assign(document.createElement("p"), { textContent: message }));
    throw new Error(message);
  };
  const bytes = { int8: 1, uint8: 1, int16: 2, uint16: 2, int32: 4, uint32: 4 };
  const size = Math.max(...Object.values(inf.columns).map((c) => c.offset + inf.count * bytes[c.type]));
  if (buf.byteLength !== size) refuse(`is ${buf.byteLength} bytes, web_inf.json expects ${size}`);
  if (inf.version && crypto.subtle) {
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", buf));
    const hex = [...digest].map((x) => x.toString(16).padStart(2, "0")).join("");
    if (!hex.startsWith(inf.version)) refuse(`is not the one web_inf.json describes (version ${inf.version})`);
  }
  const col = (name, Type) => new Type(buf, inf.columns[name].offset, inf.count);
  return {
    inf,
    parent: col("parent", Int32Array),
    level: col("level", Uint8Array),
    group: col("group", Uint8Array),
    n_leaves: col("n_leaves", Uint32Array),
    n_species: col("n_species", Uint32Array),
    n_synonyms: col("n_synonyms", Uint16Array),
    status: col("status", Uint8Array),
    source: col("source", Uint8Array),
    created: col("created", Uint16Array),
    modified: col("modified", Uint16Array),
    year: col("year", Uint16Array),
    biome: col("biome", Uint8Array),
    continent: col("continent", Uint16Array),
  };
}
// The data (see load), once loaded; and the taxa's names, one line per row
// with their WFO IDs, authorship, publication, basionyms and links (see
// web_export.py), for the labels and pointing at the tree, fetched after the rest, so
// as not to hold up the first drawing (until then null).
export let data, names = null;
export async function loadData() {
  data = await load();
}
// (gzipped, unless a server already unzipped it on the way)
export async function loadNames() {
  const response = await fetch(DATA.txt);
  if (!response.ok) throw new Error(`Names request failed (${response.status})`);
  const buf = await response.arrayBuffer(), bytes = new Uint8Array(buf);
  const zipped = bytes[0] === 0x1f && bytes[1] === 0x8b;
  const text = zipped ? await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"))).text()
    : new TextDecoder().decode(bytes);
  const rows = text.split("\n");
  if (rows.at(-1) === "") rows.pop();
  if (rows.length !== data.inf.count) throw new Error("Names and taxonomy have different row counts");
  names = rows;
}
