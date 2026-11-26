# Notes for coding agents

Shared memory for the agents working on this repository (Codex and Claude
Code, which reads this file through CLAUDE.md). Keep it current: when you
learn a lasting preference or finish or open a piece of work, edit this
file, not a private memory. Keep entries short, dated (YYYY-MM-DD), and
delete what is no longer true.

## Working with the user

- Replies short: lead with the answer, one line per point, about one screen
  at most (the user cannot scroll the terminal).
- The user runs the dev server at http://localhost:8000 (Vite, `npm run dev`,
  port fixed). Don't start another one; start this one only if asked.
- Open pages in Brave (`open -a "Brave Browser" <url>`), not Safari; Chrome
  isn't installed.
- "Commit" means commit and push to origin/main, without asking.
- Always include `web/tree/settings.json` and `web/globe/settings.json` in
  commits: the user tunes settings in the app and publishes them with every
  push. Never ask about them.
- Commit messages: a short subject ("Globe: …", "Tree: …", "Search: …"),
  then a plain-prose body.

## Project

World Flora Online plant list, June 2026: a home page (web/index.html) and
two views, the Tree (web/tree/, a radial tree of the taxonomy) and the
Globe (web/globe/, one point per species on a sphere). Shared modules and
styles in web/shared/. Data pipeline in data/ (some names still say
"landscape": landscape_umap.py → data/web_landscape.bin).

- 2026-11-26: Tree export and Globe layout share `parent_rows` in
  `data/tree_build.py`. Row zero is the root and each later row must
  resolve to an earlier parent.
- 2026-11-26: Biome and native range use the same nearest species' IPNI
  identifier, computed in tree order before joining the WCVP tables.
- 2026-11-26: Both views use `web/shared/inspector.js` for taxon citations
  and cross-view links, and `web/shared/search.js` for WFO ID lookup.

### Tree

- 2026-11-26: The branch inspector counts descendants from each rank's
  sorted rows within the clade. Rank medians average the middle pair.
- 2026-11-26: A pan ends when its pointer lifts, cancels, or loses capture.
  Resetting the view or filtering out the selection clears its taxon link.
  Saved line spacing can be zero.

### Globe

- 2026-11-26: With label spacing off, the number of eligible labels follows
  the current projection scale, including zoom changes within a spaced tier.
- 2026-11-26: Hiding a group clears its selected taxon and stale labels.
  Turning labels off suspends new label requests to the worker.
- Layout: UMAP in 3D on the sphere (since 2026-11-16): umap-learn with a
  custom output metric `sphere_angle` and patches in `on_the_sphere` that
  renormalise onto the sphere after each epoch; `--haversine` is the old
  layout. Keep min_dist 0 ("tight clusters"). About 6 min per run. Genera
  come out tight: half their species within 0.4–0.6° of the genus centre.
- Projections in web/globe/projections.js (globe, Mercator, Equal Earth),
  shared with cut.worker.js; a new one also needs a `mode` branch in the
  point shader in main.js.
- Labels (cut.worker.js): genus or species, spaced on the sphere once per
  zoom tier, each tier keeping the previous one as a prefix, then checked
  for overlaps on screen. Species ranked and sized by children or synonyms
  ("species by" in the Naming panel), the other breaking ties.
- Zoom up to 256× (MAX_ZOOM); selecting flies in up to 128×.
- Selecting a taxon only opens its panel and flies to it: nothing dimmed,
  labels not narrowed (2026-11-20, the user's wish).
- Hover and far-side labels were removed (2026-11-20); the user doesn't
  want them back.

### Open / decided

- 2026-11-26 browser audit: a same-size Globe layout can misplace taxa,
  immediate navigation drops Tree settings saves, search covers settings
  on narrow screens, and filtered Tree deep links retain an unselected ID.
- 2026-11-26 browser audit: names-file errors break search, hidden Globe dots
  remain clickable, a variety placed directly under a genus flies to that
  genus, and locating an empty Tree rank resets the zoom.
- Open: species labels take about 1 s the first time at deep zoom
  (could be limited to the region in view). Optional.
- Decided not to do: more visible colored points (fine as they are);
  genus label centres for a selection below genus (genera are tight).
