---
"derive-dashboards": minor
---

Group and filter by an id, shown by its name. A string dimension may name another it is `shownAs`: rows group and filter by the id, so two rows that share a name never merge, and the name is shown wherever the value is.

- An answer's dimension column carries `labels`, each id's name, read in one query under the same viewer, policy and lock as the answer. `formatCell` and the built-in renderers show them.
- A filter control on a labelled field lists ids with their names, searches by name, and shows names in its chips; the picks stay ids. `/dashboards/control-values` takes `keys` (read these values back, with their labels) and answers `labels`; `/meta` marks the field `labelled`.
- A `shownAs` that names no plain string dimension of the source is refused (`SHOWN_AS_UNKNOWN`).
- `/query/records` takes `order`: page a source's rows by any of its dimensions (the key breaks ties), so a host lists a long page of rows by name or date with a cursor, never an offset.
