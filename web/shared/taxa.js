// What the data says of the taxa, shared by the pages (the tree's and
// the globe's): the main ranks, the tree's drawing order (ladderOrder),
// the columns the colors can show (TRAITS, DATES) and the species' tallies of
// a trait per clade (speciesTallies).

// The principal ranks of botanical nomenclature: the main ranks (they set the
// ring spacings), flush in the ranks' panel.
export const MAIN_RANKS = ["kingdom", "phylum", "class", "order", "family", "genus", "species"];

// The clade to locate on the globe, or the species containing an infraspecific taxon.
export function globeAnchor({ parent, level, n_species }, x, speciesLevel) {
  if (n_species[x] > 0) return x;
  while (x >= 0 && level[x] > speciesLevel) x = parent[x];
  return level[x] === speciesLevel ? x : -1;
}

// What the lines' colors can show of the species (see treeTraits), by
// COLORINGS value: the column with each species' (an infraspecific taxon's,
// its species'), and the list of the data that names them: one per species,
// its index in the list, or with `mask`, as many as it has, a bit each.
export const TRAITS = {
  biomes: { column: "biome" },
  continents: { column: "continent", mask: true },
};
// What the lines' colors can show in time, by COLORINGS value: the column
// with each taxon's date (see treeDates for a run's), in days, WFO's
// record's, or with `years`, in years, its name's publication, the scale
// starting no earlier than `from`. Those with the same `scale` share their
// colors, so that a record changed reads no older than when it was added.
export const DATES = {
  added: { column: "created", scale: "record" },
  changed: { column: "modified", scale: "record" },
  // (botanical nomenclature starts in 1753, with Linnaeus' Species Plantarum)
  published: { column: "year", scale: "years", years: true, from: 1753 },
};

// The children of each of m parents, given each row's parent (-1: none):
// those of p are kids[first[p]] … kids[first[p + 1] - 1], in the order of
// `rows` (row order without).
export function childLists(parent, m, rows = null) {
  const first = new Uint32Array(m + 1);
  for (let i = 0; i < parent.length; i++) if (parent[i] >= 0) first[parent[i] + 1]++;
  for (let p = 0; p < m; p++) first[p + 1] += first[p];
  const kids = new Uint32Array(first[m]), fill = first.slice(0, m);
  for (let j = 0; j < parent.length; j++) {
    const i = rows ? rows[j] : j;
    if (parent[i] >= 0) kids[fill[parent[i]]++] = i;
  }
  return { first, kids };
}

// Every row in the order the tree is drawn: a depth-first walk of the whole
// tree, each node's children largest first (by tips, n_leaves), equal ones
// alphabetical (in row order). Alphabetical alone would scatter small
// children between big ones, each too narrow for a line of its own and kept
// from sharing one; largest first, they come last together and share
// bundles (see treeStructure). The order is the whole
// tree's, worked out once per data, so hiding ranks or groups leaves
// everything else where it was.
const ladders = new WeakMap();   // parent column → rows in drawing order
export function ladderOrder({ inf, parent, n_leaves }) {
  if (!ladders.has(parent)) {
    const n = inf.count, { first, kids } = childLists(parent, n);
    for (let i = 0; i < n; i++) {
      if (first[i + 1] - first[i] > 1) kids.subarray(first[i], first[i + 1]).sort((a, b) => n_leaves[b] - n_leaves[a] || a - b);
    }
    // from the root, row 0; the first child goes on the stack last
    const order = new Uint32Array(n), stack = [0];
    for (let k = 0; stack.length; k++) {
      const x = stack.pop();
      order[k] = x;
      for (let j = first[x + 1]; j-- > first[x];) stack.push(kids[j]);
    }
    ladders.set(parent, order);
  }
  return ladders.get(parent);
}

// The species in each clade per value of TRAITS[kind] (K, inf[kind].length,
// to a node: node i's from i * K on, in the list's order), and how many have
// any (`total`): a species with none counted in none; with several (a mask),
// in each. Worked out once per data.
const traitTallies = new WeakMap();   // trait column → the tallies
export function speciesTallies(data, kind) {
  const values = data[TRAITS[kind].column];
  if (!traitTallies.has(values)) {
    const { inf, parent, level } = data, { mask } = TRAITS[kind];
    const n = inf.count, K = inf[kind].length, species = inf.ranks.indexOf("species");
    const counts = new Uint32Array(n * K), total = new Uint32Array(n);
    // children come after their parent: walking backwards completes each
    // clade before adding it to its parent's
    for (let i = n - 1; i >= 0; i--) {
      if (level[i] === species) {
        const v = values[i];
        for (let k = 0; k < K; k++) if (mask ? (v >> k) & 1 : v === k) counts[i * K + k]++;
        if (mask ? v : v < K) total[i]++;
      }
      const p = parent[i];
      if (p < 0) continue;
      for (let k = 0; k < K; k++) counts[p * K + k] += counts[i * K + k];
      total[p] += total[i];
    }
    traitTallies.set(values, { counts, total });
  }
  return traitTallies.get(values);
}
