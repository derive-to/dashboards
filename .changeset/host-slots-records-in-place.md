---
"derive-dashboards": minor
---

**A list can show its records in place.** A `list` widget with `display.records: true` lists the rows behind its answer instead of its groups, as its drill's Items do: more on request, each opening as the host opens it (`onItem`). The drill's code loads only when a tile lists records.

**A widget can carry a line under its title.** `description` on a widget is drawn under the title, muted, at most two lines.

**A host can add its own tile menu and value icons.** `components.TileMenu` is drawn after a framed tile's own actions (Rows, CSV), with the tile's widget and id. `components.ValueIcon` is drawn before a dimension's value in a table's rows, with the dimension's model member and the value, for a platform's logo or a person's avatar. Either draws nothing where it returns null.

**A dashboard can keep its saved tile heights.** `<Dashboard tileHeight="saved">` draws each tile as tall as it was saved, filling its rows and scrolling inside, for a host whose people arranged the page to a height. The default, `"content"`, is as before: a tile as tall as what it holds.

**Small multiples shade marked spans.** A span (`events` with a `to`) is shaded in every panel, unnamed: a panel has no room for its name. A list of records has no Rows or CSV of the count it reads them through.

**A measure can turn its drill off.** `drill: false` on a measure keeps its values from opening a drill, as it already does on a dimension.

**Smaller fixes.** A tile with no chart is exactly as tall as its rows. A note on a span of time covers whole buckets, and runs of unusual points read as one. End labels draw a dotted leader to their line. A tile's actions show a focus ring from the keyboard. A phone reads tiles in the order they are drawn. A ring needs at least three columns. The number title's ink is a token, `--dd-number-title-ink`.
