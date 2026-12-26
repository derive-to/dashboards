---
"derive-dashboards": minor
---

A dashboard opens in one request, and asks each question once however many tiles it has.

- **One request.** The React and Vue dashboards read the document, the tiles, the filter bar's fields and the notes from the new `/dashboards/open`. A filter or a refresh asks for all its tiles in one request, those on screen first. With an older server the client asks as before. A plugin's hooks still run for each part, with that part's path.
- **Asked once.** In a request, `viewer`, `context.resolve`, the document and each different question to `access` are asked for once. Two tiles that show the same chart read its data once. Each tile is still allowed or refused by itself, and the check before a change is saved asks again.
- **`perRequest`** loads what your own callbacks need once per request: `const grantsOf = perRequest((request, viewerId: string) => …)`.
- **`openingSuite`** and `statementLog`, from `derive-dashboards/testing`, are one test for your own server. It fails when more tiles ask more questions.
- **`<DashboardsProvider opening={response}>`** takes a `fetch` started in the page's head.
- **`postgresConnection({ run, inTransaction: true })`** reads inside a transaction your app already holds.
- `plugins: [notes(…), yours]` compiles: the notes plugin's id was typed as any string, so another plugin after it read as a second one of the same id.
- `firstVisibleTiles` is gone: ask for a tab's first tiles with `/dashboards/open` and `tab: { first }`. `deferTiles` now reads two screens ahead with the first request.
