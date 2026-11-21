---
"derive-dashboards": minor
---

A table's column of large amounts is written in whole units, as a headline is. A dashboard read "$1,491,464" in its headline and "$1,491,463.97" in the total of the table under it, with cents on every six-figure sum. A column of amounts or plain numbers is now set in whole units when every value in it is a thousand or more (or nothing): "$821,016". The value in full is the cell's `title` once the pointer is over it, and a CSV keeps every digit. A column with any smaller amount is left as it was: no amount in it is rounded. `display.full: true` on a table writes every column in full, as it does for a number tile.
