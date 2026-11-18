---
"derive-dashboards": patch
---

A number that is not zero is never written as zero. A value too small for its two decimal places (0.0004, a share of 0.02%, $0.004) was written "0", "0.0%" or "$0.00" in tiles, tables and tooltips; it now keeps its first two figures, and under a millionth those with its power of ten (5.6E-17), on a chart's axis too. Zero, and every number its places already held, read as before.

A chart's value axis writes each tick in three figures. One decimal place had written the ticks 0.05, 0.1 and 0.15 all as "0.1", and 0.25 as "0.3".
