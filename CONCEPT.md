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

**Settled 2026-07-20: nine plates in three groups of three.** The arc scales outward
from a single flower to the whole archive — the same move the essay's argument makes,
staged physically across the triptychs. Each plate is still anchored by a **historical
precedent**, a **computational method**, and the **cognitive operation** it stages (the
specific way of grasping the order it offers, and what it gives up).

### Group 1 — One Flower in the Archive *(built)*

The species itself, made legible from the inside out: its record, its immediate kin,
its place on the rank ladder. Scope: one *Nymphaea*.

| # | Plate | Historical precedent | Computational method | Cognitive operation (and its cost) |
|---|---|---|---|---|
| 1 | **The Complete Record** | Linnaeus's binomial as a record, decoded field by field | Full Darwin Core row, rendered and annotated | Legibility of a single unit — one name opened up. |
| 2 | **The Plant Among Its Kin** | Classification as relation, not just label | Minimal relational render (parents/siblings) | An individual seen against its nearest relations. |
| 3 | **The Rank Ladder** | The Linnaean rank hierarchy | All 25 WFO taxonomic ranks, as a ladder | The vertical scaffold a single name is suspended inside. |

### Group 2 — One Flower's Neighborhood *(next)*

The same lens (containment / circle-packing), held constant while its scope widens —
genus, then family, then order. The method doesn't change; what strains is comprehension
as the neighborhood grows.

| # | Plate | Historical precedent | Computational method | Cognitive operation (and its cost) |
|---|---|---|---|---|
| 4 | **The Genus, Mapped** | Giseke's territories, at smallest scale | Containment / circle-packing, genus *Nymphaea* | Siblings at the nearest scale — how many, how similar. |
| 5 | **The Family, Mapped** | — (same method, scaled up) | Containment / circle-packing, family Nymphaeaceae | First loss of individual legibility as scale grows. |
| 6 | **The Order, Mapped** | — (same method, scaled up again) | Containment / circle-packing, order Nymphaeales | The neighborhood becomes a mass; comprehension starts to strain. |

### Group 3 — The Whole Archive *(historical languages, full backbone)*

The three canonical visual languages, each run at the scale of the entire WFO backbone —
the totality Group 2 was straining toward, now attempted three different ways.

| # | Plate | Historical precedent | Computational method | Cognitive operation (and its cost) |
|---|---|---|---|---|
| 7 | **The Map** | Giseke, *Tabula* (1792) | Containment / circle-packing, full backbone | Neighborhood & abundance at total scale — hides descent. |
| 8 | **The Tree** | Darwin — trees, coral, seaweed | Radial / force-directed hierarchy, one clade | Descent & branching — forbids lateral affinity. |
| 9 | **The Tree of the Whole Kingdom** | Hillis, Zwickl & Gutell — universal tree of life (*Trees of Life*, fig. 230) | Radial tree of the full backbone (414,820 tips), radius by taxonomic depth; largest orders labelled on the rim | The whole kingdom as one figure — and *Nymphaea alba* marked "you are here", in an early-diverging sliver. Closing plate. *(built — `scripts/plate_9.py`)* |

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

## Open questions to settle before we write prose or make images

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
