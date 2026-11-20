---
"derive-dashboards": minor
---

A number tile sets a large value in whole units. An amount or a plain number of a thousand or more is rounded to the unit, so 1,487,340.03 US dollars reads "$1,487,340"; this holds for a measure and for a calc alike. The number's `title` is the value as a table writes it (an amount with cents to two places), and what opens its rows is named by the number as it is seen. Values under a thousand, percents and durations are written as before, and so is every other place a number is written: the second figure, the period before, tables, charts and exports.

`display.full: true` on a number widget writes the large value in full whatever its size. `formatHeadline(cell, column, format)` is exported beside `formatCell`, for a tile of your own.

A value a driver sends as its text, in a measure or a calc of numbers, is written as any number of that column is: grouped, with its unit, to the places the column is written in. It was written as the raw text. A group that is a number (a year, an id) is still written as its text.

A headline's negative is written with a true minus, as the change under it is.
