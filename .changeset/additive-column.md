---
"derive-dashboards": minor
---

An answer says whether a measure adds up, and the bar chart stops stacking what does not.

- **`additive` on a measure's column.** `true` for a count or a sum, whose parts make a whole; `false` for an average, a rate, a percentile, a minimum, a maximum or a distinct count. It is the model's merge rule for the measure, so a renderer reads it and never guesses from a format. It is absent on a calc, and on an answer made a release back.
- **A bar chart split by a second field stacks only where the measure adds up.** The parts of an average or a rate now stand side by side: stacked, they reached a total that meant nothing. A measure that adds up stacks as before, and so does an answer that does not say.

The contract version changes, so answers cached in the older shape are not read.

For a renderer of your own: read `column.additive` before you stack or sum a split.
