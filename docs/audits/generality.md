# Generality ledger

The standing record of the [generality review](../../.agents/skills/eng-audit/references/generality.md):
where the contracts are narrower than a general dashboard system needs, what was decided,
and what closed them. Newest first in each section.

## Open

| Limit | Question | Why it is open | Close it by |
| --- | --- | --- | --- |
| Drill's generated labels are English: a number's bucket labels ("< 2", "2 to 8", "8 or more") and the change Breakdown's column labels ("Before", "Change", "Size of change"). React draws its own words from `messages`; API and MCP clients read these labels. | 5 | Found 2026-11-14. Decided: like a calc's default label ("Calc 1"), a default the host can name. | `buckets: { edges, labels }` on a number, and the change labels from the server's `messages` option. |
| The default Items title is found by English field names (`name`, `title`, `subject`, `summary`, `label`). | 5 | Decided 2026-11-14: a default only; `records.title` names it in any language, and the default never picks an id or email. | Keep `records.title` the way to say it; `check` warns when a source with Items has no title. |
| Items show a sum's or average's operand per row (the value column) whenever no hidden or sensitive field reads that column. | 4 | Decided 2026-11-14: the rows behind a sum are what a viewer asks for; a column the model keeps back is never shown. | A per-measure `drill: { values: false }` if a host needs the total without its rows' values. |
| Drill Items for a distinct count list its values, not the entity behind them: "active accounts" cannot list the accounts' own rows with their fields. | 1, 3 | Found 2026-11-14. | A `drill.items: { source, via }` hint that lists a parent source's rows through a join, built on `exists`. |
| Snapshot measures (`partitionBy`) and running totals do not drill: Breakdown and Items say why. | 1 | Found 2026-11-14; `partitionBy` was validated but not read. Since 2026-11-16 the model refuses it (`PARTITION_UNSUPPORTED`). | Give `partitionBy` its meaning (the last value per partition in a bucket) and drill its last rows. |
| Breakdown offers no one-to-many field ("by tag"), and a source's per-tenant custom fields cannot be offered. | 1, 3 | Found 2026-11-14. | An `exists` step labelled "a row can appear in more than one"; a runtime `dimensions(tenant)` hook validated like the static model. |
| Drill on a public link is refused. | 4 | Found 2026-11-14: the tile's own groups could be safe, Items are not. | A per-dashboard grant from someone with `manage`, tile groups only, no Items. |
| Sampled or approximate measures are not marked, so a drill's counts cannot say "about". | 1 | Found 2026-11-14. | `sampled` and `approximate` on a measure, carried to the receipt and the drill header. |
| A dashboard an agent made is owned by the agent (`owner: { id, kind: "agent" }`), with no `for`: a rule "people edit what their agents made" cannot be written from the resource. | 4 | Found 2026-11-13. | Add `for` to the dashboard owner, from the agent's `viewer.agent.for`. |
| `Viewer.timezone` and `Viewer.locale` are accepted but not read: a viewer cannot see time in their own zone. | 6 | Found 2026-11-13. | Read `viewer.timezone` after the dashboard's zone, and key the cache by it. |
| Builder preset names ("Share of tasks") are built in English in state, not from `messages`. | 5 | Found 2026-11-13. | Store the preset kind with the calc and name it through `messages`. |
| The builder's time choices are fixed: one total, day, week or month; last 7, 30 or 90 days or this year. No hour, quarter, year or custom range. | 1, 6 | The common cases first. | Grains from the time field's own list; a custom range in the same row. |
| The builder's presets read the first measure only, and there is no free formula ("(A + B) ÷ C"), though the query takes any formula. | 1 | The presets came first. | A formula row that writes any formula over the query's entries, presets included. |
| `of: "previous"` needs a query without a grain, so a per-bucket change (week over week on a line) cannot be said. | 1 | The comparison pass has its own buckets; pairing bucket to bucket is not built. | A previous ref per bucket, pairing each bucket with the one a period back. |
| Comparisons are two names, `previous_period` and `previous_year`. | 1, 6 | Covers the common cases. | An offset form (`{ shift: n, unit }`) with the two names as presets. |
| Formulas have `+ - * / abs` only: no min, max, conditional or default-for-null. | 1 | No caller yet. | Add operators as the editor needs them, each with a hand-worked case. |
| Totals fold every dimension at once; no subtotals by one dimension. | 3 | No caller yet. | The marked-row shape already carries it: a row marking a subset of dimensions `all`. |
| One dimension at most keeps Other. | 2 | Two would multiply folded rows; no chart draws it. | Allow it when a renderer needs it; the marks already say which dimension folds. |

## Closed

| Date | Limit | Fix |
| --- | --- | --- |
| 2026-11-14 | Drill-in read only counts honestly: a sum, average, percentile, distinct count or ratio listed rows that did not add up to the mark, and a measure's own `where` was not applied. | One population owner (measure `where`, line filter, operand set) for Items, Breakdown, the SQL engine, custom layers and the oracle; Items per measure kind (sums with an exact value column, ranked non-null rows, distinct values, a ratio's denominator rows flagged by its numerator); laws per kind. |
| 2026-11-14 | Drill named a group by its values and Other by its member, so a link could widen or change meaning, and a viewer could see what the person who shared it saw. | Selections are issued by the server from the engine's cut metadata (exact kept sets, search included), sealed once per answer and bound to the viewer's access, the execution and the steps before. A link opened by another viewer opens without their values, cut to what the opener may read. |
| 2026-11-14 | A drill could add fields the viewer had no grant on (Over time's time field, Items columns, free-query projections) and send a key a sensitive field reads. | Every member a drill adds needs `view`; a sensitive or hidden key leaves as an HMAC id and builds no link; source `drill: false` is enforced on the server. |
| 2026-11-13 | Core assumed every host has many tenants and row rules: a model needed tenant keys, every source a tenant binding and a policy, and every viewer a tenant. | Both are opt-in: a model of one tenant leaves them out, `init` runs without `--tenant`. Once a model has keys, every source must still be tied to them (refused by validation, engine, oracle and plan check; law `untied-tenant`). |
| 2026-11-13 | A widget's `display` was an untyped bag, yet `keepDateRange` in it changed the answer, and clients guessed what a tile depends on. | `display.keepDateRange` is typed (`Display`); core's `tileInputs` names everything composing a tile reads, and a law checks that equal inputs compose equal tiles. |
| 2026-11-13 | The dashboard list and history stopped at 200 rows. | The list pages through every dashboard and checks `can` on all; history comes 50 at a time with a cursor. |
| 2026-11-13 | There was no command to add, rename, reorder or remove tabs. | `tab.add`, `tab.update`, `tab.move`, `tab.remove`, in the layout invariants test and the review laws. |
| 2026-11-13 | The dashboard resource passed to `can` had only its id. | It carries `owner: { id, kind }` for a stored dashboard. |
| 2026-11-12 | Layout was set only where a widget was added. | A grip and a corner move and resize a tile (keyboard too), previewed with the same rule the server applies (`placeItem`, with upward `compact`). |
| 2026-11-13 | The builder's chart kinds were a fixed list, so a host's own renderer could not be picked. | The builder offers every registered renderer, the usual four first. |
| 2026-11-13 | The library's tables could only be created by its own `migrate`, outside the host's migrations. | `generate` writes Drizzle (Postgres or SQLite), SQL or Kysely for the host's own tool; `migrate` stays for hosts without one. |
| 2026-11-12 | `of: "total"` meant the bucket's total under a grain, so a share of the whole range per bucket could not be said, and a reader could miss the switch. | `total` is always the range; `bucket` is the group's time bucket. `shareOf(ref, "bucket")` writes the bucket share. |
| 2026-11-12 | The React components' words were English and fixed ("Other", "Total", "None", "Loading", range presets and more). | One `messages` option on the provider covers every word; `ENGLISH` is the default. |
| 2026-11-12 | A calc's `format` was accepted and ignored, and its column was labelled by its alias ("c1"). | Calc columns carry `format`, `label` and a currency's shared unit; React formats percent and duration. |
| 2026-11-12 | A dimension's limit narrowed totals and `total` refs to the kept values, so a segment's Other read a share of itself. | Totals and `total` refs read the uncut query; a law checks that a cut never changes a kept group's values or the totals. |
| 2026-11-12 | Calc functions were a closed list (`fn: "share" \| "change"`). | Formula refs read the total or previous row (`{ ref, of }`) plus `abs`. `shareOf` and `changeOf` are presets that write ordinary formulas. |
| 2026-11-12 | A limited dimension ranked by the rows' order. | `rankBy` on the dimension, defaulting to the first measure descending. |
| 2026-11-12 | The result had a field per kind of row (`rows`, `other`, `totals`, `segmentOther`), and a segment's Other was a null that collided with a real empty value. | One row list; folded dimension cells carry `{ mark: "other" \| "all" }`. |
| 2026-11-13 | Data could only come from one Postgres database the library queried itself. | A source can be a query of the host's own (`sql`), and a connection can be a custom source that answers one grouped read and one records read, with every access filter already bound; the library composes totals, top N, Other and comparisons from them. `table` and `sql` are one or the other in the types; source sql takes no parameters. |
