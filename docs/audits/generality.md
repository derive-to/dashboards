# Generality ledger

The standing record of the [generality review](../../.agents/skills/eng-audit/references/generality.md):
where the contracts are narrower than a general dashboard system needs, what was decided,
and what closed them. Newest first in each section.

## Open

| Limit | Question | Why it is open | Close it by |
| --- | --- | --- | --- |
| A calc's `format` is accepted but no result column or renderer reads it. | 7 | Found 2026-11-12. | Carry `format` on the calc's result column and format by it in React. |
| `of: "previous"` needs a query without a grain, so a per-bucket change (week over week on a line) cannot be said. | 1 | The comparison pass has its own buckets; pairing bucket to bucket is not built. | A previous ref per bucket, pairing each bucket with the one a period back. |
| Comparisons are two names, `previous_period` and `previous_year`. | 1, 6 | Covers the common cases. | An offset form (`{ shift: n, unit }`) with the two names as presets. |
| Formulas have `+ - * / abs` only: no min, max, conditional or default-for-null. | 1 | No caller yet. | Add operators as the editor needs them, each with a hand-worked case. |
| Totals fold every dimension at once; no subtotals by one dimension. | 3 | No caller yet. | The marked-row shape already carries it: a row marking a subset of dimensions `all`. |
| One dimension at most keeps Other. | 2 | Two would multiply folded rows; no chart draws it. | Allow it when a renderer needs it; the marks already say which dimension folds. |

## Closed

| Date | Limit | Fix |
| --- | --- | --- |
| 2026-11-12 | Calc functions were a closed list (`fn: "share" \| "change"`). | Formula refs read the total or previous row (`{ ref, of }`) plus `abs`. `shareOf` and `changeOf` are presets that write ordinary formulas. |
| 2026-11-12 | A limited dimension ranked by the rows' order. | `rankBy` on the dimension, defaulting to the first measure descending. |
| 2026-11-12 | The result had a field per kind of row (`rows`, `other`, `totals`, `segmentOther`), and a segment's Other was a null that collided with a real empty value. | One row list; folded dimension cells carry `{ mark: "other" \| "all" }`. |
