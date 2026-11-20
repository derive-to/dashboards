---
"derive-dashboards": patch
---

On a phone, a tap on a Recharts bar or line shows its value first and a second tap opens it, as the built-in charts and the drill's Over time already did: every kit reads one rule, `tapOpens`, and `useTapPreview` from `derive-dashboards/react`.

A period still running says "(so far)" after its name in the Recharts tiles' tooltip and data table, in every mark's name for a screen reader, and in a table's cell (`bucketName`). Its bar in the Recharts kit is outlined, dashed, in its series' colour, which stands at 3:1 on the surface; the faint fill alone did not.

A drillable table keeps its rows, cells and headers for a screen reader: what opens is a button inside the cell, never the cell or the row made a button.

A headline number is never cut: past the least size it shrinks to, it is written in its compact form ("$12.3T").

A tile the server failed (a 500) says so, `messages.tileServerFailed`, instead of blaming the connection, and every failed tile offers Try again.

`derive-dashboards add filter-bar` and `doctor` read the shadcn styles `default`, `new-york` and `new-york-v4` as Radix, as they are; they were refused.
