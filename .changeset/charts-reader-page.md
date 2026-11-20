---
"derive-dashboards": patch
---

A chart's live text names every series at a stop. Where a series has no value, the keyboard now hears it ("Jan 12. open 2. done –") instead of nothing, and a value that opens says "Open what is behind it." last, after every value. The hidden table writes only the page it shows (at most 512 cells), so a line of 50 series over 10,000 days mounts in 208 ms instead of 439 ms and redraws on resize in 170 ms instead of 371 ms; no resize rebuilds or compares the whole table.
