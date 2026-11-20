---
"derive-dashboards": minor
---

A number tile sets a large value in whole units. An amount or a plain number of a thousand or more is rounded to the unit, so 1,487,340.03 US dollars reads "$1,487,340"; this holds for a measure and for a calc alike. The number's `title` is the value as a table writes it (an amount with cents to two places, a whole amount with none), and what opens its rows is named by the number as it is seen. Values under a thousand, percents and durations are written as before, and so is every other place a number is written: the second figure, the period before, tables, charts and exports.

`display.full: true` on a number widget writes the large value in full whatever its size. `formatHeadline(cell, column, format)` is exported beside `formatCell`, for a tile of your own.

A value a driver sends as its text, in a measure or a calc of numbers, is written as any number of that column is: grouped, with its unit, to the places the column is written in. The text may have a plus before it, or a point with no digit before or after it. It was written as the raw text. A group that is a number (a year, an id) is still written as its text.

Every figure of a number tile writes a negative with a true minus, in the place the locale writes its sign: the large value, the change under it and the second figure. A currency written to three places (a dinar) keeps them, as a headline and everywhere an amount with a fraction is written, where every currency was cut to two.

The large value is sized by its tile's width and its own length (`--dd-chars`, set on it), so a long amount is set smaller, down to 14px, and past that goes onto a second line. It is never cut.
