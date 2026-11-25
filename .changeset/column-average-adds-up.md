---
"derive-dashboards": patch
---

A column that stands for several periods is their sum over how many they are, with nothing left over from rounding.

Where a chart has more periods than room, neighbours share a column as tall as their average. That average was worked out a period at a time, and for periods that add up to nothing it often ended a hair to one side: days of −25, 1, 95 and −71 came to 3.6e−15, so a pointer over the column read "3.6E−15" (or "−$1.8E−15") where the average is 0, and the column stood on that side of zero. It is now the sum over the count wherever a float holds the sum, which is exact for whole numbers.
