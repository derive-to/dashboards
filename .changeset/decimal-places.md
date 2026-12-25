---
"derive-dashboards": minor
---

Every percent is written by one rule, two decimals at most, as any other number: "67%", "4.5%", "14.49%". Before, a cell read "25%" where a tile read "25.2%", and a change read "0.5 pts" of a rate that moved by 0.48.

The decimals are yours to set. `percentPlaces` on the provider fixes those of every percent and change that asks for none of its own (`percentPlaces={1}`: "67.0%" beside "4.5%", `{0}` for whole percents). `display.changePlaces` on a number tile, "Change decimals" in the builder, sets its change alone. A measure's, calc's or column's `places` still has the last word. A chart's `measure` takes `places`, and `Env` takes `percentPlaces`.
