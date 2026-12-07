# The bar

Every Derive Dashboards audit scores against this page. It pins the comparables for each area
so that a score means the same thing in every round, whoever runs it: **95 means as good as the
best of the named projects at that thing**. Not their average, and not the one we like best: for
each point in the rubric, find which comparable does it best and hold the code to that.

Changing this page re-anchors every score. Do it only in a PR of its own that says why, and
note it in the audit log on the Derive hub (`0hk33gg4`) so the trend shows the step.

## Calibration

On 15 Nov 2026 the filter bar fell from about 96 to about 80 with no change to its code: the
reviewer picked stronger comparables than the round before. Both grades were honest; the bar
moved. This page exists so that it cannot move again by accident.

- **Score against these names only.** A reviewer may cite another project as an example of a
  fix, but may not raise or lower the bar with it.
- **A score moves only when the code moves.** Between two rounds on the same area, every point
  gained or lost cites the commit or file that changed it. A regrade that moves without one is
  wrong, whichever way it moves.
- **Per-point best, not per-project best.** Metabase may be best at row-level permissions and
  Evidence at docs-as-code; the bar for each point is whichever is best at it.
- **Nothing planned is credited.** A "known gap" in a README, a TODO or a follow-up PR scores
  as absent.
- **Measured over remembered.** Where a comparable's behaviour matters to a deduction (a tick
  format, a bundle size, a contrast ratio), check it now (its docs, its source, its npm tarball)
  instead of quoting memory, and say what was checked.
- **Size and speed by order, not by digits.** A bundle or a timing costs points only for a
  structural problem: code a host does not use that does not tree-shake, a super-linear path, a
  frame visibly dropped, or a gap of 2x or more to the best comparable built the same way. A few
  kB or a few milliseconds either way, run-to-run noise, and a documented figure that drifted are
  not deductions. Report the numbers; do not score their small differences.
- **Blockers are listed apart.** A blocker does not change the arithmetic of a score; it fails
  the audit on its own. An area cannot pass with one open.
- **Bands** (all areas): 95+ best in class, 90 to 94 pass, 80 to 89 good with named gaps,
  70 to 79 works with real problems a user meets, below 70 not ready to ship.

## Comparables

### Dashboards and BI

The product as a whole: models, access, queries, drill, editing, embedding.

| Project | Best at |
| --- | --- |
| Metabase | Embedding with row-level sandboxing, drill-through ("zoom in", "view these records"), questions a non-analyst can build, interactive embedding |
| Lightdash | Metrics defined as code next to dbt models, a semantic layer a host owns, explore from a metric |
| Apache Superset | Breadth of chart kinds, row-level security rules, native cross-filters, SQL Lab |
| Evidence | BI as code (Markdown plus SQL), static builds, docs and examples you can copy |
| Rill | Speed (sub-second dashboards on DuckDB and ClickHouse), metrics views in YAML, time comparison |
| drizzle-cube | A Cube-style semantic layer on Drizzle, typed end to end, embeddable React dashboards, multi-tenant security context |

### Library developer experience

What it is like for a host team to adopt the packages.

| Project | Best at |
| --- | --- |
| better-auth | One config file, plugins, a CLI that generates and migrates the schema, framework tabs in every doc page, errors that say what to do |
| shadcn/ui | Own the code: a registry and `npx shadcn add`, theming with CSS variables, dark mode for free |
| Vercel AI SDK | One API over many providers, typed results, streaming, React hooks, a doc page per task with runnable examples |
| React Aria | Accessibility and i18n built in, hooks and components at two levels, exhaustive docs per component |
| bazza/ui | A data-table filter component shipped through the shadcn registry: the filter-bar reference |
| Tremor | Dashboard components and blocks you paste, Tailwind tokens, charts that look right with no options |

### Charts

| Project | Best at |
| --- | --- |
| Observable Plot | Defaults: scales, tick formats and precision, marks, faceting; a one-line data API |
| Datawrapper | Labelling (direct labels, annotations, number formats), responsive layout, colour-blind checks, accessible output, empty states |
| visx | Low-level React primitives, modular packages that tree-shake, explicit contracts |
| Recharts | Declarative React charts, tooltips and legends that just work, adoption |
| nivo | Themes, server-side rendering, many kinds with consistent props, accessibility patterns |
| uPlot | Speed: hundreds of thousands of points in tens of milliseconds, decimation, a tiny bundle |

### Engineering quality

The union of the projects above, judged on their code (tests, types, module shape, release
discipline), plus the eng-audit rubric (`.agents/skills/eng-audit/references/rubric.md`), which
holds the repo's own rules: key rules checked by laws or hand-worked cases, one owner per rule,
access only narrows, refuse rather than guess, standard libraries over hand-rolled code.

### Which set each review uses

| Review | Comparables |
| --- | --- |
| eng | Engineering quality |
| dx | Library developer experience; plus Charts for chart packages, Dashboards and BI for embedding |
| ux | Dashboards and BI for the app (viewing, filters, drill, editing); Charts for charts |
| perf | Rill and Metabase for queries and dashboards; Observable Plot and visx for SVG charts; uPlot as the ceiling for large series |
| spec | None: 95 means every claim survives hostile valid input |

## Rubrics

Every area below has a table of fields (5 to 10). A review scores **every field of every area
it grades**, one row each, then sums the fields to the area's score. Start each field at its
weight and take off only what you can prove (file:line, repro, fix). A field with no evidence
line scores at most 80% of its weight. A report with a field missing is incomplete: it gives no
score for that area.

### Engineering (eng)

The eng-audit rubric, unchanged, as fields:

| Field | Weight |
| --- | --- |
| Checked (every key rule pinned by a law, proof or hand-worked case; gates green) | 25 |
| Untangled (one owner per rule, no second copy, clear module seams) | 20 |
| Safe by construction (types and schemas make the wrong state unwritable) | 20 |
| Standard and lean (platform and library first, nothing unused) | 15 |
| Legible contract (names, docs and errors say what a host gets) | 20 |
| Bonus: proofs (specs and laws past the key rules) | up to 10 |

- **95**: every key rule pinned by a law or hand-worked case, one owner per rule, no blocker,
  every gate green, and the code reads like the best of the comparables' cores.
- **85**: gates green, key rules checked, a few duplicated helpers or loose casts with a named fix.
- **70**: a key rule unchecked, a second copy of a rule, or a flaky gate.

### Developer experience (dx)

| Area | Weight |
| --- | --- |
| Install and distribution (published, package names, peer deps, changesets) | 15 |
| Docs (README, docs/, llms.txt, copy-paste examples per task) | 15 |
| API ergonomics (lines to the first result, names, consistency) | 20 |
| Types (strict, discriminated, clean d.ts, `skipLibCheck: false`) | 10 |
| Errors (typed, say what to do, never a raw TypeError from inside) | 10 |
| Theming and dark mode | 10 |
| SSR, React 18 and 19 | 10 |
| Bundle and tree-shaking | 10 |

- **95**: a host goes from `pnpm add` to a themed, server-rendered result from their own rows in
  under 10 minutes using only the docs, every wrong input gets a typed error that names the fix,
  and nothing needs reading the source.
- **85**: every task works from the docs, one or two need a detour, errors are mostly typed.
- **70**: a task needs the source, a wrong input crashes from inside, or a package cannot be
  installed as documented.

### UX (ux)

Check whether a viewer can read the result, see the active filter scope, and find the next
action without a walkthrough. Flag repeated tile titles, helper text that narrates controls,
decorative badges and wrappers, and motion or color without a data or interaction purpose.
Keep units, period, partial data or freshness, and meaningful legends where the viewer needs
them. Put optional metric detail near the relevant number. Score each issue within Data, numbers
and labels, Interaction, or the existing field that best fits its root cause.
Adapted from [LLM UI Smells & How to Avoid Them](https://gist.github.com/birep/bb865b2799d3f86d55fde62d7911afbb).

| Area | Weight |
| --- | --- |
| Data, numbers and labels (formats, precision, units, names, honest scales) | 25 |
| Colour and contrast (WCAG computed, colour-blind safe, meaning not colour alone) | 15 |
| Interaction (pointer, keyboard, touch, focus) | 15 |
| Accessibility tree (roles, names, tables, live regions, screen-reader reading) | 10 |
| Responsive (375 px, small tiles, long and RTL/CJK text) | 10 |
| States (empty, error, loading, no access, partial) | 10 |
| Spec claims on screen | 15 |

- **95**: hostile data never produces a wrong or unreadable screen, every colour passes WCAG
  1.4.3 and 1.4.11 in both themes and survives deutan, protan and tritan simulation, keyboard and
  touch reach everything, and every claim in the spec holds on screen.
- **85**: curated data looks best in class; a few hostile cases degrade without lying.
- **70**: a viewer can read a wrong number, an unnamed series or an overflowing overlay.

### Performance (perf)

| Area | Weight |
| --- | --- |
| Hot paths at realistic sizes (median and p95) | 25 |
| Large data (10x and 100x realistic; decimation, aggregation, limits) | 20 |
| Algorithmic hygiene (no hidden quadratics, no per-item construction of costly objects) | 10 |
| React: render counts, hover, resize | 20 |
| Output size (SVG/DOM nodes, payload bytes) or server and SQL when in scope | 10 |
| Bundle and dependency weight (gz per entry) | 15 |

- **95**: no super-linear path in the scope, large sizes degrade by design (decimation, caps), no
  interaction visibly drops frames, and no size is 2x or more behind the best comparable.
- **85**: realistic sizes are fast; large sizes degrade linearly with a known cap.
- **70**: a realistic size takes visibly long (over 16 ms per frame of interaction) or a large
  size freezes the tab.

### Build against spec (spec)

Severity-weighted, not a pass ratio. Each claim belongs to one field; a field starts at its
weight. Per claim that fails on hostile valid input: a wrong number or a leaked row costs 8 to
12; a claim that misleads a reader (a misleading picture, a lost name, a wrong caption) 4 to 8;
a claim that holds except at an edge the spec does not exclude 2 to 4. A field does not go below
zero. A failure found by more than one probe counts once. Report the PASS and FAIL count per
field.

| Field | Weight |
| --- | --- |
| Numbers and rows (values, totals, comparisons, no row leaked or lost) | 30 |
| Access and isolation (who sees what, locks, tenancy) | 15 |
| Time and ranges (zones, calendars, comparisons, buckets) | 15 |
| Names, labels and captions (what a reader is told) | 15 |
| Refusals and errors (what is refused, and what it says) | 10 |
| Docs and examples as written (every documented call runs and does what it says) | 15 |

- **95**: every claim holds on every hostile valid input tried, and the probes are the hard ones.
- **85**: the claims hold except at a few edges, none of them a wrong number.
- **70**: a claim fails on ordinary data, or a wrong number reaches the screen.

### Security (security)

The [security-audit](../../security-audit/SKILL.md) boundaries, as fields. A critical finding is
a blocker; a high costs its field at least half its weight.

| Field | Weight |
| --- | --- |
| Access and tenancy (every endpoint asks `can`; tenant scope on every read path) | 25 |
| Injection (values parameterized, identifiers quoted, nothing raw from a request) | 15 |
| Output (SVG and HTML escaped, links checked, CSV neutralized) | 15 |
| Requests (origin, content type, body size and depth, error text) | 10 |
| Secrets and seals (keys, constant-time checks, binding, expiry) | 10 |
| Denial of service (row caps, deadlines, bounded loops and regexes) | 10 |
| Agents (no tool exceeds the viewer's grants or publishes without a person) | 10 |
| Supply chain (`pnpm audit --prod`, exact pins) | 5 |

### Generality (generality)

The eight questions of the [generality review](../../eng-audit/references/generality.md), as
fields. Score against three unlike hosts (a SQL host, a query-provider host, and one more the
scope suggests); a term from one host in kit code is a blocker. The kit is for anyone: it must
work with no knowledge of any one product. Two standing probes: sketch how a host builds its own
variables (dashboard-level values used in filters and queries) and its own formulas through the
existing seams (params, the filters slot, extras, calc formulas, the query provider, controls),
with no new kit feature; score "A host extends it without a fork" and "Composition over a new
path" on those sketches.

| Field | Weight |
| --- | --- |
| Primitives, not named cases | 15 |
| Every choice explicit | 10 |
| One shape per concept | 15 |
| No ambiguous values | 10 |
| No one host's knowledge in the kit | 15 |
| A host extends it without a fork | 15 |
| Nothing declared and not honoured | 10 |
| Composition over a new path | 10 |

