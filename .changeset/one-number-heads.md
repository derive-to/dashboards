---
"derive-dashboards": minor
---

Small charts are headed by their value over the whole range, when the query asks for it
(`time.whole`). A panel used to say its last period alone, so a count with nothing yet today read
"0 so far" over a chart full of values. The whole is read, never added up from the buckets, so a
median and a count of distinct people are right too. The builder now asks for it.

A `line` tile takes two new display options: `fromZero` starts its axis at zero, and `joinGaps`
draws its lines on over periods with no value in place of a break.

`derive-dashboards/react` exports `valueChange`, the change a number tile says, and `wholeValues`,
each drawn series over the whole range, so a host's own headline over a chart says what a number
tile of the same measure says.
