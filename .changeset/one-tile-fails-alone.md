---
"derive-dashboards": minor
---

**One failing tile no longer ends the tile stream.** When a tile of `/dashboards/tiles` (or a query of `/query/batch`) failed for a reason the library did not expect, such as a statement the database refused, the stream stopped: the other tiles never answered and no `{ done: true }` came. That tile now has its own line, `{ ok: false, error: { code: "INTERNAL" } }`, as the single-tile endpoint answers 500 `INTERNAL`. The failure itself goes to `onError` and never into the line, every other tile answers, and the stream ends as it always does. What a refused tile keeps for the host (a database's own message) reaches `onError` from a stream too.

**A value of another period is no longer drawn as a change.** A calc that is one reference and nothing else (`{ ref: "m1", of: "previous" }`, `of: "total"`, `of: "bucket"`, or `{ ref: "m1" }`) came back marked `signed` when it read the period before, and without its measure's unit or percent format. A table wrote "+145" under "30 days before" and "+0.33" beside "33%". With no `format` of its own, such a calc now reads exactly as the entry it reads: the same unit, the same percent, the same duration, and no sign. Changes and differences stay signed. A number tile keeps its measure large beside such a calc, and shows the calc where `display.value` or `display.secondary` names it.

**A page of values carries labels for its own values only.** For a field shown by another field's name (`shownAs`), `/dashboards/control-values` and `/meta/values` also answered the label of the next value, which the page does not list.

**`drill.prefer` refuses a sensitive or hidden field (`DRILL_PREFER_SENSITIVE`).** It was accepted and then never offered, while the same field as a Records column stopped the model (`RECORD_COLUMN_SENSITIVE`). A model that names such a field by itself in `drill.prefer` no longer passes `validateModel`: take the field out. A join in `drill.prefer` still stands for the fields of it a drill may offer.
