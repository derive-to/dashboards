---
"derive-dashboards": minor
---

A dashboard's first load is no longer blank. Until its document arrives it says "Loading" (`role="status"`, seen and announced) over three tile shapes, on the server too. `DashboardsProvider` takes `dashboards`, dashboards already read by id (`dashboards.api.getDashboard` on the server): each is drawn as its layout at once, every tile saying "Loading" until its answer comes, in React 18 and 19 server rendering alike, and is read again in the browser. `DashboardRead` is its type.

A widget whose kind no renderer draws is no longer drawn as a table. Its tile says `No renderer draws "area". This dashboard draws: number, table, list, …` (`messages.noRenderer(kind, kinds)`), and a development build warns of it once in the console; the widget builder's preview says the same. Every state a tile or the preview shows before or instead of its answer is drawn by one component.
