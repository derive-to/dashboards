---
"derive-dashboards": patch
---

**Two fixes to the picture a drill keeps of its tile (0.26.0).**

- **A table over time and the whole (`time.whole`) is pictured by its rows, not its buckets.** A drill from a row of such a table drew every group's weeks end to end as one row of columns (104 for eight agents over thirteen weeks), none held, and named the last of them. It now draws a column for each row of the table with the one opened held, and the drill has its arrows ("3 of 8") along those rows, which it lacked. A number over time and the whole keeps its weeks.
- **A calendar's day that a drill is of is outlined**, as a heatmap's cell is. Left only at full strength among days that differ by a shade, it was not found. The busiest day's outline gives way to it while a day is held. `calendarChart` takes `best: false` to leave the busiest day's outline and its key out, as `gridChart` does.
