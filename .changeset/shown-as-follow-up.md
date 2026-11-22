---
"derive-dashboards": patch
---

Names shown for an id follow the same rules as the name field itself.

- A query that reads a dimension `shownAs` another reads that one too: a viewer who may not read the names, or for whom they are sensitive, is refused, on `/query/run` and `/meta/values` alike.
- An id with two names keeps a name, and no other id loses its own.
- A filter lists a named field's values in the order of their names, each once.
- `shownAs` with its own `values` list is refused (`SHOWN_AS_VALUES`).
- The records body type takes `draft` again.
