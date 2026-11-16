# Prompting Flora Archives — Concept

> A working document. The essay and the series are developed here first, in words,
> before any image is made. Argue with it.

## The storyline

Taxonomy, once invented, immediately outran the mind that made it. Linnaeus gave
the living world an *order* but not a *comprehension* — a system complete on paper
and ungraspable in the head. To close that gap, each generation invented a **visual
language**: Giseke drew the orders as territories on a map; Darwin sketched trees,
coral, and seaweed; eighteenth-century naturalists tried diagrams no one had drawn
before. None of these were decoration. They were instruments of thought — attempts
to make an abstract order *thinkable*.

Two centuries after Linnaeus the problem has not closed. It has **scaled**. The World
Flora Online backbone holds on the order of a million-plus names; no map on a wall,
no tree on a page, holds it. So we reach for **computational** means — layouts,
projections, reductions, animations — to do again what Giseke and Darwin did: make
the order comprehensible. This series is that attempt, made in the open, in dialogue
with its own history.

## The hinge

Every visual language is a **projection**, and every projection **trades completeness
for comprehension**. A map gives you neighborhood but hides descent. A tree gives you
descent but forbids lateral affinity. Van Putten's 2021 argument is the sharpest
statement of this: the natural order behaves like a three-dimensional object, and
both the Linnaean map and the Darwinian tree are *shadows* it casts — two views of
one thing, each true and each partial.

Computation does not dissolve this bargain. It **re-stages** it at scale: we can now
cast the shadow many ways, move the light, animate the loss. The essay's claim is not
*we solved it* but *we are still choosing what to lose — and choosing is the work.*

## The word "prompting"

The title is not a label; it is the argument, compressed. *To prompt* is a single verb
whose senses span the whole project, and its French renderings hold nuances English
flattens. The senses, and where each lands:

| Sense of *to prompt* | French | In this project |
|---|---|---|
| to cause (something) to happen | *susciter, provoquer, déclencher* | Taxonomy, once invented, **provoked** the crisis of comprehension. The archive is a cause. |
| to cause (someone) to do (something) | *inciter, pousser* | The ungraspable order **pushes** naturalists to invent visual languages. |
| to encourage a reluctant one | *encourager* | The order — or the viewer — is **coaxed** toward comprehension, reluctantly (the dog and the food). |
| to help (someone) speak again after a pause | *rafraîchir la mémoire, aider à retrouver ses mots, inviter à poursuivre* | The order has **lost the thread**; the visualization helps it resume. |
| theatre: remind an actor of the next line | *souffler sa réplique* | The visualization is the **prompter in the wings** — invisible, *breathing* the line so the order can perform. |
| computing: the system requests an action | *inviter* | The tool **prompts us** — the password field, the query box. Agency reverses. |
| computing: input to a generative model | *faire une requête* | We **prompt** generative computation to produce a new visual language. |

The force of the title is that the **direction of prompting keeps flipping.** The archive
prompts us (*susciter*); we prompt the archive (*faire une requête*); and between us and it
stands a third figure — the visualization — that prompts the *order itself* to speak
(*souffler*). Three-body prompting: **us / the archive / the order**, with each visual
language a whisper from the wings.

That theatrical sense is the essay's center of gravity. The **natural order is an actor who
has forgotten its lines** — too vast to hold its own text. Giseke, Darwin, and now
computation are successive **prompters**, each breathing the order enough of a line to go
on. This reframes what a visualization *is* here: not a picture of the order, but the
device that lets a mute, overrun archive perform. *Souffler* — to breathe, to whisper — is
the exact verb: the prompter gives breath, not content.

## The essay as a series

**Current state (2026-11-16): the landscape, on the web.** The series was built as nine
matplotlib plates, then rebuilt as a web page drawing the World Flora Online taxonomy as a
radial tree; that tree has now given way to a **landscape**: the species alone, laid out on
a sphere by UMAP from their taxonomy, after Sewall Wright's adaptive landscapes, named by
the MDL cut of the taxa in view. All nine plates were removed from the repository; they are
recoverable in git (plates 1–6 at `54371ce`, plates 7–9 at `5fd0bd7`); the web radial tree
stays beside the landscape, a menu away. The repository holds the offline data pipeline in
`data/` and the pages in `web/`. The notes and tables below are kept as the record of the nine-plate arc the
web version grows out of.

**Settled 2026-07-20: nine plates in three groups of three.** The arc scales outward
from a single flower to the whole archive — the same move the essay's argument makes,
staged physically across the triptychs. Each plate is still anchored by a **historical
precedent**, a **computational method**, and the **cognitive operation** it stages (the
specific way of grasping the order it offers, and what it gives up).

**Settled 2026-07-23: the plates are information-design wireframes.** Every built plate is
now rendered flat — black marks on white, one neutral grey for de-emphasis, default type —
with no palette, no Scheuchzer engravings, and none of the historical-precedent *styling*.
The precedents (Giseke, Good, Darwin, Hillis) stay the essay's **interlocutors in prose**,
not motifs in the images; the "Historical precedent" column below names those interlocutors,
not anything drawn on the plate. Renders lived in `output/`, one script per plate,
~4961×3508 px. **All nine plates were built.** A known seam remained inside the
packing plates: plate 4 sizes circles by *complexity*, while plates 5–6 size by *names
contained* (see below) — left as it was.

**Settled 2026-07-23: plate 7 transformed from map to tree.** Plate 7 was the whole-backbone
circle-packing "map" (Giseke); it is now a radial tree of the kingdom pruned at family, in
the language of plates 8–9 (old version recoverable in git at `5b538d6`). Consequence for the
argument: **the map language now lives entirely in Group 2** (the genus/family/order
containment packings, plates 4–6), and **Group 3 is three radial trees**. The map/tree hinge
therefore reads as a **near/far** split — the series comprehends the *neighbourhood* as a map
and the *totality* as a tree — rather than staging both at total scale. This is a genuine
change to the essay's structure; revisit whether it strengthens the near=map / far=tree arc
or costs the total-scale map/tree confrontation the "hinge" section describes.

**Settled 2026-10-02: the pipeline focuses on the radial tree.** Plates 1–6 (Groups 1–2:
the single record and the circle-packings) and the nine-plate contact sheet were removed
from the repository; only Group 3's three radial trees (plates 7–9) were kept. The removed
scripts and renders are recoverable in git at `54371ce`.

**Settled 2026-10-02: the radial tree moves to the web.** The matplotlib plates 7–9 and
their renders were removed as well (recoverable at `5fd0bd7`); the radial tree is to be
rebuilt as a web page, static first, then with an interface. The Python scripts remain
as the offline data pipeline, now gathered in `data/` (`wfo_`, `tree_`).

**Settled 2026-11-16: the landscape beside the radial tree.** The landscape, built beside
the web radial tree since 2026-11-14, is now the visualization worked on; the radial tree
(the dendrogram) is kept beside it. A home page offers the two, and a menu in the bottom
right corner of each switches between them. The
tree is still the data: the landscape is laid out from it, and named by its taxa.

### Group 1 — One Flower in the Archive *(built; removed, at `54371ce`)*

The species itself, made legible from the inside out: its record, its immediate kin,
its place on the rank ladder. Scope: one *Nymphaea*.

| # | Plate | Historical precedent | Computational method | Cognitive operation (and its cost) |
|---|---|---|---|---|
| 1 | **The Complete Record** | Linnaeus's binomial as a record, decoded field by field | Full Darwin Core row, rendered and annotated | Legibility of a single unit — one name opened up. |
| 2 | **The Plant Among Its Kin** | Classification as relation, not just label | Minimal relational render (parents/siblings) | An individual seen against its nearest relations. |
| 3 | **The Rank Ladder** | The Linnaean rank hierarchy | All 25 WFO taxonomic ranks, as a ladder | The vertical scaffold a single name is suspended inside. |

### Group 2 — One Flower's Neighborhood *(built; removed, at `54371ce`)*

The same lens (containment / circle-packing), held constant while its scope widens —
genus, then family, then order. The method doesn't change; what strains is comprehension
as the neighborhood grows. The **nesting depth grows with scope**: plate 4 is a flat field
of the genus's species; plate 5 nests genera-holding-species (two levels); plate 6 nests
families-holding-genera-holding-species (three levels). The one plant, *Nymphaea alba*, is
a filled black disc with a "you are here" leader in each.

| # | Plate | Historical precedent | Computational method | Cognitive operation (and its cost) |
|---|---|---|---|---|
| 4 | **The Genus, Mapped** | Good's stellar model / Giseke's territories, at smallest scale | Flat circle-packing, genus *Nymphaea* (73 species); area ∝ complexity = (n_leaves−1)+synonyms | Siblings at the nearest scale — how many, how contested. |
| 5 | **The Family, Mapped** | — (same method, scaled up) | Nested containment packing, family Nymphaeaceae (102 species in 5 genera); area ∝ names contained | First loss of individual legibility: genera named, species left a mute mass. |
| 6 | **The Order, Mapped** | — (same method, scaled up again) | Nested containment packing, order Nymphaeales (122 species in 3 families); area ∝ names contained | The neighborhood becomes a mass; comprehension strains as nesting deepens. |

### Group 3 — The Whole Archive *(built; removed, at `5fd0bd7`; carried forward by the web version)*

Three radial trees at the scale of the whole backbone, at three depths and scopes: plate 7
prunes the kingdom at family (the readable skeleton), plate 8 trees a single large order to
species (Asterales), plate 9 trees the entire kingdom to species (the blur). The map
language — Giseke's territories — lived entirely in Group 2's containment packings
(plates 4–6): the series reads the *neighbourhood* as a map and the *totality* as a tree.

| # | Plate | Historical precedent | Computational method | Cognitive operation (and its cost) |
|---|---|---|---|---|
| 7 | **The Tree, to Family** | Radial tree (Darwin / Hillis) — *was* Giseke's map, transformed 2026-07-23 | Radial tree of the whole backbone pruned at family — 163 orders, 738 families, radius ∝ depth; largest orders named on the rim | The readable skeleton of the whole kingdom — descent shown, the species mass pruned; alba's family marked "you are here". |
| 8 | **The Tree** | Darwin — trees, coral, seaweed | Radial tree of one clade, re-rooted: the largest order, Asterales (43,536 tips), radius ∝ depth; largest families named on the rim | Descent & branching, legible where plate 9's blur is not — and *Nymphaea alba absent*, an order away, since a tree forbids the lateral affinity a map invents. |
| 9 | **The Tree of the Whole Kingdom** | Hillis, Zwickl & Gutell — universal tree of life (*Trees of Life*, fig. 230) | Radial tree of the full backbone (414,820 tips), radius by taxonomic depth; largest orders labelled on the rim | The whole kingdom as one figure — and *Nymphaea alba* marked "you are here", in an early-diverging sliver. Closing plate. |

**Settled 2026-07-20: plate 9 is the Hillis radial tree, not Van Putten's projection.**
The series began on one flower and now closes on the entire plant kingdom drawn as a
single tree — Hillis's own "You are here" gesture reused to seat *Nymphaea alba* in the
mass, tying plate 9 back to plate 1. Van Putten's projection argument (map and tree as
shadows of one 3-D object) survives as **essay prose**, not a plate.

**Dropped from plate scope** (may survive as essay prose, not images): forbidden lateral
affinities, the order changing over time, a separate closing "recurrence" reflection, and
Van Putten's projection as an image. Plate 9 now carries the closing weight, and the
recurrence and projection arguments are made in the surrounding text instead.

## What is new here versus the deleted first attempt

The earlier work organized around *figures* (one visualization echoing each historical
author) and split into three projects (Space / Absence / Time). That taxonomy of the
project is dissolved. The organizing principle is now the **essay's argument about
comprehension**: each plate earns its place by staging one cognitive operation and its
cost, not by portraiture of a historical author. History is the interlocutor, not the
subject.

## Open questions

Written for the nine-plate series; questions 3, 5 and 6 need revisiting now that the
web page replaces it.

1. **Title — likely settled.** *Prompting Flora Archives* now earns itself: the gerund
   holds all seven senses of *to prompt* at once (see above). Keep it, unless a subtitle
   is wanted to seat the theatrical reading (e.g. *Prompting Flora Archives: whispers from
   the wings*).
2. **Which sense leads?** *Souffler* (the prompter in the wings) is proposed as the
   center of gravity — the order as an actor who lost its lines. Do you want that to be
   the essay's explicit governing conceit, or one thread among the seven senses held in
   balance? And a consequence: does **generative AI** get its own plate (a new visual
   language, the newest prompter) or stay dissolved into the metaphor and the method?
3. **Sequence vs. constellation — settled 2026-07-20.** Linear, 1→9, in three triptychs.
   The scaling-outward arc (flower → neighborhood → whole archive) *is* the sequence.
4. **Voice.** Academic rigor is a given, but how far toward the essayistic/personal do
   we lean? "Between art and science" suggests the first person is allowed.
5. **Scope of the plates — settled 2026-07-20.** Nine plates, three groups of three,
   each group a physical triptych. See "The essay as a series" above.
6. **Does plate 1 (the complete record) open the show, or does the totality it was
   once meant to state (the old "unreadable total") belong at the close instead?**
   As currently sequenced, the show opens on one flower and closes on Van Putten's
   projection of the whole — the "unreadable total" framing no longer has its own plate
   at all (see "Dropped from plate scope" above). Confirm this is the intended trade.
