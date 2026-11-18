---
"derive-dashboards": minor
---

An answer says whether each measure and calc adds up, and no chart stacks or sums what does not.

- **`additive` on every measure's and calc's column.** A measure says it by the model's merge rule: `true` for a count or a sum, whose parts make a whole; `false` for an average, a rate, a percentile, a minimum, a maximum or a distinct count. A calc says it by its formula: `true` for sums and differences of values that add up, and for one times or over a constant, so a share of the total adds up; `false` for a rate, a constant offset or a previous value.
- **One reader, `addsUp(column)`, and one rule for an answer that does not say.** `addsUp` (from `derive-dashboards/core`) is true only where the column says `additive: true`. An answer from an older server, which does not say, is never stacked or summed. Both chart packages read it, so they no longer differ.
- **A bar chart split by a second field stacks only where the value adds up.** The parts of an average or a rate now stand side by side: stacked, they reached a total that meant nothing.
- **The model check refuses a merge its kind cannot take** (`MEASURE_MERGE`). A count (without `distinct`) and a sum take `"sum"`; a min takes `"min"`; a max takes `"max"`; an average, a distinct count, a percentile and a ratio take only `"none"`; every kind takes `"none"`. A model that declares anything else (an average with `merge: "sum"`) no longer loads: `defineModel` throws and names the measure. Set its merge to one its kind takes.

The contract version and the engine version change, so answers cached in the older shape or made by the older code are not read. Upgrade the server and the browser together: a browser on this release draws a split from an older server side by side until the server says what adds up.

For a renderer of your own: ask `addsUp(column)` before you stack or sum a split.
