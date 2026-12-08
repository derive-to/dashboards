---
"derive-dashboards": minor
---

Data pages: live pages, and reports kept in your own admin with open-artifact.

A live page holds no answers and asks for them as it opens, so each reader sees what they may read, read at that moment. `defineDataPage({ live })` (or `globalThis.deriveDataPage = { live }` before `page.global.js`) says how the page asks; every element that holds a widget and no answer as the page opens is in one call, and draws a tile loading until its answer comes. `answerPage(questions, ask)` from `derive-dashboards/page/fill` answers on the server with the reader's own `ask`: each widget gets the check a page's widgets get, and a widget that fails or a query that is refused comes back as that one element's error. One call answers at most 200 elements and 400 queries. An element that holds its answer never asks, and a page with no `live` behaves as before: it makes no request.

`dataPages(kit, { ask, live, endpoint })` from the new `derive-dashboards/page/open-artifact` is a plugin for an [open-artifact](https://www.npmjs.com/package/@aniraga/open-artifact-server) server. It writes the page script into each page that holds a data element as the page is served, checks a version's data elements against your endpoint as its publisher and refuses one that does not pass with each problem named, serves each chart so a reader can comment on it and the comment is named by the chart's title, and, with `live`, answers a live page as whoever is reading it. You pass the kit's module in, so the library gains no dependency. `hostLook(theme)` from `derive-dashboards/page` reads the look your app wears for the frame, which shares no stylesheet with it.

`page fill --runtime none` (and `fillPage`'s `runtime: "none"`) writes no script tag, for a page whose host loads the script.
