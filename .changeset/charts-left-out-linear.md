---
"derive-dashboards": patch
---

A chart of many rows draws quickly again. When ranked bars, a funnel, a dumbbell, a waterfall or a grid has more rows than room, it writes one line naming what it left out ("Not shown: Plan 28, Plan 29, 11 more"). It found how many names fit by measuring the whole line once for every count of names, so the time grew with the square of the rows: a 2,000-row bar chart at 600 by 300 took about 300 ms to lay out, and a 2,000-step funnel the same. It now finds that count by doubling from one name and then halving, measuring a few dozen short lines whatever the number of rows, and the same chart takes about 7 ms (0.9 ms at 200 rows). In the built-in words the line says exactly the words it said before, and so it does in a host's own `notShown` words that part two names by something wider than a digit (", ", " · ", "、"). Words that part names by nothing can make a line narrower as it names more; there the line may name fewer than before, and it still fits.
