---
"derive-dashboards": minor
---

Search, sort and export a drill's whole record list. A drill's Items take a `search` and an `order`,
read over every row by whoever serves them. A query provider gets `search` and the clicked line's
`measure` in its records request, says what the list can be asked with `can` (a search or an order
it does not name is refused), and `truncated` when more rows match than it pages through.
`RecordTools` gets `find` and `readAll`, and stays when a search finds nothing. A page of a drill
holds up to 500 rows.
