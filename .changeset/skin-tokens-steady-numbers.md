---
"derive-dashboards": minor
---

**The look.** More of it is a variable, so a skin needs no rule of its own: `--dd-tile-pad-x`, `--dd-number-ink`, `--dd-number-size`, `--dd-number-body`, `--dd-table-head`, `--dd-table-head-ink` and `--dd-empty-ink`. A number tile keeps one height while it waits, when it answers and when its change is drawn, so the rows under it do not move as answers arrive. The legend of a chart with more series than colours marks a repeated colour on the series that wears it, also where the legend reads a stack from the top or names the largest first.

**Colours.** A density chart's groups and the builder's preview take each value's colour from the dashboard, as the other tiles do. A parts chart takes `display.colors`. In the builder, a group that splits a chart starts at its top 6 values with the rest as Other, as many as there are series colours; one that does not split starts at 10 as before.

**Coming back.** A dashboard opened again under the same provider shows its last answers at once while its tiles ask again. They are kept for one viewer and one client, never a refusal, and are forgotten when a request is turned away.

**A refresh that fails.** The dates a dashboard says are only those of tiles that are up to date. One notice says how many tiles still show an earlier answer, with "Try again"; where all of them do, it is the only one seen.

**Tile actions.** On a tile too narrow for them, Rows, CSV and Explore fold into one menu (`messages.tileOptions`). A button that is not shown never holds the keyboard's tab stop.

**For hosts.** `TileMenu` is given the tile's `actions` and `exportRows`. `RecordTools` draws a host's search, sort or export over a drill's records, `RecordValue` draws one of their fields, and `ValueIcon` is drawn there too.
