---
"derive-dashboards": minor
---

Every check of what a host or caller hands the library goes through one mechanism, and every start-up refusal is one typed error.

- `deriveDashboards`' options are checked by one strict schema, the same `strict` every other input uses, held to the `DashOptions` type key by key. It replaces the hand-written option table. A misspelt key at any depth is refused with the one meant (`advanced.backgroundTasks.handlr` names `handler`), and a value of the wrong type at its path: a `cache.quantum` of 0, a negative, a fraction or NaN, a `weekStart` of 2, an unknown time zone, a handler that is not a function.
- Every start-up refusal is a `StartError` with a `code` from the new start-up section of the errors list (`OPTIONS_INVALID`, `ACCESS_INVALID`, `MODEL_INVALID`, `CONNECTIONS_INVALID`, `ITEM_LINK_INVALID`, `PLUGIN_ID_INVALID`, `DASHBOARD_KEY_DUPLICATE`, `WIDGET_KIND_UNKNOWN`, or `DOCUMENT_INVALID`) and each problem at its path in `issues`. `AccessOptionError` and `DashboardDocumentError` are kinds of it, so existing `instanceof` checks still hold. An invalid model now throws `StartError` (`MODEL_INVALID`) with the model's issues, not `ModelError`.
- A `"__proto__"` key in any map of input (widgets, queries, filters by source, ext, picks) is refused at its path, as `constructor` and `prototype` are. Before, a map from `JSON.parse` lost the entry without a word.
- An agent's question that gives two entries one id is refused at both, never resolved to the last; a reference to an id no entry has names the ids there are.
- An item link template with a space or a control character (`"/\t/evil.example/{id}"`, which a browser opens on evil.example) is refused.
- `defineDashboard` types a lock's members, a query's time (a time dimension only) and each layout entry (a widget of the document only), and a code dashboard written in place in `deriveDashboards` is typed the same way.
- A code dashboard whose layout names a widget it does not have, or two code dashboards with one key, stop the server at start, named.
- The oracle (`evaluate`) checks its query with the schema `/query/run` uses, and its data as rows per source: a misspelt grain is `OracleError` `QUERY_INVALID` naming the path, not a `TypeError` or an empty answer.
