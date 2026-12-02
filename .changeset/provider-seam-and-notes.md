---
"derive-dashboards": minor
---

Host engines can answer a dashboard. `queryProvider({ answer, records })` is a third kind of connection: the host's engine answers each whole query, applies per-dimension limits and whole-range totals, and serves the rows behind a tile. Queries can carry `params` on measures, dimensions and the source, declared in the model; the built-in engine refuses them with `PARAMS_UNSUPPORTED`. The `hosted` option serves read-only dashboards that the host stores. Notes are an opt-in `notes()` plugin: point, range and tile notes, an editor in the drill and under each tile, and marks on line, area and bar charts. In React, `drawsItself()` marks a renderer that draws its tile without a read, and `<Dashboard header={false}>` hides the kit's header.
