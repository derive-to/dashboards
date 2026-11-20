---
"derive-dashboards": minor
---

`deriveDashboards` refuses what it would otherwise read as absent.

- An option it does not have is refused when the server starts, naming the one most likely meant: `"secrt" is not a field of deriveDashboards' options. Did you mean "secret"?`. Nested options (`access`, `query`, `cache`, `time`, `advanced`, `compose`) are checked the same way. It is a type error too. The check reads one table that the type checker holds to `DashOptions`, so the two cannot drift.
- A `secret` shorter than 32 bytes (`MIN_SECRET_BYTES`) is refused: it is hashed into 256-bit keys, so a shorter one is a weaker key. Use `openssl rand -base64 32`.
- Code dashboards are typed by the model. `defineDashboard(model, document)`, or `CodeDashboard<typeof model>["document"]`, refuses a misspelt source, measure, dimension, time dimension, filter member or widget kind at compile time; a document written in place in `dashboards` is typed the same way. A document typed as the wide `Doc` is still taken, and checked at start.
- A code dashboard's widget of a kind no renderer draws is refused at start (it used to be drawn as a table), naming the kinds there are. The library's are `LIBRARY_WIDGET_KINDS`; name your own renderers' kinds in the new `widgetKinds` option.
