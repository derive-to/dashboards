---
"derive-dashboards": minor
---

**The look.** More of it is a variable, so a skin needs no rule of its own: `--dd-tile-pad-x`, `--dd-number-ink`, `--dd-number-size`, `--dd-number-least`, `--dd-number-body`, `--dd-number-alone`, `--dd-table-head`, `--dd-table-head-ink` and `--dd-empty-ink`. The body of a number tile keeps one height while it waits, when it answers and when its change is drawn. (A line of its own dates, or a note that it failed, still adds to the tile.) The legend of a chart with more series than colours marks a repeated colour on the series that wears it, also where the legend reads a stack from the top or names the largest first.

**Colours.** A density chart's groups and the builder's preview take each value's colour from the dashboard, as the other tiles do. A parts chart takes `display.colors`. In the builder, a group that splits a chart, picked before or after its grain, starts at its top 6 values with the rest as Other, as many as there are series colours; one that does not split starts at 10 as before.

**Coming back.** A dashboard opened again under the same provider shows its last answers at once while its tiles ask again. The dates it says are theirs until the new ones are in. They are kept only where the provider is given a `viewerKey`, for that viewer and client; a tile that is refused forgets all of its own, and a request or a dashboard that is refused forgets everything.

**A refresh that fails.** The dates a dashboard says are only those of tiles that are up to date. One notice says how many tiles still show an earlier answer, with "Try again"; where all of them do, it is the only one seen. A tile that shows an earlier answer does not save it as a file. The notice (`.dd-unreachable`) is now a `div` whose `span` has the `status` role, not a paragraph with it.

**Tile actions.** On a tile too narrow for them, Rows, CSV and Explore fold into one menu (`messages.tileOptions`), beside a host's `TileMenu`, or into a host's new `TileActionsMenu`, which is given the tile's `actions` to list; one action alone stays a button. A button that is not shown never holds the keyboard's tab stop.

**For hosts.** `TileMenu` is given the tile's `exportRows`. `RecordTools` draws a host's search, sort or export wherever records are listed, in a drill or a tile, `RecordValue` draws one of their fields, and `ValueIcon` is drawn there too.
