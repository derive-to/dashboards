# Embedded dashboard styling and drill comparisons

**Release held after the third performance-repair review.** UX scored 84, performance 88, and engineering found a reproducible failing grid law. Two local follow-up commits fix the law, first-open delay and reported chart issues. The independent grades apply to the reviewed commit. [Final review and verification](#third-performance-repair-review)

**Initial three-round audit.** The candidate was `4a43d97497b5b1d43928b8ca40e8cbeda7e6e356`, compared with `a6d28c9ef9feef0128bf63a9384f638a7556de73`. All nine engineering gates passed, including 2,603 runtime tests. Five reviews reached 90. Performance scored 83. No final reviewer reported a blocker. The [full audit](../../.agents/skills/full-audit/SKILL.md) requires 90 in every review and ends after three rounds in fix mode. No feature branch was pushed or package published as part of this audit.

| Review | Round 1 | Round 2 | Round 3 | Final blockers | Local reviewer report |
| --- | ---: | ---: | ---: | ---: | --- |
| Engineering | 84 | 91 | 92 | 0 | `.audit/eng.md` |
| Developer experience | 80 | 86 | 91 | 0 | `.audit/dx.md` |
| User experience | 68 | 82 | 90 | 0 | `.audit/ux.md` |
| Performance | 91 | 84 | **83** | 0 | `.audit/perf.md` |
| Specification, Opus | 88 | 97 | 97 | 0 | `.audit/spec.md` |
| Specification, Sol | Incomplete | 88 | 95 | 0 | `.audit/sol.md` |

All rounds used [the same rubric](../../.agents/skills/full-audit/references/bar.md), blob `97d9a4cb52fd80a4028b6fe24c8586f44169ad1c`. Scores belong to the indicated commits. Each round used fresh reviewers. The candidate is on the local branch `design/embedded-dashboard-styling`. The set of measured workloads grew to include one million source rows and 850 already-loaded records in the final round.

## Performance repair and independent recheck

The performance review rose from **83 to 92** on `478b140ebba9052b0946a55db3b703c83b252624`. Engineering scored 93 with one generality blocker, DX 89, UX 77 and Opus spec 97 (36 of 37 claims). Sol verified 23 and left 14 unverified. Its provisional 80 is an incomplete review. The audit reports and replay scripts for this round are in the local `dashboards-wt/audit-drill-perf-repair/.audit/` checkout.

- **PostgreSQL.** A single statement returns the named groups, Other and the exact distinct-customer total. A local million-row comparison using the public handler and PGlite fell from 854 to 459 ms median over five warm requests. The independent reviewer measured 460 ms on that workload, including 452 ms in the database. Engineering compared 800 generated queries with the oracle.
- **Records.** Both layouts draw a page of at most 100 records. Switching layouts with 850 loaded went from 38–53 ms to 4–6 ms in the built-in browser. Dialog element count fell from 7,684 to 487. The independent review found that loading a batch left read-only rows offscreen. The follow-up focuses and scrolls the first new record in both layouts. Browser measurements placed record 51 in view in the summary and record 101 in view in All fields.
- **Trend.** At 2,000 periods the test-DOM median for a pointer step fell from 28.7 ms to 0.12 ms. At 365 periods the reviewer measured 0.15 ms per hover and 3.6 ms median per arrow-key step. A separate correctness fix carries the rolling range's reporting cutoff from the server. The sample showed “so far” on the current week and “part of the period” on its clipped first week.
- **Release findings.** The generality ledger now records when a comparison is available on a group label, including new and null groups. Startup config errors use `DOCUMENT_INVALID`. Malformed drill requests identify the affected view field. The Records guide follows the configured column order. The follow-up also corrects focus indicators, shared breakdown scales and wrapping in the phone comparison.

## What held the release

| Workload | Final candidate | Independent check and repair to evaluate |
| --- | --- | --- |
| Group comparison on a large source | The server issues a total query, a top-groups query and a query for Other. In PGlite the reviewer measured median request times of 78 ms at 100,000 source rows and 738 ms at one million. | The rerun at 100,000 rows took 76 ms and emitted three queries. A separate million-row SQL benchmark took 638 ms for the three-query shape and 314 ms for a prototype that ranked the groups and aggregated once more. Its equality join drops null coupon keys. A replacement must preserve null groups, exact and filtered totals, distinct counts, ratios and viewer scope. [Comparison query](../../packages/derive-dashboards/src/drill-comparison.ts) |
| Opening All fields after loading many pages | The full table mounts every loaded row. With 850 records, the dialog held 7,684 elements. | Five switches to All fields took 13–17 ms at 250 records and 37–49 ms at 850 in T3’s built-in browser. Rendering only the visible rows would need to preserve keyboard navigation, screen-reader access, pinned record names and previously loaded pages. [Records table](../../packages/react/src/drill/Items.tsx) |
| Moving across a long trend | Every column rerenders when the active period changes. At 2,000 periods the test-DOM benchmark measured about 18 ms of React render time per hover step. | Reusing unchanged columns brought React time to 10.5 ms. Median time for the whole hover step fell from 28.5 to 14.2 ms in the scratch build. At 30 periods the candidate took 1.75 ms per step. [Trend columns](../../packages/react/src/drill/Trend.tsx) |

The SQL fixtures ran locally against synthetic data. The table measurements used a browser at 1280 × 800. The trend measurements used React’s profiler and a test DOM. The three workloads measure different costs. The prototype changes are outside the candidate.

## Viewer and host findings

**Rows on a phone.** Opus verified 35 of 36 claims. Sol recorded 34 of 34 numbered statements as passing. They differed on “Rows on a tile opens Records.” The underlying view is `items`, but the phone initially shows the value and a **View details** button. An independent Chromium check with touch input at 375 × 812 found zero visible records after the first tap and 50 after the second. Tapping a metric also opened its intended preview. The explicit Rows action should open Records on the first tap. On desktop it already does. [Panel](../../packages/react/src/drill/DrillPanel.tsx)

**Phone layout and keyboard access.** At 375 px, “Acceptance rate” split after “Acceptan” in a 71 px column. Expanded plan names also wrapped mid-word. The comparison needs column widths that leave room for headings while keeping numbers aligned when a group expands. The three drill tabs lack associated tab panels, an existing accessibility gap. The empty-state wording and a 4.24:1 accent-on-tint token pair remain leads. Reviewers did not observe unreadable text using that pair. [Theme](../../packages/react/theme.css) · [Tabs](../../packages/react/src/drill/DrillTabs.tsx)

**Ranking.** The first displayed measure determines the ten named comparison groups. With acceptance rate first, a coupon accepted once in one offer ranked first. A coupon accepted seven times in twenty offers fell under Other. The total still included all 132 offers. The comparison follows the documented rule. The standard Breakdown instead ranks a rate by the number of underlying rows. [Table contract](../react.md) · [Comparison query](../../packages/derive-dashboards/src/drill-comparison.ts)

**Host errors and integration.** Invalid code-defined dashboards fail at startup with field-level issues, but the outer `400 BODY_INVALID` code describes an HTTP request error. A malformed field tuple omits the affected group key. A custom renderer has to retain the original answer row for `drill.compare`, and a copied row gives no action. The endpoint guide documents the comparison response without a summary. The changeset omits that detail for direct API consumers. The short agent guides omit the custom-renderer method and theme tokens. Startup validation and runtime field selection implement overlapping eligibility checks, and validation of an older document relies on matching the previous issue text. The current fixtures passed in both paths. The server correctly refuses unavailable fields, though a comparison button can still appear for a field the viewer cannot read. A separately tested out-of-range row index is refused by the server with an inaccurate stale-link message. [Validation](../../packages/core/src/document/display-comparisons.ts) · [Renderer API](../../packages/react/src/drill/props.ts) · [Endpoint guide](../endpoints.md)

**Cost of the default theme.** The change added about 1.9 KiB of compressed shared CSS. Drill styles load with the dashboard. The DX reviewer also measured 18.6 KiB of deferred JavaScript with Recharts in the workspace benchmark. The esbuild module list showed two copies of the panel, one from source and one from the built package. A clean app using the candidate tarball emitted one 9,550-byte deferred chunk with Recharts and a 9,549-byte chunk with React alone. The double count is specific to the workspace benchmark.

## Fix rounds and evidence

| Round | Reviewed commit | Change since prior candidate | Corrections and verification |
| --- | --- | --- | --- |
| 1 | `7268404` | 61 files, +2,028 / −641 against base | The main blocker was a palette with 13 colour pairs below ΔE 10 in colour-vision simulations. Runtime probes also found a mismatched inclusive end date and an invalid comparison that passed registration. |
| 2 | `df666ef` | 54 files, +1,006 / −276 | `2e8bd9a` added T3’s built-in browser to the audit instructions. `df666ef` added model-aware validation and clarified selection and date ranges. Tests covered palette separation, half-open date boundaries, missing comparison fields, viewer scope and totals. Recharts still used the card radius, the table scanned rows repeatedly, and cross-year labels omitted years. |
| 3 | `4a43d97` | 33 files, +480 / −204 | `6af5c9a` fixed cross-year ranges, keyboard trend navigation, accessible parent names and group-field errors. `4a43d97` indexed original rows and made both renderer families honor the tooltip radius. The 20,000-row comparison setup fell from 52.5 to 2.5 ms. Repeated original rows and equal-looking rows from different periods have a regression test. |

The graded diff spans 100 files, +3,236 / −843. It builds and installs from a packed tarball with React 18.2 and 19. Tests confirmed that a scoped viewer sees their own comparison totals, ratios are recomputed from their components, and returning from All fields preserves previously loaded pages. At phone width the record name stayed at x=18 through 218 px of horizontal scrolling. Opening the dialog preserved all six measured tile dimensions. Each chart family used the independent tooltip-radius setting. The revised palette's closest tested pair was ΔE 12.9.

The local reviewer reports, scripts and raw outputs are under `.audit/`. Independent reruns are under `.audit/orchestrator/`, including `perf-validation/records-browser.json`, `perf-validation/results.tsv`, `perf-validation/sql-prototype.log`, `ux-touch.log` and `dx-lazy.json`. To repeat the server workload, run `node ../perf/server.mjs 100000` from `.audit/orchestrator/`. The script imports the pinned package and writes its measurements in the current directory. The [Derive audit hub](https://derive.to/artifacts/derive-dashboards-audits-0hk33gg4) could not be updated. The signed-in account has access to the PerThirtySix workspace and the audit artifact returned 404.

## Second independent review of the performance repair

All six reviewers graded `538eda6b9c22341fab63915f4906063d3becb557` against the same base and rubric. None found a blocker. Three scores fell below the release threshold.

| Review | First repair review | Second repair review |
| --- | ---: | ---: |
| Engineering | 93, one blocker | 94 |
| Developer experience | 89 | 89 |
| User experience | 77 | 84 |
| Performance | 92 | 86 |
| Specification, Opus | 97 | 98 |
| Specification, Sol | 80 provisional | 95 |

Sol verified all 37 numbered claims. Opus verified 46 of 47 claims including the changed docs. A numeric grouping of `0.0000001` matched the JavaScript spelling `"1e-7"`. The guide now gives that exact example and distinguishes numbers from decimal strings supplied by a driver. The public API probe returned the same spellings for very small and very large numbers.

Engineering compared the single-statement Postgres plan with the independent evaluator. A separate run of 2,880 generated queries also matched, including ties, null groups and distinct customers across groups. The repo now tests this property in CI. A host integration probe published a custom dashboard through MCP and followed its link through the same dashboard route and React component as the stock dashboard. Commit `ed6b881` addresses the host and engineering findings, including the shadcn colour example, translation guide, typed configuration errors and a stable source-row index for custom renderers.

Replaying the first-open network trace on the reviewed build showed two drill requests for a comparison and two for a value cell. The server returned a normalized selection. The browser cached the answer under that selection and immediately asked for it again. The follow-up skips that specific revalidation. Opening either drill now sends one request. The explicit refresh action still calls the fetcher. The synthetic sample also reproduced a false change notice for two floating-point representations of $2,464.98. The notice now compares the values at the precision the viewer sees.

On the reviewed build, Escape returned focus to an unmarked tile heading and Close returned to the Rows button. Both now return to the original button. The phone comparison keeps the group name in sight during horizontal scrolling. A finger can preview a trend value before committing to its drill. Keyboard navigation updates the focused periods, and a long trend pages without combining values or changing the scale. The performance fixture includes a 12-tile tab for desktop and phone testing.

## Third performance-repair review

Six reviewers graded `90f481894ce4ca8aea4e1935b2169e5b28dde0ea` against `a6d28c9ef9feef0128bf63a9384f638a7556de73` in fix mode. The rubric blob was `97d9a4cb52fd80a4028b6fe24c8586f44169ad1c`. This was the last of the three repair rounds allowed by the full-audit skill. The release missed the bar.

| Review | Round 2 | Round 3 | Blockers or coverage |
| --- | ---: | ---: | --- |
| Engineering | 94 | 97 | One reproducible failing grid law |
| Developer experience | 89 | 90 | None |
| User experience | 84 | 84 | None |
| Performance | 86 | 88 | None |
| Specification, Opus | 98 | 91 | 43 of 46 claims passed |
| Specification, Sol | 95 | 90 provisional | 40 passed, two failed, one unverified. Two claims share a caption defect. |

The six reports and original repros are in the local checkout `dashboards-wt/drill-inspector-final/.audit/`, in `eng.md`, `dx.md`, `ux.md`, `perf.md`, `spec.md` and `sol.md`. The independent SQL checks matched the reference answers for limited groups, Other, distinct totals, null keys and restricted viewers. The performance reviewer measured 454 ms for a one-million-row comparison in one database statement. The rerun at 100,000 rows took 47 ms for the coupon comparison, including 44 ms in the database. Trend hover reused every column. Arrow keys updated two columns. Records paging reused the loaded records.

### Repairs verified after the review

- **Grid-law blocker (engineering).** Seed `-1822849583` failed on zero and the smallest negative double. The grid assigned different shades, but the test discarded the sign and magnitude of the subnormal value before fitting the scale. The heat law now retains that value. The shrunk example failed before the fix, and both the original seed and a dedicated property passed afterward. The product’s scale still distinguishes the two cells.
- **First drill (performance).** On a fresh browser page, the React Suspense boundary delayed mounting the component that requests the records. The network trace showed the chunk arriving around 9 ms after clicking, with the query starting at 305–309 ms. The component still downloads on first use and now mounts when the import settles. In local Chrome on the same synthetic dashboard, median click-to-first-row fell from **349 to 74 ms** for Records (five fresh pages) and from **362 to 49 ms** for a comparison (seven). The corrected first Records request started at 17 ms median. No React internals or host settings were changed.
- **Trend scope and selection (UX, Opus, Sol).** The lifetime revenue headline covers all dates. The chart underneath it covers the last twelve months. Its caption now gives the chart dates and explicitly names the headline’s wider scope. A stationary mouse no longer masks the caption when focus moves. A public API test checked every date, value and relative height in a 2,001-day trend over six pages. Paging issued zero additional requests. Following a valid target returned the original day and count. The follow-up also found and removed dead buttons on the 1,001 days beyond the server’s existing drill limit.
- **Colour and table reading (UX).** A narrow heat grid with no printed values now uses a deeper maximum shade. In the two synthetic dashboard grids the contrast of the deepest cell against the surface rose from 2.06 to **3.77** in light mode and from 2.96 to **5.80** in dark mode. Labelled grids retain the lighter scale for text contrast. On desktop and at 375 px, every offer group now has a row header. A comparable group uses the same title position as its siblings on phone cards. Coupon and plan names can wrap at underscores and hyphens. Separate browser probes exercised the empty, unreadable and failed-request states using controlled responses and confirmed the retry action in the failed state.
- **Configuration and evidence (engineering, DX, Opus).** Startup reports a warning when a comparison key falls outside the dimension’s declared choices. The reviewer’s own fixture contains both `Discount` and `discount`, so both remain valid when they occur. A sparse comparison tuple now raises `DashboardDocumentError` at startup. The public release notes show the named-metric share label and identify the host APIs. The endpoint guide explains the client layout flag. A generated partition law exercises query and measure filters, time ranges, and previous-period reads against the reference evaluator. The public table rendered on the server from fresh packed installs on React 18.2 and 19.2. The React 19 host also exercised startup diagnostics.

The two follow-up commits are `b83f1d91b16cbc2053f732d7a49b2448b03e6ab1` (10 files, +71 / −23) and `5c35793bcea690a42d215e42a3e2ff4231ddcfbf` (25 files, +245 / −110). The latter passed the full workspace check with **2,627 runtime tests and 16 type tests**, the 10 consumer integration checks, the package and worker smoke checks, both package linters and a clean tarball installation. Local replay logs are in `.audit/final-followup/` and `.audit/repair-check-host/final-repair-suite.log`.

### Remaining release evidence

A 12-tile dashboard resize on the repaired build took 3.8 ms median and 4.1 ms p95 on desktop, and 12.9 ms median and **17.5 ms p95** at phone width in a local Chrome run. Disabling the document-level dialog selectors produced no repeatable improvement in the paired test. Content-visibility on whole cells improved one phone benchmark but introduces size and paint containment for host renderers. No such change was included. The query still reads the filtered population twice to retain an exact distinct total across groups. The reviewer also measured 18–21 ms for occasional 100-row records actions and a 6.8 kB gzip increase in the deferred Recharts bundle against main.

API and MCP edit errors direct a caller to their permitted Breakdown fields. The generic store has no authenticated viewer’s list to return. Unknown host display extensions remain accepted for compatibility. The suggested Tailwind shadow fallback issue was unverified. The local sample’s card layout, colours and measurements were checked against synthetic Churnkey data.

The audit hub returned HTTP 404 when read by artifact ID under the current account. This report records the results locally. No independent score has been issued on either follow-up commit. No feature branch, npm release or production deployment was published during these rounds.

## Release decision after the additional independent round

The maintainers approved shipping commit `5c35793bcea690a42d215e42a3e2ff4231ddcfbf` with the remaining UX findings. The review used rubric `97d9a4cb52fd80a4028b6fe24c8586f44169ad1c` against base `a6d28c9ef9feef0128bf63a9384f638a7556de73`. Normal CI and package publication checks still apply.

| Review | Score at release decision | Blockers reported |
| --- | ---: | ---: |
| Engineering | 94 | 0 |
| Developer experience | 90 | 0 |
| UX | 84 | 0 |
| Performance | Pending at decision | |
| Build against spec | 96 | 0 |
| Independent second spec review | 95 | 0 |

Both spec reviews verified all 46 numbered release claims. One also checked two further claims from the documentation. Engineering passed the full workspace check, Node and Workers smoke checks, and package validation. The independent consumer installed the tarball and rendered the comparison on React 18 and 19.

UX came in six points below the usual release threshold. In the default light palette, series five and Other were close under a protan simulation (ΔE 3.3). Empty-string coupons rendered with an unnamed row, while null coupons showed “No coupon”. The comparison correctly ranked ten coupon groups by the first measure but left the ranking and the contents of Other unexplained. At 375 px a long group name occupied a 189 px tall row. These findings were reproduced on the candidate and accepted for this release.
