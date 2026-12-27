---
"derive-dashboards": minor
---

Small charts are headed by their total over the range. A panel used to say its last period alone,
so a count with nothing yet today read "0 so far" over a chart full of values. A measure that does
not add up still says its last value.

A `line` tile takes two new display options: `fromZero` starts its axis at zero, and `joinGaps`
draws its lines on over periods with no value in place of a break.
