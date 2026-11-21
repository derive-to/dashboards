---
"derive-dashboards": minor
---

A change is written with its sign whatever it is a change of. A calc that reads the period before is a change, and its rises were given a plus only when it was a percent: a column of changes in points read "2.32" over "−0.72". It now reads "+2.32", an amount "+$340.03", a time "+1.5 min"; no change is "0" with no sign. An axis tick of a change has its sign too (`formatTick`). `signOf(column)` in `derive-dashboards/core` is the rule itself, as the `Intl.NumberFormat` option a writer of your own takes.
