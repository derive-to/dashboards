---
"derive-dashboards": minor
---

Charts now say by name what they had no room to draw, and never hide what matters most.

- A chart that leaves rows or panels out names them where they would have gone ("Not shown: e, f, 3 more"; in a tile, the dashboards' own `notDrawn` words) and lists them in the scene as `left`. Hosts can translate the line with the new optional `notShown` word.
- Small multiples draw the series that reach highest when not all fit, so the largest series is never the one hidden.
- A ranked bar always carries its number: in full where there is room, short (the measure's tick) where there is not, and with the row names left to the tooltip and the table in the smallest tiles. A bar chart with room for no number draws no bar, so a bar below zero never looks like one above it. At 160 by 100, bars of $1,487,340.03, $0.004 and −$205.35 now read "$1.49M", "$0.004" and "-$205".
- A name cut to fit carries its whole text as `full`, written as the SVG `<title>`, so a pointer resting on it reads all of it.
