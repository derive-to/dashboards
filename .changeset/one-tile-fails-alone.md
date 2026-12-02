---
"derive-dashboards": minor
---

**One failing tile no longer ends the tile stream.** When a tile of `/dashboards/tiles` (or a query of `/query/batch`) failed for a reason the library did not expect, such as a statement the database refused, the stream stopped: the other tiles never answered and no `{ done: true }` came. That tile now has its own line, `{ ok: false, error: { code: "INTERNAL" } }`, as the single-tile endpoint answers 500 `INTERNAL`. The failure itself goes to `onError` and never into the line, every other tile answers, and the stream ends as it always does. What a refused tile keeps for the host (a database's own message) reaches `onError` from a stream too.
