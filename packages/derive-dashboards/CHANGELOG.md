# derive-dashboards

## 0.56.1

### Patch Changes

- ab3408d: Widening a tile by the edge it shares no longer draws it over a tile just past that edge while you drag.

## 0.56.0

### Minor Changes

- f392fd4: Small charts are headed by their value over the whole range, when the query asks for it
  (`time.whole`). A panel used to say its last period alone, so a count with nothing yet today read
  "0 so far" over a chart full of values. The whole is read, never added up from the buckets, so a
  median and a count of distinct people are right too. The builder now asks for it.
  
  A `line` tile takes two new display options: `fromZero` starts its axis at zero, and `joinGaps`
  draws its lines on over periods with no value in place of a break.
  
  `derive-dashboards/react` exports `valueChange`, the change a number tile says, and `wholeValues`,
  each drawn series over the whole range, so a host's own headline over a chart says what a number
  tile of the same measure says.

## 0.55.0

### Minor Changes

- 1254eba: A Breakdown lists more than its first 10 groups. It reads 50 in the same one query, draws 10, and
  a button under them draws the rest, as a long table does. A provider that has no Other row used to
  leave the groups past the tenth out with nothing to say so. Past 50 a note says the list is cut.

## 0.54.1

### Patch Changes

- f99f76d: A streamed answer (`/dashboards/open`, `/dashboards/tiles`) is read in the context of its own request. A host that keeps who is signed in, or a database session, in Node's `AsyncLocalStorage` has it for every tile, where tiles that started after the answer did were refused or failed.
  
  `useDashboard(id, events, editable, onClosed)` takes what it took before 0.54.0 again, which asked for an object in place of the last two.

## 0.54.0

### Minor Changes

- 695499a: A dashboard opens in one request, and asks each question once however many tiles it has.
  
  - **One request.** The React and Vue dashboards read the document, the tiles, the filter bar's fields and the notes from the new `/dashboards/open`. A filter or a refresh asks for all its tiles in one request, those on screen first. With an older server the client asks as before. A plugin's hooks still run for each part, with that part's path.
  - **Asked once.** In a request, `viewer`, `context.resolve`, the document and each different question to `access` are asked for once. Two tiles that show the same chart read its data once. Each tile is still allowed or refused by itself, and the check before a change is saved asks again.
  - **`perRequest`** loads what your own callbacks need once per request: `const grantsOf = perRequest((request, viewerId: string) => …)`.
  - **`openingSuite`** and `statementLog`, from `derive-dashboards/testing`, are one test for your own server. It fails when more tiles ask more questions.
  - **`<DashboardsProvider opening={response}>`** takes a `fetch` started in the page's head.
  - **`postgresConnection({ run, inTransaction: true })`** reads inside a transaction your app already holds.
  - `plugins: [notes(…), yours]` compiles: the notes plugin's id was typed as any string, so another plugin after it read as a second one of the same id.
  - `firstVisibleTiles` is gone: ask for a tab's first tiles with `/dashboards/open` and `tab: { first }`. `deferTiles` now reads two screens ahead with the first request.

### Patch Changes

- 117a00b: A drill opened in a page's own panel (`panelIn`) keeps its header above its first line. The header slid over it and lost its side padding.

## 0.53.0

### Minor Changes

- c3f6f41: Case-insensitive members read much faster on plain ASCII text: the fold function lowercases it instead of looking up every character. Answers are the same.
  
  To get it, run `foldFunctionSql()` again: it replaces the function in place, and indexes on `derive_dashboards_fold(...)` stay valid. A database connection that was already open may plan without such an index until it reconnects, so recycle long-lived pools after running it. `tableOnlyFoldFunctionSql()` returns the earlier function, to go back.

### Patch Changes

- aa0025e: A drill link opens when only the names of a tile's columns differ: for a reader in another language, or after a column is renamed. It was refused as out of date. Links made before still open.

## 0.52.0

### Minor Changes

- 65991c9: Every percent is written by one rule, two decimals at most, as any other number: "67%", "4.5%", "14.49%". Before, a cell read "25%" where a tile read "25.2%", and a change read "0.5 pts" of a rate that moved by 0.48.
  
  The decimals are yours to set. `percentPlaces` on the provider fixes those of every percent and change that asks for none of its own (`percentPlaces={1}`: "67.0%" beside "4.5%", `{0}` for whole percents). `display.changePlaces` on a number tile, "Change decimals" in the builder, sets its change alone. A measure's, calc's or column's `places` still has the last word. A chart's `measure` takes `places`, and `Env` takes `percentPlaces`.

### Patch Changes

- 938c320: A dashboard drawn from its host's `shell` shows its tiles as loading until the document is read, not "Missing query". An edit the editor was asked about ("Keep this one") is asked about again after a reload, not sent over the other. Trying a chart type and going back keeps the dates and options. A save that changes nothing closes the page at once. An earlier version marks only the tiles that differ, also where the host fills in the document for each viewer. Also: the review names a changed description beside a new name, Shift and a press selects no text, and a chart keeps its plot on a phone where saved heights are kept. A table of time buckets alone shows its total. After a publish the draft stays on screen until the new version is read, and the notice counts the changes the review showed. A table of several groups takes its total from the row that folds them all. Edit and Discard on a dashboard someone deleted say it is gone. Removing a tab that someone put a widget on since names that widget in the review, to keep or remove. A reader no longer sees a tab with nothing on it; an editor still does. Undo that fails or gets no answer keeps its "Retry save", and is never taken twice. A write that gets no answer in the time the host allows says so. The bar no longer says "No changes yet" beside a first edit that did not save. A note written from the panel of a day or longer sits on that day in the chart's time zone.

## 0.51.2

### Patch Changes

- bd9bf63: On a narrow page, a chart in a tile with a saved height fits the tile and names the rows it leaves out. It grew past the tile, which cut its last rows without a word.

## 0.51.1

### Patch Changes

- 4190c2e: A period that is still running is marked so when the range ends after today, or the query has none. Its bar is striped or faint, as it already was for a range that ends today. A range that includes the current unit now ends with the minute being read, so records in that minute count, and a drill on its bar finds them.
  
  A `resolveDocument` may draw a widget as another kind for one viewer, such as one that says it is not for them. A save taken in from a host's copy (`mirror`) can say when it was made, so its history keeps its dates, and `earlier` gives the saves from before the library had the dashboard, read with nothing locked. A page of the history reads no documents. It is told which widgets a read runs (`widgets`), so it need not fill in the rest.
  
  A tile of a host's own kind that is edited where it stands has its title typed in its own heading. A host's own library can add a widget it made whole (`onPlace`), and a host may bring the page a widget is built on (`builder={{ page }}`). `<DashboardEditors>` lets a page drive the editing of a dashboard from above its provider, `apply` takes a function that makes its commands of the document as it is by then, `publish()` publishes a draft that leaves nothing to decide, and `refresh()` reads it again.
  
  `deferTiles` on the provider reads a long dashboard from the top, and `memory` keeps its answers when the host leaves the page. A widget can count its days in a zone of its own (`calendarTimezone`) and draw other queries beside its main one (`compareQueries`). A measure can say its decimals (`places`), and `<AreaTile everySeries>` draws more series than there are colors. A field that keeps a place for every value (`everyValue`) shows each on a heatmap, such as every hour of a day. Where a heatmap's rows do not all fit, those with no value are left out first. Queries drawn together keep every date that any of them has. Tiles with saved heights keep their places too, and the builder's preview shows only the answer to the query on screen, with all its rows.
  
  A tile that reads the last hours or minutes names its times ("Dec 23, 10:20 AM to 11:20 AM"). "Add note" waits in a tile's bottom margin, so a chart has that room. A tile being edited shows Edit and its menu, which has Remove, and leaves CSV to readers.
  
  Every edit counts, however fast: a step taken from a tile, column, row, tab or dashboard menu while an earlier one is still being saved waits its turn, where it was dropped before. Moves and new arrangements are drawn at once. An edit the server refuses says why, where the message was lost when a new widget was the edit. An edit made while a publish is on its way goes to the next draft, a review reads the draft again when it changed since, and a draft with no edit in it opens on the newest version. What Undo takes back of a publish can be redone.
  
  A page with a side panel of its own lends it to the drill, the review, the history and the other panels with one prop, `panelIn`. It replaces `drillIn`. What Undo took back can be redone after a reload, with a `viewerKey`. `onRestore` tells the page that an earlier version is the newest again.

## 0.51.0

### Minor Changes

- 210ee71: Widgets of your own, and editing that keeps every change.
  
  - `defineKind` (new entry `derive-dashboards/kinds`) says what a widget of yours is: its options as any Standard Schema, the queries it asks and what a new one starts as. The server checks it (`deriveDashboards({ kinds })`), and `kindView` draws it (`<DashboardsProvider kinds>`), edited in its tile, on a page of its own, or in the builder. It may read its own rows (`useData`). `useTable` and `ColumnMenu` edit a table's columns, the library's and yours alike.
  - The editor: rows, width presets, stacking, arranging a whole tab, selecting several widgets, moving to a tab, a description, filters edited in a panel, a list of steps, Undo after a publish, and a preview. An edit waits through a lost connection or a reload, and two people who change different things both keep them. `useDashboardEditor` edits from anywhere under the provider.
  - `mirror` keeps a table of your own in step with the library's in one transaction, and `dashboards.store().saveDocument` saves a whole document as a version.
  - An agent may work on its person's open draft (`forPerson: true`).
  - `createTables` adds a table, `dd_dashboard_unchanged`, and two nullable columns: `dd_dashboard_version.edits` and `dd_dashboard_draft_command.by_id`.
  - Deprecated, and still working: `renderers` for a kind of your own, `drawsItself` and `withQueries`. Use `defineKind`.
  - The builder offers only the grains a range can be drawn by, takes up to a day of minutes, and a CSV writes minutes and hours in the dashboard's time zone.
  - A relative range may be `rolling: true`: counted back from now, not from where a unit starts. A range of minutes or hours counts up to 10,080.
  - Fixed: `charts-react/chart-unlayered.css` closed one brace too many, so a strict CSS build refused it.

## 0.50.0

### Minor Changes

- 09eee69: Group timestamped data by minute. Add optional stripes for incomplete periods and automatic value labels to time columns, including saved bar widgets. Add a selectable MetricCard with supporting text to charts-react. Custom maps keyed by every time grain now need a minute entry.
  
  The minute grain changes the answer contract. Upgrade dashboard clients and servers together.

## 0.49.0

### Minor Changes

- a05ca25: React widgets can use `withQueries` to read additional saved queries alongside the main answer. Each group uses the same dashboard filters and version and renders only when its required answers are available.

## 0.48.0

### Minor Changes

- a80855b: Search, sort and export a drill's whole record list. A drill's Items take a `search` and an `order`,
  read over every row by whoever serves them. A query provider gets `search` and the clicked line's
  `measure` in its records request, says what the list can be asked with `can` (a search or an order
  it does not name is refused), and `truncated` when more rows match than it pages through.
  `RecordTools` gets `find` and `readAll`, and stays when a search finds nothing. A page of a drill
  holds up to 500 rows.

## 0.47.0

### Minor Changes

- b4a1eb4: **The look.** More of it is a variable, so a skin needs no rule of its own: `--dd-tile-pad-x`, `--dd-number-ink`, `--dd-number-size`, `--dd-number-least`, `--dd-number-body`, `--dd-number-alone`, `--dd-table-head`, `--dd-table-head-ink` and `--dd-empty-ink`. The body of a number tile keeps one height while it waits, when it answers and when its change is drawn. (A line of its own dates, or a note that it failed, still adds to the tile.) The legend of a chart with more series than colours marks a repeated colour on the series that wears it, also where the legend reads a stack from the top or names the largest first.
  
  **Colours.** A density chart's groups and the builder's preview take each value's colour from the dashboard, as the other tiles do. A parts chart takes `display.colors`. In the builder, a group that splits a chart, picked before or after its grain, starts at its top 6 values with the rest as Other, as many as there are series colours; one that does not split starts at 10 as before.
  
  **Coming back.** A dashboard opened again under the same provider shows its last answers at once while its tiles ask again. The dates it says are theirs until the new ones are in. They are kept only where the provider is given a `viewerKey`, for that viewer and client; a tile that is refused forgets all of its own, and a request or a dashboard that is refused forgets everything.
  
  **A refresh that fails.** The dates a dashboard says are only those of tiles that are up to date. One notice says how many tiles still show an earlier answer, with "Try again"; where all of them do, it is the only one seen. A tile that shows an earlier answer does not save it as a file. The notice (`.dd-unreachable`) is now a `div` whose `span` has the `status` role, not a paragraph with it.
  
  **Tile actions.** On a tile too narrow for them, Rows, CSV and Explore fold into one menu (`messages.tileOptions`), beside a host's `TileMenu`, or into a host's new `TileActionsMenu`, which is given the tile's `actions` to list; one action alone stays a button. A button that is not shown never holds the keyboard's tab stop.
  
  **For hosts.** `TileMenu` is given the tile's `exportRows`. `RecordTools` draws a host's search, sort or export wherever records are listed, in a drill or a tile, `RecordValue` draws one of their fields, and `ValueIcon` is drawn there too.

## 0.46.0

### Minor Changes

- 0ed9d2f: A connection reads the tables it is asked for. `connection.introspectTables([{ schema, name }])` answers for those tables and no others, each exactly as `introspect()` gives it, and both built-in connections read only those tables' rows of the catalog, so a host with a very large database can read the few tables it wants. It is an optional method of `IntrospectingConnection`, so a connection written without it does not claim it, and `postgresConnection`, `nodePostgres` and `duckdbConnection` now return a `TableIntrospectingConnection`, which has it. On Postgres a foreign key now names the schema it points into (`references.schema`), a table's keys, foreign keys and checks come in one fixed order, and two tables whose schema and name join to the same dotted text (`ops."eu.runs"` and `"ops.eu".runs`) no longer get each other's columns, keys and checks. `init` no longer proposes a join for a foreign key that points into another schema's table of the same name, and where schemas share a table name the source it proposes says the schema it reads, with a note that names the choice.

## 0.45.0

### Minor Changes

- 844bbe9: Give empty tabs a measure picker and a preview of the proposed tile arrangement. Authors can add a headline, a dated trend and a small categorical breakdown together using fields available to them. The default theme also gains a stronger title hierarchy, rounded surfaces and a violet interaction accent.

## 0.44.0

### Minor Changes

- 8d9d28a: A widget's query may be written as the question it asks. In `widget.add`, `widget.setQuery`, a document and a data page's widget, a query may leave out its `kind`, any entry's `id` (it is then its position's: `m1`, `d2`, `c1`), an order entry's `id` and a filter node's (each the first free one of its own: `o1`, `f1`), and may give `filters`, or a measure's `filter`, as a list of conditions. Each is filled in as the query is read, so what is stored has them all, and a query written in full is stored exactly as before. An agent can save the question `dashboards_query` answered as it asked it. `writtenQuery` in `derive-dashboards/core` is that reading, and the page script reads a page's widget with it.

### Patch Changes

- 8d9d28a: `dashboards_query`: a question's `filters`, or a measure's `filter`, may be a list of conditions, which is read as all of them, and a condition whose `op` is `set` or `notSet` may leave out `values`, as it already may in a query, a command and a document. Both were refused before, with the shape to write instead.

## 0.43.1

### Patch Changes

- 09a825b: Local answer checks compare rows as a set. A host orders groups and their ties its own way, so two right answers in two orders are now `same`, not `answer`.

## 0.43.0

### Minor Changes

- 53e318b: Local answers: a float sum, and a sum whose day passes the exact operand bound, are answered by the server. A local pass no longer answers a tile a kept stream is still asking for, nor draws over (or holds to check) a tile the server answered while it ran. A version conflict on a line tells each held check it was refused. A stream ended by a new pick no longer tells a later click on the same tile that it was not answered. Check mode: `local={{ onCheck }}` is told every comparison ("same" included), and slices that arrive after the server drew a tile compare it then. A pass that started checking never draws, though the host stops checking meanwhile.

## 0.42.0

### Minor Changes

- 4e53528: A board can draw its host's shell while it reads the dashboard: `<Dashboard shell={…}>` draws the tabs, titles and tile frames at once, asks for no tile until the real document arrives, and keeps the link's filters. `useBoardShell()` tells a tile renderer it is drawn in the shell. Waiting tiles show their chart's neutral shape; only tiles a request asks for show they are at work. Notes are read once the board has its document, per dashboard, and again on `refreshKey`.

## 0.41.0

### Minor Changes

- 66f62c9: Tiles can answer in the browser, off unless a host turns it on (`query.slices: true` on the server, `local` on the provider). With `DashboardsProvider`'s `local`, a tab's slices (grouped rows read once under the viewer's access, `POST /dashboards/slices`) load in the background, and a pick then draws every tile they hold at once; the server answers only the rest. A local answer is the server's: the same rows, columns, buckets, comparison and whole, composed by the same rules and shaped by the same code (`shapeAnswer`). Which tiles are local is read from the model alone: measures whose groups combine (`merge`), ratios of them, and fields whose groups add up (`total`); a tile grouped by a field compared without case stays the server's, as its label is the least spelling of the rows read. A click on a local tile asks the server for it and opens the drill from the mark clicked. `local: { onMismatch }` checks local answers against the server's before any is drawn, and says which it could not compare (`kind: "range"`). A filter control on a field the viewer may not read, or one through a join, stays the server's. A host's own filter bar can send its filter as a pick of a `filters` control (a filter for each source, as `scope.bySource`), and a widget with `keepFilters` takes no filter pick. A query provider may say the most groups one read takes (`groups`).

## 0.40.0

### Minor Changes

- fabfdbc: Read dashboards from DuckDB with `duckdbConnection(instance)`, including schema checks, exact decimal aggregates, tenant policies and paged records.

## 0.39.0

### Minor Changes

- 8390cc2: A query provider can answer a page's reads together. `combines: true` lets the library ask reads that differ only in their measures as one read and cut each read's answer back out; `answerMany(reads, context)` takes several reads in one call, in DataLoader's batch contract. A merged read that fails is followed by each of its reads asked once alone, so one read never fails for another's measure. Reads wait `query.batchWaitMs` (default 10 ms) before they are sent. `checkProvider` (`derive-dashboards/core/conformance`) checks a provider against the contract on the host's own data. A cancelled tile stream now stops the host's reads at once and starts no more, and a provider read past its deadline is told as `QUERY_TIMEOUT`, not `PROVIDER_FAILED`. A read with no deadline no longer times out a millisecond after it starts, and a deadline further away than a timer can wait (about 24.8 days) is kept by waiting in steps; and a measure's cell that is an object or a list (or a typed cell whose `v` is not text) is refused as `ANSWER_INVALID` instead of read as no value. A request aborted with a reason that is not an Error now stops its reads with an Error whose `cause` is that reason. A batched read stops on the batch's signal, whatever signal its caller gave, and a host that aborts the signal while it starts a read stops that read at once.
- 0140e7e: Tiles a person looks at load first. The focused, linked and lead tiles and the tiles on screen are asked for alone, in their own stream, so they no longer share the server's connections with the tiles below the fold. Once a stream answers a tile, the next one may start beside it, at most two at once: one slow tile on screen holds back no tile off it, and a tile that comes on screen never waits for a stream off it. A failure that settles the whole board or every missing tile stops both streams. A host dashboard read (`HostedDashboards.get`) now names the widgets a tile, tile stream or records read runs (`at.widgets`); a host may serve a document holding just those, each as the whole document holds it. Absent, it serves the whole document as before.

## 0.38.0

### Minor Changes

- a9eb0b4: Data pages: live pages, and reports kept in your own admin with open-artifact.
  
  A live page holds no answers and asks for them as it opens, so each reader sees what they may read, read at that moment. `defineDataPage({ live })` (or `globalThis.deriveDataPage = { live }` before `page.global.js`) says how the page asks; every element that holds a widget and no answer as the page opens is in one call, and draws a tile loading until its answer comes. `answerPage(questions, ask)` from `derive-dashboards/page/fill` answers on the server with the reader's own `ask`: each widget gets the check a page's widgets get, and a widget that fails or a query that is refused comes back as that one element's error. One call answers at most 200 elements and 400 queries. An element that holds its answer never asks, and a page with no `live` behaves as before: it makes no request.
  
  `dataPages(kit, { ask, live, endpoint })` from the new `derive-dashboards/page/open-artifact` is a plugin for an [open-artifact](https://www.npmjs.com/package/@aniraga/open-artifact-server) server. It writes the page script into each page that holds a data element as the page is served, checks a version's data elements against your endpoint as its publisher and refuses one that does not pass with each problem named, serves each chart so a reader can comment on it and the comment is named by the chart's title, and, with `live`, answers a live page as whoever is reading it. You pass the kit's module in, so the library gains no dependency. `hostLook(theme)` from `derive-dashboards/page` reads the look your app wears for the frame, which shares no stylesheet with it.
  
  `page fill --runtime none` (and `fillPage`'s `runtime: "none"`) writes no script tag, for a page whose host loads the script.

## 0.37.0

### Minor Changes

- dea7ffe: Data pages: a plain HTML report whose charts and numbers are real answers, stored in the page. `<dd-chart>` holds a widget and `<dd-value>` a number widget in a sentence, each with a stable id. `derive-dashboards page check` checks a page against your endpoint and names each problem by its element and path, with the endpoint's own suggestion; `page fill` runs every query as the viewer its headers name and writes the answers, a fallback table per chart and each value's text into `<name>.filled.html`, or writes nothing when anything is refused. The headers go to the endpoint named and to no other address (a redirect is refused), and `--timeout` ends a call that never answers. `checkPage` and `fillPage(html, ask)` from `derive-dashboards/page/fill` do the same from a host's own job with `dashboards.call`, with no HTTP hop. Neither command needs React installed. A filled page draws with `derive-dashboards/page` (`dist/page/page.global.js`, one file, 286 kB gzipped) through the dashboards' own tiles, makes no request, works in a sandboxed frame, prints with each chart's working shown, and reads with scripts off. The `data-page` skill teaches an agent to write one. `headlineText` from `derive-dashboards/react` gives a number tile's headline as text.
- dea7ffe: Explore: a page to ask a new question on and keep the chart.
  
  - `<Explore>` (React and Vue) asks the question as one sentence over its answer: "Show [Tasks] [by week] over the [last 90 days] split by [status]", then "Only [Status is Done] [+ Filter]". Each part in brackets is a button that opens a menu: the number (another, or none; each statistic of a quantity is a number of its own), in total or by a grain, the dates (quick ranges or Custom), what to split by (and a second field), each condition of the filter, and + Filter. A condition on a field the viewer's listing does not hold reads "Built in". One unit of time reads with no word before it ("by day this month"). A number with a filter of its own says so ("Tasks (filtered)") and keeps it when another number of its source is picked in its place; a split picked in place of another keeps its top N, ranking and Other. The title follows the question until the person types one. The order of the sentence's parts is fixed; `messages` translates its words.
  - Under the sentence, the answer is drawn by the renderers a tile uses, with only the kinds that fit the question, Chart or Table, CSV, Options (the time field and a comparison, sort, calculations, how it looks, a description, one section open at a time) and steps to break it down ("By week", "By status"). One number is drawn large, with no kinds, Table or CSV. Several numbers in total are a table, each under its name. A kind that stops fitting gives way to the first that fits. Where fewer than two kinds fit (a host with no chart kit), no chooser is drawn.
  - Before a question the page lists every number the viewer may ask about, a column per source, with a search; `starts` adds charts to start from. A source may say what it holds in a sentence (`description` in the model, listed by `/meta`), shown under its name.
  - **Add to dashboard** lists the viewer's dashboards, with a search and New dashboard; the chart goes into their draft and `onOpenDashboard(id, { widgetId })` opens it. **Copy link** and **Start over** sit beside it. Each refusal is said beside the dashboard picked. `<Explore>` takes the builder's `state`, or only a `chart`; `onStateChange` gives the chart each change makes as its second argument. `builder` passes the builder's own options through (`filters`, `startRange` and the rest); of `extras` it takes `options` alone, drawn at the foot of Options with Copy JSON after it, never folded.
  - `useBuilder()` says where the viewer's listing stands (`listing.state`: loading, read or failed) and asks for it again (`listing.again`).
  - `encodeExplore` and `decodeExplore` keep a chart in the address. The text is versioned by its first character and read back through the same schema as a draft's `widget.add`.
  - `<Dashboard onExplore>` (`@explore` in Vue) gives each tile an Explore after Rows and CSV, where every source the tile reads is in the viewer's `/meta`. It opens the tile as a free query on the same numbers: the dashboard's filter, locks, picks and dates become the chart's own (`exploreFrom` in core). Every query of the tile is carried so. What cannot come along is named: a pick or a lock on another source, and a time zone of the dashboard's own. `ExploredFrom` names the dashboard and the tile (`dashboardTitle`, `widgetTitle`) for the page's "From Sales · the Revenue tile". **Save to tile** writes the chart back to the viewer's draft, leaving out what came from the dashboard.
  - `<Dashboard startEditing inView>` opens a dashboard in edit mode with a tile in view, on the tab the tile is on.
  - Saving a widget whose last display option was cleared now takes the old options off the tile, in edit mode and from Explore.
  - The engine version changes (tile composition moved into shared helpers), so cached answers from the earlier version are not reused.

## 0.36.1

### Patch Changes

- 769fdff: A drill's "load more" now sends one request per cursor, and a request that a refresh or a newer page canceled can no longer add rows, report a page error or clear the loading state of a newer one.
- 769fdff: A query provider's whole now compares over the query's own comparison period, as the engine does. Before, the whole of a grained query against the previous period read another period (the same length right before) where the range starts inside a bucket or the clocks change in that period, such as day buckets in New York over November 1.

## 0.36.0

### Minor Changes

- 0cc8367: A query provider now answers a group's own Other, so a builder's top ten keeps the rest as Other on every source. The library asks the provider plain queries:
  
  1. the field's values, ranked;
  2. the query, kept to the top values;
  3. the rest, as one more query that filters the top values out.
  
  So Other is exact for medians, rates and overlapping groups. The totals and the whole, now and in the comparison period, read every value in a request of their own, asked once. A provider that cannot read those filters (it refuses or fails on them) gets that group's every value instead. The meta no longer says `other: false`, so every source offers Other on a group. A provider's `other: false` now speaks only of the query's own Other.

## 0.35.4

### Patch Changes

- 5b02f81: In the builder, a field grouped on a source that answers no Other reads every value, not the top ten: the rest was dropped unseen, so a parts bar's total fell short of the whole, a heatmap lost hours and a density had ten records. An interval chart asks for its three values (an estimate, a low and a high) before it points to the options that pick them.

## 0.35.3

### Patch Changes

- f8c5b47: A dashboard lays its tiles out by its own width, not the screen's. A board that a host squeezes on a wide screen (a chat rail and a side panel beside it) now puts its tiles one to a row, as a phone does, instead of cutting a row of four numbers to slivers. Pinned bars and sheets still follow the screen.
  
  New theme variables: `--dd-table-font` (14px), a table's text size, and `--dd-table-compact-pad-x` and `--dd-table-compact-pad-y` (8px, 4px), a compact table's cell padding, which was fixed before. A host whose own tables are denser or looser sets them.
- a8c1c43: A drill's Breakdown answers with its search in its state. Clearing a search reads the Breakdown again: before, the searched rows were kept under the plain view and stayed on screen, and no request was made.
- b779f68: An Escape that a control inside a drill, a filter sheet or a share panel already took (a host's open list) no longer also closes that drill, sheet or panel. The kit's content in a host's `Popover` keeps the kit's type and sizes. A menu keeps its own name when a label element also names it. The widget builder's title is always the kit's own in-place heading, never the host's boxed `Input`. A new formula opens with focus on its name.
  
  A drill's More stays the kit's own chip menu with a host's `Select`: the host's form field drew a second chevron and hid that More was chosen.
- a8c1c43: The widget builder's Over time summary names a preset range in the host's words (`messages.range`), as its quick ranges do. The title a widget takes until one is typed is written in the host's words where it gives them (`messages.fittingTitle`); English stays the default. The time-field picker no longer tags every field "time". The quick-range chips keep their words on one line in every language.
  Closing a note's editor with Escape (or Cancel) puts focus back on the note's Add note or Edit button, so a keyboard user keeps their place.
  While the viewer's field list loads, the widget builder shows no field ids (`messages.messages__count`) where their names go.
- f8c5b47: Escape in a part of the widget builder edited in place (Formula, a calculation, a measure, a group's cut, a filter condition) closes that part alone, and focus goes back to what opened it. When a search in a section closes, focus goes back to that section's Add, not to its name. Such an editor, and a picker, say `data-dd-editor`: a host whose own dialog closes on Escape can keep it open when the key's target is inside one.
- f8c5b47: A parts bar's leader from the far line of labels keeps clear of a name on the near line, so a leader that ended where a name starts is no longer drawn a hair over it.
- a8c1c43: A number tile's second figure opens the rows behind it, as the large number does: named for a screen reader by what it is a figure of, and underlined under the pointer.

## 0.35.2

### Patch Changes

- d1b0035: A duration in its two largest units is cut, as a clock reads: 1 day 13 hours 40 minutes is "1d 13h", not "1d 14h". A number tile on a dashboard that keeps its saved heights (`tileHeight="saved"`) is as tall as it was saved, and grows only where its lines need more. Small multiples with a scale for each panel (`ownScales`) draw a second unit in its own panel instead of naming it as not drawn.

## 0.35.1

### Patch Changes

- a2dbff2: A query provider no longer gets an order that names a calculation, such as a Breakdown's size of change. The library asks for every group, ranks them by the calculation it works out, and keeps the top ones. A dimension's own top values ranked by a calculation are refused on a provider.

## 0.35.0

### Minor Changes

- 0c7e54d: Builder and reading fixes from the UX regrade.
  
  - The builder: a scatter asks for a second measure; a funnel of values that do not add up draws bars with a note; a measure of another source keeps the range and grain; the statistic menu takes its own width. `needOf` is exported.
  - Drills: a host's own panel (`drillIn`) opens the drill whole on a phone; Records in it no longer scroll inside a box; stepping between siblings counts each mark once.
  - Tiles: a span note from a chart's first day draws; Add note waits while a span is picked; a number short of a goal that is better higher reads as missed; a narrow tile hides Rows so its title stays readable; Rows and CSV hide on a chart of only zeros; a tile body that scrolls fades at its foot; a parts chart never runs a leader through another label, nor turns one across over a name next to the bar (it names its parts in rows instead); the current period's bar is less pale.
  - A heatmap of named rows that do not all fit draws the rows with the most in them, in their order, and names the rest (`keepLargest` on `gridChart`).
  - A length of time reads in its two largest units ("7m 51s", "1h 35m", "2d 8h"), in the viewer's language. A change, an axis tick, a picked unit or set places keep the decimal style.
  - A host can draw a mark beside a tile's title (`components.TileMark`).

## 0.34.0

### Minor Changes

- 5cdc992: **Every single choice opens the kit's own menu.** The builder's grain, comparison, units, sort and display entries, and a drill's "More" fields, were native selects that each platform drew its own way. They are now one `ChoiceMenu`: a button that reads the chosen value and opens the same menu as a filter's operator, in the host's theme. Arrow keys move, a letter jumps to the next match, Enter picks, and Escape gives focus back. No prop, message or stored value changes. Host tests and style overrides that reached for the old elements must follow: each `select.dd-control` is now a `button.dd-control` with `aria-haspopup="menu"` whose choices are `[role="menuitemradio"]` items carrying `data-value`, and `.dd-drill-more select` is now `.dd-drill-more-button`.
  
  **A host can draw the kit's controls with its own.** `DashboardsProvider`'s `components` now also takes `Select`, `Input`, `Textarea`, `Checkbox` and `Popover`. Each one the host gives replaces the kit's control everywhere it appears: every single choice (a filter's "is / is not" too), text and number field, note box, tick box and filter panel. A host `Select` gets plain string ids and its pick is mapped back to the kit's own values; a host `Input` or `Textarea` gets the kit's ref (wrap it in `forwardRef` on React 18). A panel the kit opens inside a modal dialog (the drill's) is drawn in that dialog, so it takes pointer and focus, and its Escape closes the panel, not the dialog. See the host controls section of docs/react.md. Leave a slot out to keep the kit's control. The prop types (`SelectProps`, `InputProps`, `TextareaProps`, `CheckboxProps`, `PopoverProps`, `SelectItem`) are exported.
- 7eaff0a: **A dashboard's drill opens in a panel of the host's own.** `<Dashboard drillIn={element}>` draws the dashboard's drill in that element, flush and full height, in place of its modal. It keeps what a `<DrillPanel>` placed apart lacks: notes on the point, the arrows along the marks beside it, its link, and the mark it opened from lit. Its state is the view's, as before.
  
  The drill and the charts read better:
  
  - A refusal that asking again gets again (a drill the source cannot sort, a request it cannot read) says why, with no Try again that cannot work.
  - A drill of the whole tile no longer names the tile twice while its answer is on its way or has failed.
  - Records after Breakdown, or any view of another kind, shows the loading state until it comes; the last view no longer stands under the new tab.
  - The dashboard's tabs are named by its title for a screen reader.
  - A legend names its series by their names alone: "Billing 3 so far" read as part of the name.
  - A chart marks one point that stands out, the furthest out, in place of several labels stacked over it.
  - "Not drawn here" lists what a chart leaves out, without advice a reader cannot act on.
  - A Breakdown the reader did not pick that has no groups while its step has rows (every row unassigned, say) opens on the next field that has some, in place of "Nothing to show here".
  - A legend with no room for every series names the largest and counts the rest, in place of the first in order.
  - A scatter's trend line is a menu (None, Straight, Smooth), not a word to type. `fitNames` translates it.
- 7eaff0a: **The statistics of one thing are one row in the measure picker.** A model with several statistics of one column (an Average, a Median and a P90 of "First response time") listed each as its own row, so a large model listed hundreds. A measure can now say what it is a statistic of: `quantity: { label: "First response time", statistic: "Median" }`. The builder lists that quantity once, by its `label`, and the row adds its first statistic. A search that names a statistic ("median first response") shows and adds that one. On the measure, a menu beside its name changes the statistic in place, and its name, filter and format stay. A quantity with one statistic is listed as that measure. `/meta` lists `quantity` on the measures that have one. This is additive: an older client ignores it, so the contract is unchanged. A model without `quantity` is listed as before.
- b992f50: **Charts read cleanly at the edges.** A kind with no time axis (scatter, parts, funnel, chord) picked for a chart over time reads the whole period instead of asking for it. A stacked bar or area with more series than the palette draws the largest six and names the rest under it, instead of repeating colours as hollow marks. An empty heatmap cell in a grid that writes its values shows a muted dash, not an outlined box. An hourly axis over more than two days ticks by day. A tile's title is an `h2` on a board without a header and an `h3` under one. A tab strip that overflows fades at the side with more tabs and keeps the current tab in view. "Note a span" starts on the days the tile reads, with the note box focused, and keeps the words written while the days change.

## 0.33.0

### Minor Changes

- 9a915d1: **A dashboard can be deleted, and a new one starts on its dates.** An editor with `manage` deletes a published dashboard from the edit bar (`POST /dashboards/archive`): it leaves every list, its open drafts close, and its versions are kept. A built-in is refused with `ARCHIVE_REFUSED`. A new dashboard starts with a Period filter on the last 30 days, and a new widget starts on the range the dashboard or most of its tiles read.
  
  Reading fixes from a ship-readiness pass:
  
  - A typed formula with no format reads by its shape: a ratio of like measures is a percent, a sum of like measures keeps their unit.
  - A plain exact decimal keeps only the places it needs (277.5, not 277.50).
  - A sum or count of whole values is typed `int`, so its axis steps in whole numbers.
  - A change from zero reads "from none".
  - A heatmap draws rows in a dimension's declared `values` order.
  - A density chart of a duration writes every edge in one unit.
  - Field names with underscores read as words, and a source may name itself (`label`).
  - Enter on a chart where nothing opens says so.
  - A drill trend opens on the last bar with a value.
  - A record's heading uses its noun.
  - A drill matches a mark by its label.
  
  Builder fixes:
  
  - The table preview shows five rows and the totals.
  - Escape clears the search before it closes the picker.
  - Picker groups are ordered by their best match.
  - The time summary names its comparison.
  - Auto titles keep acronyms.
  - The search box reads "Search measures".
  
  Notes now stay put when filters change. A title saves after a pause in typing.

## 0.32.0

### Minor Changes

- bd404c9: **A measure or field can be found by other names.** `aliases` on a member of the model ("Total orders" for a count named "Orders") is listed by `/meta` and searched by the builder's picker as its label is, and never shown. An alias typed in full ranks first, as a label typed in full does.

## 0.31.1

### Patch Changes

- 10d2d0e: **Builder fixes found by dogfooding.** Picking a comparison for one line fills it to its period before (and dropping the comparison drops that fill), so a comparison picked is a comparison drawn. A search in the field picker lists the name typed in full first, then names that start with it. The Data panel counts rows without the total row. A fixed range's days follow the range when it is set from outside (the dashboard's range, an undo) instead of keeping the first days they were given.

## 0.31.0

### Minor Changes

- a6b0cb7: **A host's own controls, through one context.** `DashboardsProvider` takes `context`: one JSON value sent with every request (one header, at most 6 KB, compared by value). On the server, `deriveDashboards({ context: defineContext({ schema, resolve }) })` checks it after sign-in with any Standard Schema and resolves it once per call against the viewer and what the call reads for, and every host callback gets it as `context`: `access.can` (fourth argument) and `sensitive`, `time.weekStart`, `compose.required`, `hosted.get`, connection and store factories, providers and custom sources, plugin endpoints and hooks. `viewer` never does. Refuse with `refuseContext`. When it changes, everything that depends on it reads again in place (the dashboard list and history too); tiles wait for the dashboard read under it, an open drill closes without reading again, records in place wait for their tile, CSV waits. A context that cannot be sent is each request's refusal, never a crash. Drills and cursors are bound to it, and contextual answers skip the answer cache unless `context.cacheable` is set. `defineContext` (from `derive-dashboards` too), `client.withContext` and `api.*({ context })` typed by the schema's input, `addDashboardTools({ context })` for agents, `handler(request, { viewer })` and `$Infer.Context` complete it.
  
  **Breaking: variables are gone.** The `variable` control, the `{ member, op, variable }` filter leaf, single-value picks, plugin `compose` and its deltas were declared and never honoured (a variable pick was always refused, a variable leaf never ran, plugin `compose` was never called). A stored document drops its `variable` controls on load; one with a variable leaf is refused with `DOCUMENT_INVALID` naming it. A host's own values travel in its context.
- dbd5de7: **A list can show its records in place.** A `list` widget with `display.records: true` lists the rows behind its answer instead of its groups, as its drill's Items do: more on request, each opening as the host opens it (`onItem`). The drill's code loads only when a tile lists records.
  
  **A widget can carry a line under its title.** `description` on a widget is drawn under the title, muted, at most two lines.
  
  **A host can add its own tile menu and value icons.** `components.TileMenu` is drawn after a framed tile's own actions (Rows, CSV), with the tile's widget and id. `components.ValueIcon` is drawn before a dimension's value in a table's rows, with the dimension's model member and the value, for a platform's logo or a person's avatar. Either draws nothing where it returns null.
  
  **A dashboard can keep its saved tile heights.** `<Dashboard tileHeight="saved">` draws each tile as tall as it was saved, filling its rows and scrolling inside, for a host whose people arranged the page to a height. The default, `"content"`, is as before: a tile as tall as what it holds.
  
  **Small multiples shade marked spans.** A span (`events` with a `to`) is shaded in every panel, unnamed: a panel has no room for its name. A list of records has no Rows or CSV of the count it reads them through.
  
  **The builder fits a host's own engine.** A provider that answers no Other (`other: false`) is no longer refused a group's own Other: its top values show without it, the meta says so (`other: false` on the source), and the builder offers no Other there. The builder's Group by offers only fields Breakdown offers (not `drill: false`), and holds back a member that takes a parameter until it can ask for one; the meta carries both (`drill`, `params`). A filter's values that are ids show by their names, in the list and in the filter they make; `/meta/values` takes `keys` for that, as `/dashboards/control-values` does.
  
  **A measure can turn its drill off.** `drill: false` on a measure keeps its values from opening a drill, as it already does on a dimension.
  
  **Smaller fixes.** A tile with no chart is exactly as tall as its rows. A note on a span of time covers whole buckets, and runs of unusual points read as one. End labels draw a dotted leader to their line. A tile's actions show a focus ring from the keyboard. A phone reads tiles in the order they are drawn. A ring needs at least three columns. The number title's ink is a token, `--dd-number-title-ink`.
  
  **A host can hold the builder's state.** `WidgetBuilder` takes `state` and `onStateChange`
  (`builderState(widget)` makes one, `builtWidget(state)` is the widget it saves), so a host keeps
  the widget being built in an address, undoes a change or lets an agent make one. `onSave` and
  `onCancel` are optional: a host that saves with its own button gets a header of the title alone.
  `filters` takes a host's own filter editor, drawn over the preview in place of the Filters
  section, for an engine that filters in its own words.
  
  **A cut list of values says so.** `/meta/values` answers `more: true` when a host's query engine answered a cut list (`truncated`), and where a search finds nothing in it the builder's value picker says "Try a longer search.", never that there are none.
  
  **The builder edits more of a query.** A measure takes a name of its own, a filter of its own (the rows it alone counts) and a place among several (drag, or the arrow keys). Over time picks the period to compare with. A new Sort and rows section orders a grouped tile's rows by one entry and keeps the first of them. The widget's description is typed under its title. `useBuilder` gives the same changes as functions: `renameMeasure`, `moveMeasure`, `setOrder`, `setLimit`, `setDescription`, and `addFilter`, `removeFilter` and `setFilterMode` with a `measure` to scope them.
  
  **A group takes a name of its own.** A dimension entry of a query takes `label`, as a measure does: its column says it. The builder edits it under the group, and `renameGroup` does the same.
  
  **A host adds to the builder's sections.** `WidgetBuilder` takes `extras` (`measures`, `groups`, `options`): each is given the builder and drawn under the kit's controls. `addMeasure` and `addGroup` take the parameters and the label an entry is added with, so a host adds a member that takes a parameter by the name it should show.
  
  **A number's target can be typed.** Beside the entry a target names, the builder takes a figure: it becomes a calc of that one number (`setFigure`, `figureOf`).
  
  **Builder fixes.** Removing the entry the rows are ordered by removes that order too. A measure's own condition reads its values by name. A held builder builds its next change on what the host holds, so a change the host declined is not built on. A bar whose query gives its rows an order follows it. `/meta` still answers when a source's connection cannot be looked up.
  
  **More builder fixes.** The same measure can be added twice, as two slices each with a name and a filter of its own. `widget.update` takes `description` (empty removes it), so an edited widget keeps the description typed in the builder, and the preview shows it. A calendar drawn by another grain is offered its days. A value list's labels match numeric ids. The title and the description show a solid line in the text's ink while the cursor is in them. `copyJson={false}` leaves the JSON button out, and a `state` given with no `onStateChange` is shown as it is. `setLimit` keeps at most 10,000 rows, and `setOrder` keeps any order written behind the first.
  
  **A typed target stands on its own.** A figure typed for a number's target is a calc under the option's own id, so a calc a person made is never changed or removed as one; it goes when the target names an entry instead or the kind takes no target. A number of one measure offers the target as its figure alone. A condition on a field the viewer's listing does not hold is kept as written, never shown as a raw id and value. A `state` given with no `onStateChange` makes the builder inert.
  
  The builder's value picker is one list that scrolls: a row per value with a check beside each chosen one, the chosen ones first so a search never hides them. In a filter group, each condition is judged by itself: one on a field the listing does not hold is kept as written while the one beside it stays editable.
  
  **Fewer words in the builder.** An option's help is on hover, not under it; empty sections say nothing; a measure's filter has no heading; a part the builder cannot edit is a lock and "Built in". Option names are shorter ("Full numbers", "Lock date range", "Main number").
  
  **How a value is written, and what it is compared with.** A measure or a calc takes `places` (0 to 6 decimals) and `durationUnit` (day, hour, minute, second); the one writer of numbers honours both, so tables, headlines and labels agree, and the builder sets them on a measure. `time.compare` takes `{ back, unit }`: the same span a count of units back. A group can hide its empty values. `WidgetBuilder` takes `keptLocked` (a part of a filter it cannot edit cannot be removed) and `onResult` (each answer the preview draws). `favorites` lists a host's favorite fields first in the Group by search, with a star on each row.
  
  **Narrow, never widen.** Hide empty, and a condition added beside a locked part whose top matches any, AND the new condition around the filter (`narrowed`). A favorite this person cannot change shows a plain star (`canToggle`); stars toggle on click, so the keyboard reaches them. A comparison's count back is capped at `COMPARE_BACK_MOST` in the schema and the builder, and one unit reads singular. The picker's keyboard hint is on hover.
  
  A dimension can say `total: false` (its values have no total that adds up); `/meta` passes it on and the builder asks no Total row when grouping by it.
  
  **From the full audit.** Under `places` the writer keeps its own two rules (a slight change keeps its direction; a value that is not zero never reads as zero), places past 0 to 6 are taken as the nearest end, a table keeps the places a person set, and an axis keeps the unit it steps in. A calc of a constant can read as an entry (`readsAs`): the builder's typed target reads in the main value's unit and scale. `total: false` on a field a join away is honoured, and removing it brings the Total row back. `/meta/values` names numeric ids, asks a number field's keys as numbers, and the builder asks names in turns of 200. `description` is capped at `DESCRIPTION_MOST` (280) in the schemas. A locked group under any or none takes no more conditions, a kept leaf on a field the viewer cannot see never shows its id, the compare count follows a change made elsewhere, the favorite star sits beside its option, and an empty or inverted note span draws no band. `TypedQuery` dimensions take `label`.
  
  **From Sol's audit.** A list of records in place starts again when its answer changes, so a refreshed tile never keeps the old rows. A comparison whose ends both clamp to one short month's last day keeps its length instead of reading nothing. A typed target never takes a host's own calc of the same id: it types beside it (`target__figure_2`), and only a figure its option named goes when the option stops naming it. On a phone, a dashboard with saved heights holds a tile to them, at most 70% of the screen. A note's span finds its buckets by halving and its day start near the zone's own midnight. The builder's `nothingToSet` message is gone: a kind with no options of its own shows only the shared ones.
  
  **From the confirming round.** `readsAs` is typed as the wire's aliases and drops where its entry is gone; a calc's own `format` comes first. A typed figure is the builder's only as a bare number under a figure id read beside an entry, so a host's calc of that id is never overwritten, hidden or removed; removing the measure it reads beside moves it to the first one left. The target field waits for the preview to know its scale, and shows what was typed (57, not 56.99999999999999). A comparison with times whose ends clamp to one month end keeps its length. Exact decimals that are not zero never round to zero under `places`. A saved tile on a phone is held to its height over the phone minimum. Removing a group brings Total back only where that group was why there was none. A kind's missing prerequisite is said to a screen reader; the offers under it show it.
  
  **From Sol's re-check.** A typed figure carries `typedFor` (stored only, never on the wire): only such a calc is the builder's, so a host's calc is never taken for one, whatever its id or `readsAs`. The target field takes a figure only once the preview has answered the same value it reads beside, never one an earlier measure under that alias answered. Removing a measure moves only a typed figure to the first one left; a host's calc keeps what it says. A query written with `total: false` keeps it when a group goes.

## 0.30.0

### Minor Changes

- d4cbb7a: **Access rules that follow the column, and an option to ask `can` of whoever reads.**
  
  **`sensitive` now follows the column (on for everyone; it only refuses more).** A member marked `sensitive: true` makes its column sensitive, and every other member that can show the column's values is refused with it: a second dimension on the column, an `expr` or a bucket over it, a `ref` to it through a join, a field `shownAs` it, and a `min`, `max`, `sum`, `avg` or `percentile` over it (a ratio follows its parts). A count and a count of different values still answer how many, to everyone. `access.sensitive` is asked about the member you marked, never about one the rule found, so a function that names one member keeps working. The rule holds however a member is read (grouped, listed, filtered, searched, ordered, measured) on every path: free queries, a dashboard's tiles, the rows behind them, a filter's list (its own written list too), drills, `/meta`, the agent tools, and draft edits.
  
  **What a mark covers.** A mark makes columns of the marked member's own source sensitive, and only those. A field marks its column; an `expr` marks each column in it. A measure marks the column it reads, whatever its kind: a marked sum over `amount` makes `amount` sensitive, and so does a marked count of its different values. A `ref` marks the columns of its own source its join matches rows by. A mark never crosses to another source: marking `task.ownerId` (shown as the owner's name) keeps that field back and leaves `person.name`, and `person`'s model check, as they were. To guard the name wherever it shows, mark `person.name`.
  
  **`hidden` means what it meant in 0.29.0.** It keeps a field out of lists and is not access: a hidden field answers when named by its id. A hidden field on a column still keeps that column out of what a drill lists row by row (a measure's values, an item's key and link), as before; a hidden expression or measure over a column keeps nothing back.
  
  What a host should check before upgrading. Each is a difference from 0.29.0 with no change to your options:
  
  The model check (`derive-dashboards check` names each; a model that fails does not start):
  
  - `records.columns` and `records.order` may not name a dimension that reads a sensitive member's column (`RECORD_COLUMN_SENSITIVE`), nor `records.title` (`HINT_INVALID`).
  - **`drill.prefer` may not name one either (`DRILL_PREFER_SENSITIVE`)**: before, only a dimension marked itself was refused; now also one that is sensitive only by its column (an `expr`, a bucket, a second field, a `ref`).
  - A member's own name may not start with `dd_` (`NAME_INVALID`).
  
  What viewers see:
  
  - **Members derived from a sensitive column are refused** to viewers `access.sensitive` does not allow, and to everyone when you give no `sensitive` function: in tiles, filters' lists, `/meta`, `/meta/values`, drills and the agent tools. If a tile, a filter or a records view relied on one, allow the role in `access.sensitive` or stop marking the column.
  - **Default Records columns leave out every field sensitive by its column, for everyone**, viewers `access.sensitive` allows included (a source with no `records.columns`). Rows are shown to everyone who sees the tile, so they never carry one.
  - **Rows of a source whose `time` is sensitive come in key order, not newest first**, for everyone (a source with no `records.order`). The model check refuses a sensitive `records.order`; a source's `time` is not refused, and no longer orders its rows.
  - **Rows are not listed to a viewer kept from the source's key.** Rows page in key order, so where a key column is sensitive, however it was marked (a field on it, an expression, or a measure that only counts it), Records answer `RECORDS_DENIED` (and `/dashboards/records`, `/query/records` a 403) for a viewer the host does not allow it. Viewers it allows keep the opaque item id.
  - **A drill lists a count's different values only by a dimension you declare on that column.** A model with only `{ kind: "count", distinct: "email" }` and no dimension on `email` no longer lists the emails to anyone (`DISTINCT_HIDDEN`). Declare a dimension on the column to list them, to whoever may read it.
  - A drill opens only for a viewer who may read its tile, whoever drew the link. Its summary says whether its rows open for the person asking (`can.items`), and a small group they may not list opens on its Breakdown.
  - **A drill asks about a joined field's source.** In 0.29.0 a drill asked `can` about each field it added and never about the source the field belongs to. A viewer your `can` refuses a source (`person`) and allows its fields was shown them by drilling a tile of another source (`task`) by `task.owner.name`, or by a field shown as a name of `person`, though `/query/run` refused them the same question. A drill now needs what a free query grouped by the field needs, with or without `everyRead`: `view` on the field, on its source when that is not the tile's own, and on the name it is shown as. A field the viewer may not read is no longer offered (0.29.0 offered it, then answered or refused), a Records column of it is left out, and a step on it in a link somebody else drew is left out. **If your `can` answers by `source`, check what it says of the sources your tiles' fields are joined from**: a viewer it refuses one loses those fields in drills. The tile's own source is still read under `view` on the dashboard.
  - Every page of a ratio's rows passes what its first page passed: a reader refused what the numerator's condition reads after their first page is refused the next (403), where 0.29.0 went on listing.
  - A filter's own written list is not served for a field the model no longer has (400 `QUERY_INVALID`).
  
  What editors can do:
  
  - **Draft edits ask `access.sensitive`.** A viewer refused a member can no longer add or change a widget, a filter or a lock that reads it, nor restore or copy a version that does, its own filter for a source (`scope.bySource`) included.
  - **A publish, and a draft moved onto a newer version, are checked again.** Whatever the draft changes from the published dashboard must read nothing sensitive for its author as their access stands then: each query that is new or different (query by query, so a widget's other queries are not read again), a filter that is new or different in more than its label, a lock entry that is new or different. A title, a display, a place on the page, and anything the draft only takes out are not checked: nobody is kept from removing what they may no longer read. A draft opened before this release that holds a widget, a filter or a lock on a member its author may not read is refused with `FORBIDDEN`, naming the member, until that change is dropped; the draft stays as it is. The same lock is checked each time its author reads the draft.
  - **A filter added to a draft is asked about as a free query grouped by its field**: `view` on the field's source (0.29.0 asked about the field alone, so an editor refused `person` could add a filter on `person.name`), on the field by the id its own source declares, and on the name the field is shown as (`shownAs`), which its list would show. The refusal says which: `A filter on "task.owner.name" needs view on the source "person".`
  - A filter added on a name that is a measure the editor may not read is told `"<id>" is not a field of the model.`, where 0.29.0 said it is a measure.
  
  What your `can` and `sensitive` are asked:
  
  - **Only about sources and members you declared**, by their own source's id. A drill used to ask `can` about its own fields (`task.dd_bucket_hours`, `lead.dd_distinct_emails`) and about a joined spelling (`task.team.name`); a filter edit and `/meta/values` asked about a field as the request spelled it. Each now asks about the member it stands for (`task.hours`, `team.name`). A `can` that matched those spellings should match the declared ids.
  - `/meta/values` asks about the member's source and the member, once each, and names the member it is refused for. It asks about no measure.
  - `/query/records` with no `order` needs `view` on the field the source's own order reads, as it does on one named in `order`.
  - A drill of a count of different values asks about the field its values are listed by when it makes its summary, not only when the list opens.
  - A drill asks about a source: the source of a field through a join, and of the name a field is shown as (above). 0.29.0 asked a drill about members only.
  - **`sensitive` is asked about a names table's id field you marked.** A tile grouped by a field shown as a name (`task.ownerId`, shown as `person.name`) reads the names from their own table by its id field. With `person.id` marked, 0.29.0 skipped that table without asking; now `access.sensitive(viewer, "person.id")` is asked, and a viewer it refuses gets the same names through the rows that hold the ids.
  - `/meta` still asks about a source first and skips hidden members; a `can` or `sensitive` that throws for one source or member now withholds that one and tells `onError`, where the whole listing failed before. It asks `sensitive` and then `can` member by member (0.29.0 asked `sensitive` of every member before any `can`), asks about each marked member once, and tells `onError` once for one failure, however many members it withholds.
  
  A host with its own data layer or query engine:
  
  - **A list of a field's values, and a lookup of the names a field is shown as, are counted by the library's own row count (`dd_rows`)**, not by a measure of the source, so they need no grant on one and a source needs no plain count for them. A `customSource` sees a `count` as before. A `queryProvider` is asked for `<source>.dd_rows` in those two reads, as it already is in a drill: answer it as the number of rows.
  
  The agent tools:
  
  - A member the viewer may not read, asked for by its id or short name, answers `FORBIDDEN`, naming it (before: "There is no measure ..."). A name that is no member still answers `QUERY_INVALID` with the names that would work. A denial no longer ends with "Fix the input and call again".
  
  **`access.everyRead: true` (new, off by default).** Without it nothing changes: a dashboard's own tiles run under `view` on the dashboard, and your `can` is asked exactly what 0.29.0 asked it on those reads. With it, `can` is asked `view` on each source and member for the person reading, on every read by reference: tiles (stored, in code, hosted), `/dashboards/records` (its columns, its order and the fields on the source's key), a filter's list and a tile narrowed by a pick, a drill (the fields its tile shows included), and every agent op. A `ref` is asked about as what it reads: the joined source and each field you declared on its label column. A field shown as another needs the field that names it and that field's source, and nothing else. A tile its reader may not read is refused with `FORBIDDEN`, naming the member; the other tiles answer. A drill offers only the fields it will then answer, and says whether its rows open for its reader (`can.items`, and a tile's `drill.withoutItems`), counting what the fields its rows are ordered and listed by read on another source. An editor needs `view` on what a lock they set reads, and a publish is checked against `can` as well. The host is asked about each source and member once in a request.
  
  Not followed, and written down as such in the docs: a column a source's own `sql` computes from a guarded one, and a second source over the same table (mark each field); the model's own structure, which is not a read (a `where`, a segment, a row policy, and the columns a join matches rows by, so a public field reached through a join on a sensitive key shows that a match exists, never the key); counts, which answer to everyone in three forms (how many rows, how many rows have a value, how many different values); a dashboard's own words (titles, written filter values, its lock), which travel with its document; and the filters you add yourself (`compose.required`), which are in each answer's receipt with their values. Masking a refused column in place of refusing its tile is not in this release.

### Patch Changes

- feae867: **A pointer on a column that several periods share finds a period drawn in that column.** Where a column chart has more periods than room, neighbouring periods share a column drawn as their average. A pointer near one end of such a column could show the tooltip of a period drawn in the column beside it: over months, whose lengths differ, where the data skips a period, and in the last column, which runs to the end and can be wider than the rest. With several series side by side it was a pixel or two at the column's end. A period in a shared column now lights the whole column it is drawn in, where it lit its own sliver of time, and a pointer anywhere in the column, at any height of the plot, finds the nearest period drawn in it. Above and below the plot a pointer finds a period by its own time, as before. The same holds stacked and as shares, in small multiples of columns, and in the trend beside a headline number. A chart with a column for each period is unchanged.

## 0.29.0

### Minor Changes

- 7b08da2: **One failing tile no longer ends the tile stream.** When a tile of `/dashboards/tiles` (or a query of `/query/batch`) failed for a reason the library did not expect, such as a statement the database refused, the stream stopped: the other tiles never answered and no `{ done: true }` came. That tile now has its own line, `{ ok: false, error: { code: "INTERNAL" } }`, as the single-tile endpoint answers 500 `INTERNAL`. The failure itself goes to `onError` and never into the line, every other tile answers, and the stream ends as it always does. What a refused tile keeps for the host (a database's own message) reaches `onError` from a stream too.
  
  **A value of another period is no longer drawn as a change.** A calc that is one reference and nothing else (`{ ref: "m1", of: "previous" }`, `of: "total"`, `of: "bucket"`, or `{ ref: "m1" }`) came back marked `signed` when it read the period before, and without its measure's unit or percent format. A table wrote "+145" under "30 days before" and "+0.33" beside "33%". With no `format` of its own, such a calc now reads exactly as the entry it reads: the same unit, the same percent, the same duration, and no sign. Changes and differences stay signed. A number tile keeps its measure large beside such a calc, and shows the calc where `display.value` or `display.secondary` names it.
  
  **A page of values carries labels for its own values only.** For a field shown by another field's name (`shownAs`), `/dashboards/control-values` and `/meta/values` also answered the label of the next value, which the page does not list.
  
  **`drill.prefer` refuses a sensitive or hidden field (`DRILL_PREFER_SENSITIVE`).** It was accepted and then never offered, while the same field as a Records column stopped the model (`RECORD_COLUMN_SENSITIVE`). A model that names such a field by itself in `drill.prefer` no longer passes `validateModel`: take the field out. A join in `drill.prefer` still stands for the fields of it a drill may offer.
- 9dc46ba: - Refresh tile data with `refreshKey` on the React dashboard, standalone React tile, or Vue dashboard.
  - Load large tabs in streams of up to 50 widgets. Recheck visible tiles before each stream.
  - Show immediate feedback when opening the editor and keep one draft request per action.
  - Bind preloaded answers to the initial view. Refresh chart drill data when the chart kind changes.
  - Report the current controls in each query receipt when equivalent filters share a cached result.
  - Set dashboard motion on the React or Vue provider. Choose normal, fast, or off, and tune drill opening and closing.

## 0.28.0

### Minor Changes

- 63cb161: Host engines can answer a dashboard. `queryProvider({ answer, records })` is a third kind of connection: the host's engine answers each whole query, applies per-dimension limits and whole-range totals, and serves the rows behind a tile. A provider that fails refuses that tile alone (`PROVIDER_FAILED`). Queries can carry `params` on measures, dimensions and the source, declared in the model; the built-in engine refuses them with `PARAMS_UNSUPPORTED`. The `hosted` option serves read-only dashboards that the host stores. Notes are an opt-in `notes()` plugin: point, range and tile notes, written in the drill and under each tile (a span picked by its first and last day), with who wrote each and when, marks on line, area and bar charts (a span shaded), create-only and guarded deletes, and a conflict that keeps the writer's words. In React, `drawsItself()` marks a renderer that draws its tile, with no kit frame, and `<Dashboard header={false}>` hides the kit's header.
- bc3e183: - Start focused and visible widgets first. Use `leadWidget` to nominate a widget.
  - Opt into `query.shareReads` for repeatable grouped reads within one request.
  - Use `concurrency` to limit reads or transactions on a connection.
  - Reduce aggregation work and make drill dialogs easier to interrupt.

### Patch Changes

- Keep grid lines inside charts when large values are very close together.
- 86beba3: Notes: a span can be saved as whole days (`YYYY-MM-DD`), as the span picker sends it, and its shade starts where the chart's own day starts. A conflict keeps the writer's box even when they empty it, and a delete that met a newer note says the note was kept. While a note is written under a tile, the tile grows instead of squeezing its chart. A tile its host draws can take span notes (`display.spans`), and its notes line up with its card. A number tile with no value offers no Rows or CSV.

## 0.27.0

### Minor Changes

- 1a46a69: **Host CSS migration.** Change the dashboard root selector from `.dd-dashboard[data-drill="true"]` to `.dd-dashboard[data-drill-open="true"]`. Interactive marks keep `data-drill`. Titles, tile backgrounds and plain record rows now use the default cursor.
  
  **Rows and comparisons.** Rows opens matching records for conditional count ratios and the explanation for a formula. Formula parts stay together when they wrap. Permanent refusals explain why the drill cannot open. Comparison breakdowns let readers rank by the current value or the size of the change. Table notes explain the comparison period, scale, benchmark and incomplete group count. Changes use the currency’s minor units or up to two decimal places for percentage points.
  
  **Filters and charts.** Lookup filters reuse successful searches for three minutes within a viewer’s provider and accept narrower searches while loading. Weekly tooltips identify their week. Looms wrap long names and keep receiver colors across filters. Bars read against a level show the value beside its difference. Scatter fits describe the relationship in words, and pressing a line’s end label opens that series across the period.

### Patch Changes

- 45d564d: **Share's copy-by-hand panel hears a press outside it from the moment it is drawn.** It began to listen a moment after it appeared, so a press in that moment left it open.

## 0.26.1

### Patch Changes

- d287410: **Two fixes to the picture a drill keeps of its tile (0.26.0).**
  
  - **A table over time and the whole (`time.whole`) is pictured by its rows, not its buckets.** A drill from a row of such a table drew every group's weeks end to end as one row of columns (104 for eight agents over thirteen weeks), none held, and named the last of them. It now draws a column for each row of the table with the one opened held, and the drill has its arrows ("3 of 8") along those rows, which it lacked. A number over time and the whole keeps its weeks.
  - **A calendar's day that a drill is of is outlined**, as a heatmap's cell is. Left only at full strength among days that differ by a shade, it was not found. The busiest day's outline gives way to it while a day is held. `calendarChart` takes `best: false` to leave the busiest day's outline and its key out, as `gridChart` does.

## 0.26.0

### Minor Changes

- 2fe0623: **A drill keeps a picture of its tile over the details for nearly every tile, not only a chart over time.** Opening a drill on anything but a `line`, `area` or standing `bar` tile, or in a window under about 720 tall, left the reader with no chart to place the mark in.
  
  - **The tile's own chart wherever it reads there.** A chart that fills its box is drawn short, as before. A chart with a height of its own (bars lying down, a heatmap, a funnel, a calendar) is now drawn at that height, where it is no more than two fifths of the sheet (and never over 320).
  - **Otherwise the tile's marks as a row of columns**: each mark of the line the drill is of, in the order the tile reads them, the one held at full strength, named with its value over the columns. A column is a button that moves the drill to its mark. This is the picture of a chart too tall to draw again, of a table's rows, of a number's trend, of small multiples and of a flow's links. A tile with one mark, with marks that do not differ (a list of records) or with more than 160 has none.
  - **For the whole tile's own step too** (a number, a tile's Rows): the picture with no mark held.
  - **In shorter windows.** A full-height sheet of 668 or more draws the picture as before; from 520 it is drawn smaller (a filling chart 120 tall, the row of columns 92); under 520 there is none. It was none under 668.
  - A phone, and a panel a host places, are unchanged.

## 0.25.0

### Minor Changes

- 92a735b: **The dashboard's drill is one column.** The modal no longer holds a copy of the tile and a second chart beside the details. It is 720 wide (or the room the window has), centred, and reads top to bottom: a row that names the tile and holds the arrows along its marks ("2 of 13"), Share and Close, and stays in place as the column scrolls; the tile's chart drawn short, only for a `line`, `area` or standing `bar` tile, for a step of a mark, in a window about 720 tall or more; then the field's label over the step's name, the value with its share under it, the step's dates, the tabs and the view.
  
  - **Over time is a tab at every width**, its grains its By choices. The step over time is read only when its tab is opened, no longer on every open.
  - **Height.** The sheet's top edge never moves. It opens at full height and, once its first answer has landed, is as tall as what it holds (never shorter than 400), its bottom edge moving only when an answer lands, never for a loading state. From there it only grows: a shorter answer leaves it as tall as it was, so stepping along a chart's marks does not move its bottom edge up and down.
  - A new step (deeper, Back, the trail, the next mark) starts at the column's top. A tab change keeps the scroll.
  - The share sits under the value in words; the bar under it is gone. The name takes focus as the drill opens, also when its answer is already there, with no ring.
  - The top row does not say the tile's title where the name under it is that title (a number tile, a tile's Rows).
  - `--dd-drill-panel` sets the column's width. A view that needs the width (every field, a comparison) widens the column as before.
  - **Removed:** `messages.drillOverTime`, which was said only over the chart under the tile. `useDrill({ trendGlance })` and `d.glance` stay for a surface of your own.
- 7a9c699: **Shaded cells run from a faint tint to the colour itself, evenly, and their words turn white where white reads better.** A heatmap's cells, a treemap's, a calendar's days, columns shaded by value and a table's heat cells are their colour mixed evenly into the surface (in OKLab), so equal steps of value are equal steps of shade in a light theme and a dark one. Before, a cell with words on it stopped at 72% of its colour (44% in some palette places) so dark words stayed readable, and an ease that spread the low values squeezed the high ones together: every cell of a cohort grid from 70% to 100% wore nearly the same shade. Now the words on a cell are white or near-black, whichever reads better on the colour the page gives the cell (white below an OKLCH lightness of 0.72, where white's APCA contrast passes a near-black's for every colour of the palette), so no cell needs to stop short. It follows any palette, a host's own included. Include `charts-react/chart.css` for the charts' words; a browser without CSS relative colours keeps the ink. A change written in a table's heat cell takes the cell's words' colour.
  
  **A heatmap shades by the rows it draws.** Unless a `range` is given, its shade and legend run between the least and the most value of the rows on show: rows left out for room no longer take part of the shade.
  
  **For a renderer of its own:** `Fill` has a new member, `TintFill` (`{ tint, strength }`), which every shaded mark now is in place of a paint and an `opacity`, and a text on one carries `on`. `isTint`, `tintCss`, `tintPaint`, `wordsOn`, `WORDS_TURN` and `TINT_WORDS_RULE` are exported to draw them; a switch over `Fill` needs a branch for it.
  
  **The busiest cell's outline** in a heatmap and a calendar is ink with a hair of the surface inside it, so it reads on a cell as deep as its colour.

### Patch Changes

- c19aa4d: The page behind an open drill is frosted: a 10px blur under a lighter grey (24%, was 38%), which fades in as the drill opens. A reader whose system asks for less transparency gets the old flat grey. A host that wants it flat sets `backdrop-filter: none` on `.dd-drill-modal::backdrop`.
- f2a9ecf: **A heatmap's cells are parted by 2px, and their numbers are smaller and heavier.** Cells too small to be tiles were parted by a 1px hair, which let the grid run together into one coloured table and cut white notches where the corners of four cells met. They are now parted by the 2px a treemap's cells and a calendar's days have; a cell too small to give that up keeps the hair. The numbers are 11px at the weight of a value, not 12px at the weight of a name: at 12px they filled the height of their cells and ran together down a column, and at the thinner weight they went faint on the deeper shades. Whether a number fits its cell is measured in the font it is drawn in, so a grid of narrow cells that wrote no numbers may now write them.

## 0.24.0

### Minor Changes

- 4cc1b0c: Expose the paired dashboard UI's renderer kind IDs in the schema endpoint when the host supplies them.
  
  Recover interrupted Create, Copy, Restore, and draft saves with their original request or command IDs.
  Guard draft writes with the generation as well as the revision. Older clients and servers
  keep the revision-only behavior.
- 16c8291: Eight new tile kinds, seven new chart kinds, and goals, levels and fills on the bar, line, small multiples and number tiles.
  
  - **Eight new tiles.** `CHARTS_RENDERERS` draws `parts` (what one whole is made of, one bar cut into parts), `calendar` (a square a day), `slope` (the order then and the order now), `interval` (each estimate on its interval, judged by a line), `density` (how a value is spread over many records, a curve a group), `scatter` (a dot a record, with a fit, panels, levels that part the plot in four, named corners, and pictures as dots), `chord` (what moved inside one set) and `loom` (what went from one set to another). The server takes them with no `widgetKinds`, and the widget builder offers them. When the data has another shape, the tile explains what it needs and draws bars, columns or, for a calendar over time, lines. New display options: `namesUnder` on parts; `fit`, `panels`, `across`, `up`, `corners` and `image` on scatter; `low`, `high`, `reference` and `intervalLabel` on interval; `fromLabel` and `toLabel` on loom.
  - **New options on existing tiles.** A bar reads its `against` as a goal (`goal`), starts every bar at a level (`around`), writes its names inside its bars (`namesInside`), and shades one series of columns by their value (`shade`). A line is read around a level (`around`), or filled between two lines or between a line and its period before (`between`). Small multiples draw columns (`columns`). A number fills toward a target (`target`): a line under it ("72% of Goal 500", or "112% of Budget 40,000, over" past a limit) and, in the chart kit, a ring in the small trend's place. Its words are the new `messages.targetShare` and `messages.targetStands`, and `NumberTile` takes a `ring` prop beside `course`.
  - **A level or a goal is an entry of the tile's query**, a calc of a constant or of the total, named by the option. It must be one value in every row and is never drawn itself. A constant with no `format` takes the unit of what it is read around (40000 beside dollars is $40,000, 0.5 beside a ratio is 50%); one that states another unit is left out, and the tile says why.
  - **Seven new chart kinds** in `derive-dashboards/charts`: `chordChart`, `loomChart`, `slopeChart`, `intervalChart`, `densityChart`, `calendarChart` and `progressChart` (the number tile's ring).
  - **New options on existing charts.** `barChart` takes `goal`, `names: "inside"`, `around` and `points`; `lineChart` takes `between`, `around` and `points`; `columnChart` takes `shade`; `multiplesChart` takes `shape: "columns"`; `partsChart` takes `names: "under"`; `swarmChart` takes `curve`; `scatterChart` takes `fit`, `corners`, `panels`, and an `image` on a point (drawn only from an `https:` or `data:image/` address, for 80 points or fewer).
  - **Scene additions** for a host that renders scenes itself. `Fill` has a new member, `Blend` (`{ blend: [paint, paint], from, to }`, a colour that runs into another along a line), and `SceneNode` a new member, `ImageNode` (`kind: "image"`): a host that switches over `Fill` or over node kinds sees a value it has no branch for, and needs one. `fillPaint(fill)` gives the one colour of any fill, and `pictureAllowed(href)` the rule for which pictures are drawn. `Hover.isolate` reads a stop alone, fading every other mark (`HoverStop.alone` names the marks that stand with it), and `Hover.stride` and `Hover.across` say how far the arrow keys move.
  - **New exports** from `derive-dashboards/react`: `formatPeriod`, `beforeOf` and `numberTarget`.
  
  **Behaviour changes.** An existing dashboard or host sees these with no change of its own:
  
  - On React 18, the widget builder now locks its editing controls while a save is pending or waiting for a retry.
  
  - **A scatter says two values move together only when its points carry it.** "Revenue tends to rise with Seats" is said from eight points or more, and only where the link stands clear of chance (Fisher's z past 1.96). Otherwise it says "No clear link between Seats and Revenue in these 12 points", and where some group's own points carry a link against all the points' together, "The link between Seats and Revenue differs by group."
  - **A tile's chart is told which way is better for its measure** (`better: "higher"` or `"lower"` on a measure or a calc). Before, no chart tile was told. A funnel tile now sets each step's drop in the colour of worse (of better, where lower is better), and a heatmap tile outlines its lowest cell, not its highest, where lower is better.
  - **Every parts chart draws a moved name's leader in its part's colour**, where it was a grey tick: a parts chart with crowded names looks different.
  - **A table column whose values fall on both sides of zero** draws its `bars` from a centre line, left in the warning colour below zero, and shades its `heat` in two hues, `--dd-series-1` above zero and `--dd-series-2` below, each paler toward zero. It turns on the values, not on the column being a change. A column of one sign draws as before.
  - **A kind of your own named `parts`, `calendar`, `slope`, `interval`, `density`, `scatter`, `chord` or `loom` now clashes with the library's.** Its widgets are read as the library's kind: a display option the library's kind does not take stops the server for a dashboard in code, one of the wrong type is refused, and `CHARTS_RENDERERS` holds a renderer of that name, so whichever comes last in your `renderers` draws it. Rename your kind (and its `widgetKinds` entry and stored widgets).
  - **The widget builder offers the eight new kinds** wherever a provider draws with `CHARTS_RENDERERS`.

## 0.23.0

### Minor Changes

- 7df0e63: Three fixes to what a pointer or a click finds on a dashboard.
  
  - **A list row that ends in a time opens.** A `list` whose `display.meta` names a group (when a ticket was opened, say) asked the server for a drill into that group, which is not a value, and the drill said "Couldn't load." A row now opens the value at its end: the one `meta` names, or the row's last value where `meta` names a group. No tile can ask for a drill into anything but one of its values.
  - **The small chart beside a headline number shows its whole tooltip.** The tooltip was held inside the chart's box, which is 44px tall, so it was squeezed and cut. Where a chart is too short to hold its tooltip, the tooltip now stands over the chart, above it where the window has room and below it where not, drawn over the page so no tile cuts it. A chart with room keeps its tooltip inside its box, as before.
  - **A moment in a drill's title reads as a date and time.** A row grouped by a time field read whole (no grain) named its drill with the text the database sent ("2026-11-28 16:08:26-05"). Its breadcrumb is now marked `instant`, and the page writes it in the dashboard's zone ("Nov 28, 2026, 4:08 PM"). A page of your own that reads `path` can do the same. The answers' contract changes with the new field (`dd-contract`): the server and the page are upgraded together, as for any release that changes an answer.

## 0.22.0

### Minor Changes

- 96d0d78: One way to draw each kind of thing. The parts of the library were built at different times and each had come to draw a button, a chip, a label or a chosen item a little differently. They now share a few numbers and a few rules, and a test reads every rule of the stylesheet to keep it so.
  
  - **Square by default.** A tile's corner is 4px (`--dd-radius` was 12px). Set `--dd-radius: 12px` to keep the look you had.
  - **Nothing is a pill.** A chip is cornered as a button is. `--dd-radius-pill` is gone; a skin that set it can drop the line. A bar in a table or the drill, a heat cell and a tick box share one small corner, `--dd-radius-mark`, the corner the chart kit gives a bar. A heat grid's large cells are cornered as its small ones are (they were 5px).
  - **What is chosen is said one way.** A pressed chip or segment has the edge of `--dd-primary` (ink, unless you set it) and a wash of it, `--dd-chosen`. The widget builder's chart kinds and its segmented choices were filled with the accent, and the drill's fields with solid ink, which read as a second main action under a filled Save. A ticked box is filled, as before. The chosen row of a list (a date preset, History's chosen version, the open dashboard in a list) has the same wash with its words heavier; History's and the list's were tinted with the accent. The row under the arrow keys in the field picker has the wash alone. The open tab is underlined in ink, as before. The accent is no longer used for what is chosen: it is the default palette's first colour, and is kept for focus, links and the data.
  - **A row that opens what is behind a value is tinted with the data's colour.** A table's row under a pointer was tinted with the accent while the row that was open was tinted with the first series colour; both are the first series colour now, as the drill's rows are.
  - **A draft's count of changes is a word in a tint**, not a boxed button between Undo and Discard. The builder's hint under the chart kinds and the guide lines of its filter groups are in the neutral wash and the rule's colour, where they were in the accent's tint.
  - **One chip.** The builder's chips, the drill's field chips and its "only" toggle, and Reset are one chip: 28px tall, 13px at weight 500. They were 27, 30 and 25 pixels tall in three shapes.
  - **One height for a control.** `--dd-control` (32px) is a button's, a field's and a filter's; `--dd-control-small` (28px) is a chip's and a segment's. The builder's fields were 30px beside 32px buttons.
  - **One shadow.** The drill's window, a chart's tooltip and a tile being dragged cast `--dd-pop-shadow`, as a popover does; each had a shadow of its own. The drill's window is cornered as a tile is (it was 4px rounder).
  - **Labels are in the case they were written in.** The builder's section names ("Measure", "Group by"), a panel's headings and a list's group names were small capitals at weight 700. They are 12px at weight 500, in the quiet ink. A badge in a table, a status in a list and a tile's change mark are one badge.
  - **Three weights.** 400, 500 and 600, where there were nine (475, 550, 560, 620, 650 and 700 among them). A button's word is 500, as a filter's is; they stood side by side in the header at two weights. Nothing is smaller than 12px.
  - **Add is a word in ink.** The builder's "+ Add" beside a section's name was the only blue text in the editor.
  - **The wash under a pointer is a tint of the ink** (`--dd-hover`), so it shows on a dark surface; it was a mid grey that all but vanished there. The filter bar's follows it.
  - **A field in focus has the ring a button has.** The builder's search and an open entry had a border and a glow.
  
  New variables: `--dd-radius-mark`, `--dd-control`, `--dd-control-small`, `--dd-chosen`. Gone: `--dd-radius-pill`. `--dd-tooltip-radius` and `--dd-fb-height` now follow `--dd-radius-control` and `--dd-control`.

## 0.21.1

### Patch Changes

- 6aa89e1: Two places in the drill's modal where words were written over other words, on the picture's side.
  
  **A chart over time keeps its height when it is drawn at another width than it has on the page.** Since 0.21.0 a tile that would leave the details more than their widest (720 pixels) is drawn at the width they leave it, not at its own. A tile's cell is sized without looking at what it holds, and the modal gave such a tile no height: a table or a chart of rows was as tall as what it drew, but a chart that fills its box (columns over time, a line, an area) was drawn at no height at all. Its title was left alone at the top of the side, with the step over time's title written over it. A half-width chart did this in a window about 1,500 pixels wide, and a narrower chart in most windows.
  
  Such a tile now keeps the height it has on the page. A tile whose height is its own (a table, a list, a chart of rows, a short state) is still as tall as what it draws at the new width: the stylesheet says so of its cell with `--dd-cell-height: auto`, which a stylesheet of your own that sizes a cell by what it holds (`contain: none`) should say too.
  
  **The step over time is never shorter than what it draws.** Under a tall tile in a short window (a tile 500 pixels tall in a window of 800) it was held to its least height, 248 pixels. A title on two lines, or the note under its grains ("Chart covers …"), needs more than that, so the columns' dates were written over the grains. It is as tall as what it draws there, and the side scrolls.
- 747d3c7: A chart's tooltip no longer covers the mark it is about.
  
  **The tooltip sits beside what the pointer lit, a margin clear of it.** It was placed 20 pixels to the right of the middle of the hovered mark, so any mark wider than 40 pixels was under it: a heatmap's cell, a column, a histogram's bin, a treemap's cell, a segment of a parts bar, a large bubble and a flow's ribbon. It now goes beside what lights (the cell, the column's own bars, the bubble's ring, the ribbon), 12 pixels clear, on whichever side the chart has room and is nearest: beside a column, over or under a wide cell or a short segment, over or under a ribbon where the pointer is. Where no side has room, it takes the nearest clear place anywhere in the chart (a node with its name beside it, low in a short chart), and where there is none (a cell that is most of the chart), the place that covers least of it. It never covers the point it is anchored at, so a column of zero or an empty bin, which have no area, keep it off their place too. A ranked bar's tooltip still follows the pointer along its row, past every row's bar and number. When it has room neither there nor over or under its row, it now covers less of its own row: it was pushed back over it from below.
  
  **A column, a part of a stacked column and a histogram's bin each say where their bar is** (`bounds` on the stop's items), so the tooltip may stand over a short column rather than beside the whole slot. A click inside a column's bar now selects that bar's value, as a click inside a segment of a merged column already did.
  
  **A waterfall's total says its value once.** Its tooltip said "$482,000, running total $482,000". A total's value is the running total; only a change says the running total it leaves.
  
  The placement is one plain function (`tipPlace`, with `anchorOf`) that the React charts and the sample gallery both use.

## 0.21.0

### Minor Changes

- 2f40744: The drill's window, redrawn after a design review of a customer's dashboards: less above the rows, one right edge, the picture on one side and the details on the other.
  
  - **The step over time is under the tile, on the tile's side.** It was a small chart in the header and the same chart again as a tab. Now the left side carries the picture: the tile that was clicked, and under it the one part of it the drill is of, a column a period, with its grain a choice under it. A period not yet over is pale inside a dashed edge, as a dashboard's own charts draw one (it was hatched). Where the window has no room for that side (a phone, a narrow window, a `<DrillPanel>` a host places) Over time is still one of the panel's views.
  - **The window is one size whatever it opened from.** It was about 1000 pixels wide from a number tile, 1300 from bars and 1390 from a heatmap. It is as wide as the window has room for, up to 1,440. A number tile's side holds the step over time alone. The view with every field keeps that size too.
  - **One line of facts and one bar.** The header showed the value, its percent, its bar, what the bar was of and its dates on four lines, beside the small chart. It is "9,966 sessions" and "78% of 12,731 in this chart" on one line, over a bar from edge to edge. Share and Close are on the line that names the step's field. The step's name has the panel's whole width: three steps in, a long name wrapped to three lines beside an empty space.
  - **Fields on one line, the one drawn in solid ink.** A hovered field was drawn stronger than the one picked. Fields the line has no room for are in a menu at its end ("More"), so none stands alone on a second line. The search is a button until it is wanted. Escape in it clears the search, then shuts the field; in the dashboard's modal it closed the drill.
  - **Rows as a dashboard's table draws them.** The bar is in a column of its own, not a stripe under every row; rows are 44 pixels with a hair between; shares are whole percents ("<1%" for a part too small to round to one), so the column keeps one edge. The heads no longer repeat the field picked over them, and the rows no longer end in a total that the header already says.
  - **A rate fills against 100%.** One row at 24.8% drew a bar from end to end, for being the largest there was.
  - **The view with every field has no column for a field the path fixes.** Outcome, reason and plan read the same on every row of a drill into them.
  - **Four type sizes and three weights** in the details, where there were seven and five. The open view's tab is underlined in ink, as a dashboard's open tab is.
  
  `useDrill` gains `setGlanceGrain(grain)`. New words, both optional: `drillOverTime(name)` and `drillMoreFields`. `drillOfChart` and `drillOfWhole` now follow the percent on its own line ("58% of 3,654 in this chart"). The `.dd-drill-glance*`, `.dd-drill-of` and `.dd-drill-bars-foot` classes are gone.
  
  The dashboard's header and its filters, from the same review:
  
  - **Setting a filter no longer moves the page.** A chip that grew pushed the whole bar under the title and everything below it down about 40 pixels. A bar that shows a filter of its own beside the dates (one the dashboard pins, or one a viewer adds) has a row to itself under the title, from the left; Share and Edit stay beside the title. With the dates and Filter alone the bar still ends the title's row, a rule between it and the buttons.
  - **One height, and nothing ragged.** A button is as tall as a filter's chip (32 pixels; it was 34). Share and History are their word alone on whatever they stand on (they were white boxes with no edge). Reset is a quiet button, not bare text. Whatever has no room beside the title starts the next line from the left: at 820 pixels the filters wrapped to the right under a first line that started left.
  - **A filter with nothing set reads as a control**: its name in ink and the arrow the dates have. It was grey with no arrow, and read as switched off.
  - **No stray line in a chip.** A chip clips what it holds, so the focus ring of one of its parts showed as a single blue line at the part's edge. The ring is drawn inside the part.
  - **An unticked box can be seen.** Its edge was the hair that rules a tile (1.1 to 1 against the surface in one host's colours); it is three to one now.
  - **A list of long names is as wide as it needs**, up to half as wide again as before, not cut at 280 pixels.
  - **The dates' menu draws the choice in force in ink.** "Dashboard default" was grey with a tick, and read as the one that could not be picked.
  - **Filter's menu does not list the dates** until they are typed for: they have their own control beside it.
  
  Tiles, tables and charts, from the same review:
  
  - **A tile's dates belong to its title.** They stood ten pixels under it and four over the chart; they are tight under the title, with the title's room over the body under them. A tile is as tall as it was.
  - **A table starts where its tile's title does, and a number's heading ends where its numbers do.** Every cell was a padding's width in from the title, and each heading over numbers stood a dozen pixels left of them, for the room kept for its sort arrow: the arrow now stands before the name. A list's rows start on the title's edge too.
  - **"Show 3 more of 15 rows" is a quiet line at the rows' left edge**, not a boxed button in the middle of the table.
  - **An empty cell's dash is faint.** A column of ten dashes and two numbers read as twelve values.
  - **A change that is neither for the better nor the worse has a grey arrow.** Black, beside a green one and a red one, it read as a third verdict.
  - **The tick on a ranked bar at what it is read against is thin and grey, about as tall as its bar.** In full ink, thicker and taller than the bars, the ticks were the heaviest marks on the chart.
  - **A heatmap's rows named by numbers stand against their cells.** The names' column is as wide as the title over it ("Length, months"), and from its left a row's "7" stood a title's width from its row. Figures are set from the column's end, their title with them, as a table sets a column of numbers.
  - **A heatmap's numbers are at a name's weight**, not a value's bold: the shade is what a grid is read by.
  - **A heatmap's legend names its ends as its cells write them**: "15% to 41%" under cells that say so, not "15.5% to 41.2%".
  
  Loading, failing and editing, from the same review:
  
  - **A tile waiting for its first answer holds its place with shapes**, not the word "Loading": quiet lines where rows or bars will be, and for a number its figure and the line under it, at the height they will have. The word is still said to a screen reader (`.dd-sr` inside `.dd-tile-state[aria-busy]`).
  - **"Try again" is a button, right under what failed.** It was grey text, and in a tall tile it drifted about 90 pixels from its message.
  - **The dashboard's title is the same size while it is edited.** It shrank from 25 pixels to 20 as Edit was pressed.
  - **A tile shows its grip and its resize corner while the pointer or the keyboard is on it**, where a pointer hovers. On every tile at once the corners were the darkest marks on the page. On a touch screen they stay.
  - **Remove does not look like the Edit beside it**: a word with no box until the pointer is on it.
  
  Narrow screens, from the same review:
  
  - **A row of number tiles keeps its figures on one line.** A narrow number tile holds two lines for its label whether or not the label takes both: at 820 pixels two of three labels wrapped, and the third tile's figure stood a line higher.
  - **On a phone, "Open details" in a chart's tooltip is a button.** It was grey words in a tooltip no tap could reach: the way in was a second tap on the mark, which nothing said. Under a finger the line is a button in the accent, and it opens the value that is lit. (Focus moving within a chart no longer clears what is lit.)
  - **The header's buttons start from the left under the title** where they have no room beside it, with the filters under them: five rows that alternated between left and right are four from one edge.

### Patch Changes

- fc9f51e: A value axis on its values' own ends now ends on a tick below zero too.
  
  Values all below zero, from −20,000 to −5,001, in a plot with room for two ticks ended at −5,001 above the last tick (−10K): one step more is zero, which the axis left out, and every other tick topped off reaches zero as well. Where the round numbers are too many the axis now keeps the highest of them (−15K, −10K, −5K): its foot is its values' own end, which no tick has to stand on.
  
  The case this was found beside (15,001 to 60,001 drew four ticks where three had room) is already fixed by trying every other tick after the top is added; it is pinned here as a test.

## 0.20.0

### Minor Changes

- 2e66f4d: Changes to charts and tiles you already draw, for a host upgrading: what changes on screen, in the words, or in what is refused.
  
  - Scatter dot sizes: a sized dot's area is now in proportion to its size from zero up to the largest size. Before, the least radius was added to every dot, and sizes past the 95th percentile were drawn as large as it. One very large size now draws the rest smaller, and a price ladder ($49, $199, $999) keeps its steps.
  - Scatter sizes below zero: such a point is now drawn hollow, as a point with no size is. It was drawn at the least radius. Its tooltip says "below zero" beside the size.
  - Scatter summary: points drawn hollow are said apart from points with no value ("Drawn hollow, no Tickets: 2 points"; "Drawn hollow, Tickets below zero: Acme, −5"). It said "No value: 2 points with no size".
  - Value axes with room for few steps keep to that room where an axis ending on a tick fits: 15,001 and 60,001 with room for two steps read 40,000 and 80,000. Four ticks were drawn.
  - Tiny shares: a share above zero and under a hundredth of a percent reads "<0.01%" in a funnel and a histogram. It was written by its first figures ("0.0003%") or with a power of ten.
  - Near-whole shares: a share under the whole is never written as the whole. It reads "99.6%", or ">99.99%" within a hundredth of a percent of it. A funnel's rate a hair under 100% reads so, with its arrow, where it read "100% continue". A stat's change does too: "Down 99.96%", where it said "Down 100%".
  - A funnel's rates and shares of the first step are worked out from the digits a reader reads, as every share is: $4.02 after $10.72 reads "38% continue", as 9 after 24 does. It read 37%, from a quotient of floats a hair under 37.5%.
  - A line, area, column, small-multiples or stat chart's table, or a histogram's values, changed in place and drawn again is read again. It was drawn as it was when first drawn (a histogram said "7 values" over the bins of the first 4).
  - Time-chart summaries end their series' courses "…; and 3 more". They said "…; 3 more series".
  - The "Not shown" line sets each name apart in Unicode isolates (U+2068 to U+2069), so a name read right to left keeps the count after it. A snapshot of the scene's text or the SVG changes; the picture does not.
  - With no room for even one name, the "Not shown" line says how many it left out ("14 not drawn", the new optional word `notDrawn`). It cut the first name short ("Not sh…"); it still does in a width too narrow for the count.
  - The muted line a chart that draws nothing writes where it would be ("Too small to draw", "No rows") is whole or not drawn. It was cut ("Too sm…").
  - A hollow dot (a period still running at a line's end, a dumbbell's earlier value, a scatter point with no size, a ring in a legend) is drawn inside the edge of a full dot of its radius, with a thinner stroke on a small dot so it keeps its hole. Its stroke lay outside that edge, so a ring looked larger than a full dot.
  - Heat grids with a `slot` past the first shade their deepest cells as deep as their colour still carries the numbers, and as their negative colour does too where a cell is below zero. Every place but the first stopped at the lightest of the six.
  - Now refused with a `ChartInputError` at their path: a row's or a step's `text` that is not text (a bar, dumbbell, funnel, waterfall or grid chart), a scatter point's `group` that is not text, and a measure's `exact` that is not a function.
  - `<Chart noPlot>` shows over a picture that draws nothing past its header, under the chart's title too. It showed only over a picture with no marks at all.
  - With no `noValue` given, `<Chart>`'s live region says a value a stop lacks as "no value" (`words.unvalued`: "Paused no value"). It said the column's name alone.
  - When a key chooses another value within a stop (Up and Down over time, Left and Right on a dumbbell's row), `<Chart>`'s live region says the stop's name with it ("Feb, Tasks 4"). It said the value alone ("Tasks 4"), with no mark named.
  - A currency's places are read from Intl once a locale's writer, not once a value written: a table or a chart of thousands of amounts writes them a third to a half faster. Every value is written as it was.
  - A reader's table with no `caption` is named by the summary's first sentence ("Bar chart of Revenue, 2 rows"). It had no name.
  - On a page themed by the charts' `THEMES` alone, with no `--dd-accent`, a chart's focus ring is the palette's first colour. It drew none.
  - `renderSvg(scene, { theme })` paints the theme's surface behind the picture, so a picture that stands alone reads on any page: `THEMES.dark`'s near-white words on a white email were all but unreadable. It painted nothing behind it. Without a theme, nothing changes: the page's own surface shows through.
  - A tile whose renderer throws says "This tile could not be drawn." (a new message, `messages.tileFailed`) in the tile's own error state, the one a refused query shows, and every other tile and the dashboard go on; the error itself goes to the new `onError` and to the console, never to the viewer; it tries again when its answer, its widget or the renderers change. It took the whole dashboard down (in Vue, the whole `<Dashboard>` said it could not be loaded). The widget builder's preview does the same. `DashboardsProvider` takes an `onError`, told in one object (`TileError`) what threw, the widget's `widgetId` and `kind` (`"preview"` in the builder), and React's `componentStack`; Vue's `@error` hears it as `(error, tile)`, the tile's `widgetId`, `kind` and `componentStack` second.
  - A chart's refusal of where it is drawn is named at `env`: `env.width`, `env.height`, `env.measure` ("Expected a function that measures text, such as tableMeasure."). It was named `width`, `height` and `measure`, the last the same name as a missing `options.measure`, which now says "Expected a measure, such as measure("Sessions")." where it said "Expected an object.".
  - A number where text belongs (a label, a key, a link's end, a long row's row) is refused with the fix: "Expected text. Convert a number with String() before drawing.". It said "Expected text.".
  - A row's name that is null where text belongs, as a query's NULL group is, is refused with the fix: "Expected text, not null. Give the group a name, for example with ?? "None".". It said "Expected text.".
- 2e66f4d: The charts entry draws five more kinds. Each has a picture, an options table and a list of what it does when things do not fit, in the docs' section [Parts, stacks, treemaps, flows and swarms](https://github.com/derive-to/dashboards/blob/main/docs/react.md#parts-stacks-treemaps-flows-and-swarms); the package's `llms.txt` names each kind and its options too.
  
  - `partsChart` draws the parts of one whole as one bar cut into labelled segments, where another library would draw a pie.
  - `stackChart` draws bars by category split into the same parts: stacked, as shares, or side by side. `stackOf(rows)` makes its data from long rows of row, part and value.
  - `treemapChart` draws the parts of one whole as cells whose areas are their shares, for a whole of many parts.
  - `flowChart` draws where a quantity goes, stage by stage, as bars joined by ribbons.
  - `swarmChart` draws every point of a spread as its own dot along one axis, a row per group, sized when given a `size` measure.
  
  What the five share:
  
  - They take driver rows as they come: decimal text and null.
  - A missing value is never drawn as zero. What is not drawn is named by why, under the plot and in the summary.
  - A chart with data and no room writes "Too small to draw", whole or not at all.
  - The line under the plot is never cut, and counts the rest of a reason only after a name. With no room for one name a reason, a treemap or a flow gives it a second line where the plot has room (a treemap only where that costs no part its cell), else it says one count ("5 not drawn").
  - The parts chart, the stack and the flow draw no colour they cannot name on screen. A parts chart or a stack that cannot is too small to draw; a flow gives the colour up instead (its branches first, then an outcome's or Other's grey, for its own colour) and is drawn.
  - What sorts by value breaks ties by key, so the same rows in any order draw the same picture.
  - A measure that does not add up (`measure(label, { additive: false })`, an average or a rate) is drawn side by side in a stack, and draws no part or path in a parts chart, a treemap or a flow.
  - Shares are worked out exactly from the digits a reader reads. A total with any value given as decimal text is added exactly, a host's number beside it by its shortest digits.
  - Twins are refused with a `ChartInputError` that names both.
  - A key their data does not take (in the data object, a row, a part, a link, a node or a point) is refused at its path, with the key it most likely meant, as an unknown option key is: `nodes[0].name: Unknown key "name". The keys here are key, label, tone.`, `node: … Did you mean "nodes"?`. The older kinds pass over such a key, as before.
  - Long rows handed to `stackChart` are refused naming the shape it takes and `stackOf(rows)`; a list handed to `flowChart` names `{ links, nodes? }`.
  - A palette place (`slot`, and a part's own) is a whole number from 0 to 5: text, a fraction or a place past the palette is refused, naming the range, where the older kinds go round the palette.
  - A list changed in place and drawn again is read again, never drawn as it was; a resize reads it only to see that, once a draw.
  - What hangs on the width (a swarm's handfuls) is kept for the last width only, so a list resized across many widths keeps one width's worth. A crowded swarm's resize starts its search for how many points a dot holds from the last width's count.
  - A row of the reader's table for what has no mark (`scene.hover.unseen`) writes its value when it is first read, so a treemap of thousands too small to draw writes none of them to draw its cells.
  - A swarm names its points with no value in its summary ("No value: Cedar, Birch, and 3 more") and lists each in the reader's table. The line under its axis (its key to the sizes, how many points a dot stands for) is written whole, or in shorter words ("10 per dot", the word `swarm.perDotShort`), or not at all; never cut.
  
  A renderer of your own draws them from a tile's answer, with readers from `derive-dashboards/charts-react`:
  
  - `answerRows` reads an answer for a parts chart or a treemap; `answerStack`, `answerFlow` and `answerSwarm` read one for the other three kinds.
  - `answerRows` draws one value a category: of several, the first, or the one `value` names by its column's id (`value: "m2"`). It names the values it did not draw in `unused` (each column's `id` and `label`), so a host can say them under the chart.
  - `answerFlow`'s nodes are always named (`AnswerNode`, its `label` a string), so a tone looked up by name type-checks under `strict`.
  - Each gives the kind's data, its measure (`measureOf(column, format)`), and `rowAt(stop, item)`: the answer's row behind a mark, for drill. `answerSwarm` also gives `keyAt(row)`, the key of the point a row of the answer is, for `focus`.
  - A decimal the answer gives as text reaches the chart as its own digits, so a total past what a float holds says what its parts say.
  - A category of a parts chart and a part of a stack take their palette place from the dashboard's book, so a value wears one colour on every tile.
  - Each refuses alike, with a `ChartInputError` that names what is missing and what there is: a missing answer, a missing column, an answer of another shape (`answerRows` too, which gives rows for an answer of no rows), two rows for one pair of a stack or one path of a flow, and a locale that is none ("en_US"), as `measure` refuses it. `checkLocale` from `derive-dashboards/charts` is that check.
  - `derive-dashboards/react` exports `splitKey`, `splitSlot`, `valueColumns` and `isValue`, so a chart kit of your own can ask the book for a value's place and read the values `toSeries` draws.
  - Two rows of an answer for one pair are refused in the chart's own words ("Expected one value for each row and part; answer.rows[0] already gives …"), by the one rule `derive-dashboards/charts` checks long rows and links with (`refuseTwins`, `byPair`, and the words `STACK_PAIRS` and `FLOW_LINKS`).
  - `derive-dashboards/core` adds `alignedUnits` and `addDecimalTexts`: decimal texts lined up at one scale, and added exactly, with no decimal library. The charts, the readers and the tables add and compare decimal text through them.
  
  `HoverStop` may now carry a `band`, `boxes`, an `outline`, a radius `r`, a `mark` (the box of the one mark of area it stands for), `applies` (the table's columns that apply to it), and `reasons` (why it has no value in a column that does not apply, as its table cell says it: a flow's start has "no source"). A `HoverItem` may say it `describes` its stop (a swarm point's group): it is read with the stop and is a column of the table, but no key or click chooses it. A pointer inside a stop's band finds that stop first. A lit mark of area (a cell, a segment, a node, a ribbon) is ringed in ink with the surface beside it, at least 4.5:1 from its unlit self in either theme. The new words are in `Words`, each optional in a table written before them.
  
  Changes to charts you already draw have their own entry.

## 0.19.0

### Minor Changes

- 82f6afa: Nine fixes from a pass over a customer's dashboards on 0.17.0: what a drill's tabs and parts say, what a heatmap marks, and what a chart with no data draws.
  
  - **The rows tab of a count with a condition.** A drill of "Times picked 1,431" named its rows by the source's noun: "Times it was offered 1,431", which says every offer was a pick. A count with a condition of its own (`where`) counts some of the source's rows, so its rows are named by its own label. The summary says so with `conditional`.
  - **Explanation writes each part as its column does.** A rate read "0.33" there and "32.7%" in the header. Each part now carries its `column`.
  - **A heatmap's columns are in their own order** where the field is a number or a time. They came in the order the answer first met their values: 25, 30, … 50, then 10, 15, 20 for discounts offered only at twelve months.
  - **An empty heatmap cell is a hairline box**, not a dark one. Thirty of them stood as strong as the outline of the best cell.
  - **The best cell is outlined only where the legend says what the outline is.** A narrow tile kept the outline and dropped the "Highest" key. `gridChart` takes `best: false` to leave both out.
  - **In a heatmap's drill the clicked cell is the only one marked.** It is drawn round, and the best cell's outline and its key give way to it. It was a shade stronger than its neighbours, beside an outline on another cell.
  - **A chart over time with nothing but zeros of a count or a sum says "No data for this range"**, as every other tile does. A query that fills empty periods (`fill: "zero"`) answered an account with no data with a line along zero on an axis from 0 to 1. A rate of zero is still drawn: its periods had rows.
  - **A change too small for its places keeps its places.** In a column of +0.47, +0.40 and −0.55, a change of −0.0036 was written by its first figures and read as the largest. It is "−0.00" now, with the way it went. Any other number that small is still written by its first figures.
  - **A number tile's drill holds the details alone**, growing out of the tile: the tile drawn again was one number at the top of an empty column. The tile's title is said once, as the heading, there and on a phone's sheet.
  - Also: the small chart in the drill's header no longer runs out of the panel when its last period has a long name.
  - The answers' contract changes with the two new fields (`dd-contract`): the server and the page are upgraded together, as for any release that changes an answer.
  - Not in this change: small multiples as an option on line, area and bar, and one menu for a tile's Rows and CSV on a phone.

## 0.18.0

### Minor Changes

- f26f90d: The drill's modal marks the row of a drill opened from a link, steps along the marks beside it, and takes a width from the host.
  
  - A drill opened from a link (Share, a reload, Back to another row's) marked no value in the modal's tile: no click on the page said which mark it was of. Its tile now marks the row the drill's first step names, the one row with the step's values in the step's fields. Where no one row is so named (a step of Other or a search, a value the tile shows under another name, two rows alike) it still marks none: no mark is better than the wrong one.
  - While the step shown is a mark of the tile, the header counts the marks beside it ("2 of 8") beside its field, with a button to the one before and the one after. The arrow keys do the same from anywhere in the panel that has no use of its own for them (a field, the tabs). They follow the order the tile reads its marks in, keep the view that is open, and are one step of history: Back leaves the drill. A renderer of your own that draws its marks in another order than `answer.rows` says so with `drill.order?.(marks)`; the chart tiles do, from the scene `<Chart onScene>` now gives.
  - `--dd-drill-panel` sets a width again: how wide the details beside the tile are, in any length. They are that wide wherever the window has the room. It set the drawer's width before 0.16.0 and nothing since.
  - New words, all optional: `drillBesideAt(at, count)`, `drillBesidePrevious` and `drillBesideNext`. Until a host translates them the header says "2 of 8", "Previous" and "Next".
  - Not built: stepping between the rows of a deeper step. The count is of the tile's marks, so it shows at the drill's first step only.

## 0.17.0

### Minor Changes

- cf82278: The drill's modal marks the one value that was clicked, in more charts, and has Share in its head.
  
  - Where one place on a chart holds several values (a stack's parts, a group's columns), only the part that was clicked keeps its strength in the modal's tile; the parts beside it fade back with the rest. It was the whole column. Along lines that cross a period, only the clicked line's point is lit. `<Chart held>` does this on its own; `heldNodes(scene, stop, items)` takes the stop's held values as a third argument for a renderer that draws its own.
  - The Recharts tiles mark the value too: a bar tile fades back every bar but the one the drill started from, and a line tile keeps a dot on its point. They marked none.
  - The modal's head has Share. The dashboard's own Share is behind the modal while a drill is open, where nothing can be pressed, and the link it copies is the one with the drill in it; the modal's copies the same link. It is left out wherever the dashboard's is (a dashboard not yet published). Where the clipboard is refused, the link to copy by hand opens there, and Escape closes that alone.
  - Still a known gap: a drill opened from a link marks no value in the modal's tile.

## 0.16.0

### Minor Changes

- 6e0e2e4: A dashboard's drill grows out of the tile that was clicked, and says what it is of.
  
  - The drill is a modal that opens from the tile: the tile lifts off the page and the modal grows from where it stood, with the tile at its left, drawn as it was, and what is behind the mark beside it. Closing sends it back into its place. A tile that leaves the details room rides in at its own width, so nothing of it changes size on the way; a wider one (a full-width table) is drawn narrower. It was a drawer that slid over the dashboard from the right, often over the tile that was clicked. With no tile in the window (scrolled away, on another tab) the modal rises where it rests, and with none beside it the panel's head says which tile the drill is of. On a phone the drill is as it was: a sheet with the value, then the whole screen. A reader who asks for less motion gets none.
  - The mark the drill opened from is the one at full strength in the modal's tile: a chart's other bars or columns fade back and its value stays lit as a pointer over it lights it; a table's row is marked. A click on another mark there moves the drill to it. A renderer of your own asks `drill.isOpen?.(row, entry)` (optional in the type, so a `TileDrill` built by hand still fits); `<Chart>` takes `held` to hold a value this way, and the charts package gives `heldNodes(scene, stop)` to a renderer of its own.
  - The panel's header names the step: its field above its value, large, then the value and what it counts. Its share is drawn as the solid part of its whole, with what the whole is under it ("of 3,654 in this chart", "of Canceled"). The steps before it are listed above, each with what it held, each a way back. The tile's title is in the header only where the tile is not in view (a panel placed by a host, or a view that takes the modal's whole width).
  - A Breakdown's rows give the name the row's width, with the value and its share each in a column, the share drawn under them, and the total they add up to at the foot. Rows have a share where they add up to the step's value (a count, a sum: what `addsUp` says of their column); a rate's or an average's rows do not, and are sized against the largest.
  - Breakdown's fields and Over time's grains are buttons, the one drawn pressed. More than eight fields are a menu, as before.
  - The rows' tab is named for what the rows are, with how many: "Sessions 2,114". It is "Records" where the source names no noun.
  - In the dashboard's modal the header shows the step over time at a glance. It is one more read a step, of the view Over time shows, so opening Over time then asks for nothing. It is read once a step, of the step as the server seals it. It stays on every view (beside Over time itself it is a picture, not a button), its place is held while it is read, and whatever comes is drawn in that place, so the header keeps one shape. `useDrill({ trendGlance: true })` asks for it on a surface of your own; `d.glance` is the view and `d.glanceLoading` says it is on its way.
  - Every line of the panel stands on one left edge, the records and the table of a change with it, and a row that opens is washed past that edge on both sides.
  - New words, all optional: `drillOfChart(total)`, `drillOfWhole(whole)`, `drillShareHead` and `drillByShort`. A host that translates the drill's words adds these four; until it does, the header says them in English ("of 3,654 in this chart", "of Canceled", "Share", "By").
  - `useDrill` also gives `summaryAt(steps)`: the summary of an earlier step, where the reader came through it.
  - The dialog's class is `dd-drill-modal` (it was `dd-drill-drawer`), and `--dd-drill-panel` no longer sets a width: the modal sizes itself to the tile and the window.
  - Known gaps, written down in the docs: a drill opened from a link marks no value in the modal's tile; where one place on a chart holds several values (grouped or stacked columns) all of them stay at full strength; the Recharts tiles mark no value; and the dashboard's Share button is under the modal while a drill is open, as it was under the drawer.

### Patch Changes

- a1835fc: A column that stands for several periods is their sum over how many they are, with nothing left over from rounding.
  
  Where a chart has more periods than room, neighbours share a column as tall as their average. That average was worked out a period at a time, and for periods that add up to nothing it often ended a hair to one side: days of −25, 1, 95 and −71 came to 3.6e−15, so a pointer over the column read "3.6E−15" (or "−$1.8E−15") where the average is 0, and the column stood on that side of zero. It is now the sum over the count wherever a float holds the sum, which is exact for whole numbers.

## 0.15.0

### Minor Changes

- 678d6f6: Ids show as the names people know them by, and the drill panel says what it is a share of.
  
  - `shownAs` names a dimension by one a many-to-one join away: `shownAs: "planDetails.name"` shows a plan id as its plan's name, kept in a table of its own. Answers, a filter's value list, a drill's path and its Records name the value; the names are read under the viewer's tenant on both sides of the join, and a query that does not show them never reads the other table. A join that does not exist or reaches many rows is refused with `SHOWN_AS_UNKNOWN`.
  - Records name a field shown as another, as the tile does: an item column carries `labels` for the values on its page.
  - A filter's values are written as stored. They were capitalised, so an id read `Price_1Q3…`.
  - A first step's share writes out the chart's total: "45% of this chart's total of 3,221", not "45% of the total for “Times picked”". A host's own words take `drillShareOfChart(percent, total)`.
  - A Breakdown of the change is a table: each group's value now, before and its change, under the two periods' dates, with a total row. It was a bar per group with "129, was 3, +126" beside it.
  - The drill panel shows the chart title above the selected group's breadcrumb. Long labels wrap, and the whole-chart view shows the title alone.
  - A change of one point is "1 pt".
  - `--dd-primary` and `--dd-on-primary` colour the one action a view asks for (Review and publish, Add widget, Apply). They default to the ink and the tile surface, so a host that set `--dd-bg` to `transparent` no longer gets a primary button with no visible text.

## 0.14.0

### Minor Changes

- d9dab67: Vue 3 apps get the dashboards as Vue components: `derive-dashboards/vue`.
  
  - `DashboardsProvider`, `Dashboard` and `DashboardList` are Vue components with the props of the React components of the same names, held to them by the compiler. A template writes them in kebab case and a callback as a listener: `@view-change`, `@publish`, `@removed`, `@copied`, `@drill`, `@item`, `@open`. The client, `createDashboardsClient`, comes from the same entry.
  - They draw the React dashboards in an element of the Vue page, so everything is there: editing with drag and resize, the widget builder, review and publish, history, filters, drill-in, the package's charts. What React draws is the React page's markup unchanged, inside one element per component that is the Vue page's own (a rule written `.workspace > .dd-list` for a React page names that element here).
  - React is loaded when the first dashboard or list is shown, never with the page: the components add about 5 kB gzipped to a Vite build's first load. `react` and `react-dom` are installed as peers; `vue` is a new optional peer (3.5 or later).
  - A list and a dashboard under one provider share one cache, as in a React app: a dashboard published is fresh in the list beside it.
  - `navigate` on the provider sends the links the library draws through your router (`(href) => router.push(href)`).
  - Until React has drawn, a dashboard shows the same loading skeleton the React one shows, on a server too (Nuxt). If React cannot be loaded, or the provider or a part throws while it is drawn, each component it leaves undrawn says so with Try again, `#loading` and `#error` slots replace either, and the provider's `@error` hears of it. A page left open across a deploy needs a reload, which `@error` is the place for.
  - A tile renderer, a filter bar of your own, `link` and `renderItem` are still React components.
  
  `docs/vue.md` has the vue-router recipe for keeping the view in the address. The Acme sample has its page in Vue at `/vue/`.
  
  Also: `DashboardListProps` is exported from `derive-dashboards/react`.

## 0.13.0

### Minor Changes

- a2fc05f: The widget builder's first minute: what can be made is in sight from the start, and a kind picked draws what its name says.
  
  - The first screen shows the chart kinds over a sketch of the one picked, beside a list of measures as tall as the window. It showed a short list and an empty box, and the kinds only after a measure was picked. A kind may be picked before the measure or after.
  - A new widget starts in the search for its measure, where the keys under it ("↑↓ to move · Enter to add") work. It started in the title, so they did nothing until the search was clicked.
  - Line, Area and Small multiples picked for one value draw it over time at once, at the grain its range reads best at. They drew one flat bar: each needs a time grain, and nothing said so.
  - A kind that still lacks what it draws from says so over the preview and offers it, one press each: a bar or a list of one value, a heatmap short of two fields and a funnel short of steps offer the first fields to group by, and the widget's dates where those would do; a line grouped by a field offers its dates; a funnel drawn over time offers the whole period.
  - Group by, opened with no field yet, is the search for one.
  - On a phone the builder's title has a line of its own: Save was cut off at the screen's edge.
  
  New words in `messages`, each with English: `kindSays`, `kindNeeds(kind, need)`, `moreFields`.

### Patch Changes

- b58a0b4: What opens says so under the pointer.
  
  A headline number, the line under it ("↑ 16% from 4,236 in the 13 weeks before") and the value of a table cell are underlined under the pointer, as a link is, in their own ink. They opened what is behind them already, but only the pointer's shape said so: a headline number looked the same hovered as not. In a table it is the value under the pointer that is underlined, since each value of a row opens its own rows; its bar, its small chart and how it moved are not. A chart says it in its tooltip ("Open details"), as before.
  
  For a theme of your own: a table cell's plain number is now always in a `.dd-table-value` element (it was only in the card layout), so a rule on `.dd-table-value` reaches the wide table too.

## 0.12.1

### Patch Changes

- fb1fe09: A drill's path names a value shown as another by its name: drilling into a sheet's row reads "Outdoor brands", never its id.

## 0.12.0

### Minor Changes

- 29a5e6b: A viewer can switch to their own time zone, for themselves, where the host allows it (`time.viewerZone: true`): their requests carry the zone in `x-dashboards-zone` (`ZONE_HEADER`). The standard view stays one zone for everyone who opens a dashboard: its own, then `time.timezone`, then UTC.

## 0.11.2

### Patch Changes

- 3273fbe: - A tile's CSV writes a dimension shown as another (an id shown as its name) by its name, as the tile shows it.
  - The date control says no "All time" beside a pick such as "Last 7 days": tiles that read every date are not the pick's.

## 0.11.1

### Patch Changes

- d4605fe: A filter's value list says there is more whenever a row was left out, also where a value has two names. The query closure finds a dimension's name field through the one `shownAsMember` rule.

## 0.11.0

### Minor Changes

- 380c1a9: Group and filter by an id, shown by its name. A string dimension may name another it is `shownAs`: rows group and filter by the id, so two rows that share a name never merge, and the name is shown wherever the value is.
  
  - An answer's dimension column carries `labels`, each id's name, read in one query under the same viewer, policy and lock as the answer. `formatCell` and the built-in renderers show them.
  - A filter control on a labelled field lists ids with their names, searches by name, and shows names in its chips; the picks stay ids. `/dashboards/control-values` takes `keys` (read these values back, with their labels) and answers `labels`; `/meta` marks the field `labelled`.
  - A `shownAs` that names no plain string dimension of the source is refused (`SHOWN_AS_UNKNOWN`).
  - `/query/records` takes `order`: page a source's rows by any of its dimensions (the key breaks ties), so a host lists a long page of rows by name or date with a cursor, never an offset.
- 49296cb: A table says more than its numbers, and a heatmap shows its best cell.
  
  A table's widget may ask for four more things in its value columns (`display`):
  
  - `trend`: a small chart of each row's time buckets before its number, columns for a count and a line for a rate. It needs a query over time that also asks for its whole (`time.grain` and `time.whole`); the table then has one row for each group over the whole range, and none for a bucket.
  - `parts`: two values, one a part of the other (accepted, of shown), as one bar: as long as the whole beside the column's largest, with the part filled inside it. The two colours are keyed in the two columns' headers.
  - `dots`: each value as a dot on a scale its column shares, with a tick where the total row stands. For a rate or an average: how each row compares with all of them.
  - `change`: how each value moved against the comparison period, written after it ("↑ 0.9 pts"), in the colour of better or worse where the measure says which is which. It needs `time.compare`.
  
  The builder offers `trend` and `change` only where the query has what they need, and a table over time that ticks its first small chart asks for its whole.
  
  A heatmap outlines the one cell that holds its best value (the highest, or the lowest of a measure that is better lower) and keys it after its legend. A heatmap of few rows draws its cells as tiles, taller and set apart; one of many rows is as it was. For a chart of your own, `Words.best` names the key in your language.
  
  Known gaps: a table's small chart is hidden from a screen reader, and a heatmap by two fields has no totals of its rows and columns.
- 3b1748d: The top of a dashboard says what a reader needs and no more.
  
  - The date control names dates that are counted back from now, before the dates: "Previous 13 weeks", then "Aug 17 to Nov 15". It said the dates alone, so a reader could not tell whether they move with today. Dates need no name before them, so the control's own ("Period") is said to a screen reader only, and a small arrow after the dates says they open a calendar.
  - The Filter button says "Filter". It read "+ Filter +5 F": how many filters wait in its menu, and the key that opens it, are now in its name for a screen reader and its title for a pointer.
  - "Your view · Reset" is "Reset". Its title says whose the picks are ("Only you see these filters"); "From a link" is still written beside it while the picks are a link's.
  - The choice that leaves every widget its own dates is called "Dashboard default" (it was "Each widget's own").
  
  For a bar of your own: `FilterBarProps.period` is the dashboard's dates in words when they are counted back from now, beside `span`. `messages.filterBar.yourView` and `widgetDates` have new English.

### Patch Changes

- ea23912: - A column that averages days too small for a float (0, 0 and −5e−324) stands on the side of zero its average is on.
  - A value axis with room for only its fewest round numbers ends on its top tick: 28,001 to 34,001 reads 30K to 36K, not 30K to 34K with 34,001 above the last line.
- aa6b424: A grid's legend writes the key of its outlined cell ("Highest") only beside the row names, so a narrower grid never shows a key a wider one left out.
- bc03e8b: Names shown for an id follow the same rules as the name field itself.
  
  - A query that reads a dimension `shownAs` another reads that one too: a viewer who may not read the names, or for whom they are sensitive, is refused, on `/query/run` and `/meta/values` alike.
  - An id with two names keeps a name, and no other id loses its own.
  - A filter lists a named field's values in the order of their names, each once.
  - `shownAs` with its own `values` list is refused (`SHOWN_AS_VALUES`).
  - The records body type takes `draft` again.

## 0.10.0

### Minor Changes

- 324d913: A dashboard that is being edited is drawn as the page a reader gets. Pressing Edit used to turn the ruled sheet into dashed cards on rows of one height: a number's tile grew, a table lost its last rows and its total behind a scroll of its own, a list was cut mid-row and a chart was shorter, so an editor arranged a page nobody would read.
  
  - It is the same sheet while editing (or the same cards, with `tiles="cards"`), and every tile is the height a reader sees it at. Nothing on the page moves when Edit is pressed but the edit bar coming in over it.
  - A tile's grip sits in its own margin, so its title does not move, and its Edit and Remove float over the end of its header on hover or focus, as Rows and CSV do when it is read, so a header is as tall edited as read.
  - A drag is measured against the rows as they are drawn, whatever their heights: a tile lands on the row its top is nearest, and a dragged corner ends it on the row whose end it is nearest. While a drag lasts the rows keep the heights they had when it began, so the tiles that make room move no row under the pointer.
  - On a sheet, a mark (New, Edited), a review's highlight, a tile just saved and a tile being dragged are drawn just inside the tile's edge, where a card shows them on its border.
  - A removed tile's place is as tall as the row it is in. It was drawn two grid rows tall, so removing a number made its row jump.
  
  For a renderer of your own: `TileRendererProps.fit` is true while a dashboard is edited too. A theme of your own that styled `.dd-dashboard[data-editing="false"]` to reach the sheet or a row's height now finds those rules on `.dd-dashboard` alone.
  
  Known gap: a place the saved layout leaves empty (beside a tile made narrower, or where one was removed) is bare sheet while editing, and a reader sees the tiles beside it widened into it.
- f4287f0: A list's `display.href` must be a path on this site ("/tasks/{id}"). Editors write it, so an off-site, `javascript:` or `data:` link is refused when a document is checked, and one already stored is not drawn.

### Patch Changes

- 324d913: Editing on a phone shows the page. The edit bar, pinned to the bottom of a phone's screen, was still held to its top as it is on a wide page, so it stretched over the whole screen: an editor on a phone saw a blank page with Undo, Done and Review and publish in the middle of it. It is one row at the bottom again. A tile's title has a line of its own there while editing, over its buttons, where five buttons left it a few letters ("Lifetime boosted…").

## 0.9.0

### Minor Changes

- 7659231: Fixes from the 20 Nov audit.
  
  Breaking:
  - `derive-dashboards/core`: `MICROS_PER_DAY` and `Micros` are `bigint`; `bucketLabel` and `formatTextTime` take `bigint` microseconds and `parseTextTime` returns them.
  - `derive-dashboards/core`: `bucketLabels`, `bucketStart`, `nextBucketStart`, `shiftBucket`, `shiftInstant`, `inSpan`, `resolveRange`, `momentMicros`, `MICROS_PER_SECOND`, `MICROS_PER_HOUR`, `comparisonQuery`, `comparisonSpan`, `isZone` and `EXACT_LIMIT` are removed; use `requestInstant(now, quantumSeconds)` for a request's instant and `bucketLabel` for a bucket's label.
  - An exact quotient (an average, a ratio, a calc) rounds a tie half away from zero, as every number on screen does, not half to even.
  - `derive-dashboards/core/conformance`: `timeValue` returns `bigint` microseconds.
  - `derive-dashboards/react`: `TileDrill.compare` is `TileDrill.compareGroups`.
  - `derive-dashboards/core`: `CreateDash` is removed.
  - `derive-dashboards/core/schema`: `positional` is removed.
  - `derive-dashboards/core/schema`: `wireQueryShape` is removed; use `wireQuerySchema`.
  - Unknown keys are refused at every depth, in options, documents and request bodies.
  - A `viewer()` result that is neither a viewer nor `null` is refused as `VIEWER_INVALID`.
  - `derive-dashboards/core/engine`: the drill internals are removed (`KEY_FIELD`, `ROW_COUNT`, `breakdownQuery`, `composeDrill`, `countQuery`, `distinctQuery`, `drillMeasure`, `drillModel`, `drillOwner`, `flagCell`, `formulaParts`, `itemsShape`, `keptPath`, `lineFilter`, `lineScopes`, `lineSemantics`, `measuresOnly`, `offeredMembers`, `parentQuery`, `pathFields`, `population`, `rowSelection`, `scopeSteps`, `scopedLines`, `stepMembers`, `storedCell`, `summaryQuery`, `trendDimension`, `trendQuery` and their types).
  - `derive-dashboards/core/schema`: `keySchema` is removed.
  - `derive-dashboards/core`: `plainDecimalText`, `isInstant`, `INSTANTS`, `readTime`, `readExact`, `parseDate`, `parseNaiveTime`, `offsetSegments`, `resolveNaive`, `startOfDate` and `OffsetSegment` are removed; all but `plainDecimalText`, `isInstant`, `INSTANTS` and `OffsetSegment` stay on `derive-dashboards/core/conformance`, where `startOfDate` and `resolveNaive` return `bigint` microseconds.
  - `derive-dashboards/react`: `formatBucket(label, grain, locale, { timeZone, withYear })` takes an options object as its fourth argument, and names an hour in the zone.
  - `derive-dashboards/core/oracle`: a `data` key that names no source of the model is refused as `QUERY_INVALID`.
  
  Also:
  - One number writer for every kit.
  - Unreadable stored values are counted as `VALUE_UNREAD`, with status `partial`.
  - Typed start-up errors (`StartError`).
  - One mark budget for charts, and chart kinds tree-shake.
  - `derive-dashboards/core/schema`: `viewerSchema`.
  - `derive-dashboards/charts`: `timeBuckets(start, { rows, at, series })` makes the whole `TimeTable` from your own rows.
  - Documents may leave out `specVersion`, `tabs`, `controls` and `scope`; a widget on no tab is placed by its kind (a number 3x2, others 6x4).
  - `derive-dashboards/charts`: a currency that is no ISO 4217 code and a locale that is not one are refused with `ChartInputError`.
  - React tables name an hour bucket in the dashboard's zone, as the chart tiles do.
  - `derive-dashboards/react`: `<DashboardsProvider tiles>` takes tile answers read on the server, drawn in its HTML and hydrated with no refetch; a measure over an `elapsed` reads as a duration (`durationUnits`, chart `Measure.units`, `Scene.wants`, `Words.against`).
- ca4ec7e: A change against the period before can be drawn for the better or the worse. A number tile's arrow and size were always in ink, and a table's column of changes in the cell's ink, since nothing said whether more of a measure is good: more revenue is, more churn is not. A measure now takes `better: "higher"` or `better: "lower"` in the model, and a query's calc takes the same `better`, read from the calc alone (a formula can turn the sign around); a query's measure entry does not, its measure's is the model's. An answer's column carries it as `better`. Where it is said, a number tile's arrow and size are marked `data-better="true"` or `"false"` and drawn in `--dd-good` or `--dd-danger`, the arrow's `title` says "better" or "worse", and the mark's spoken name says it too ("Sales up 14% (+462, better) from 3,189"); a table's cell of a change is marked and coloured by its own sign, with the word for a screen reader after the value. Nothing is coloured unless the model or the query says which way is better. Any other value of `better` is refused by the model check (`MODEL_SHAPE`) and the query schema.
  
  Two words are new, `messages.changeBetter` and `messages.changeWorse`, and `changeSaid` receives an optional `better` (`"better"` or `"worse"`), so a translation written before still compiles; it says nothing of better or worse until it reads that field.
- ca4ec7e: The widget builder now sets how a tile looks. Under Options a person picks a number's main and second figure, ticks which of a table's columns draw bars or are shaded, draws its rows closer, writes amounts in full, picks a list row's title, subtitle, avatar, number and link, a bar's mark to read against, an area's shares and small multiples' own scales, and, for every kind, keeps the tile's own dates and says what it shows with no data. A widget opened for editing shows the options it was given and saves them back unchanged. An option that names an entry removed from the query, or that a new kind does not take, is dropped in the same change, so the builder never saves a display the server would refuse, and a line beside the preview says which options were cleared. A host's own display keys are kept as they were. Colours are kept on a kind that takes them and go with a change to one that does not, and a table's comparisons go with a change to any other kind and where the server would refuse them: all of them on a table left with no group or moved to another source, and any by a field the table now groups by. So a widget the builder saves, copied as JSON into a dashboard in code, is one that dashboard starts with.
  
  A list's line under its title is ticked as the tile draws it: left alone, the tile writes every group the row does not show elsewhere, and those boxes are ticked. Unticking them all saves `subtitle: []`, which is a row with nothing under its title.
  
  The Options' words are in `messages`: `optionNames` and `optionHelp` (by option name; give only the ones you translate), `optionAutomatic`, `optionNone`, `nothingToSet` and `optionsCleared(names)`. `messages.keptAside`'s `display` flag now means a display option the builder does not offer for the kind (colours, comparisons, a host's own), where it meant any display at all: English says "its other display settings", and a translation that says "its display settings" should say the same.
  
  For an editor of your own, `derive-dashboards/core` exports the rules the builder reads: `displayOptionsOf(kind)`, `SHARED_OPTIONS`, `namesValues(kind, option)`, `entryNamed(query, name)`, `entriesNamed(query, value)`, `comparisonsByQuery(query, comparisons)` and `refusedDisplayOptions(widget)`, with the types `OptionType`, `DisplayOptionName` and `ByQuery`.
- ca4ec7e: A change is written with its sign whatever it is a change of. A calc that reads the period before is a change, and its rises were given a plus only when it was a percent: a column of changes in points read "2.32" over "−0.72". It now reads "+2.32", an amount "+$340.03", a time "+1.5 min"; no change is "0" with no sign. An axis tick of a change has its sign too (`formatTick`). `signOf(column)` in `derive-dashboards/core` is the rule itself, as the `Intl.NumberFormat` option a writer of your own takes.
- ca4ec7e: A drill crumb over a row of several fields changed shape. It was one text, the fields' values joined on the server ("Discount · HALF_OFF_1M · null"), in `value`. It is now `value: null` with one crumb a field in `parts`, each with its own label and value, one level deep; its `label` joins the fields' labels ("Offer type · Coupon"). The built-in drill panel reads the parts. A breadcrumb of your own over `useDrill().path` that wrote `value` writes "null" for such a step until it reads `parts` where there are any.
- ca4ec7e: Two things in a dashboard's header.
  
  - **The filter bar's keys can be turned off.** F opens the Filter menu and Shift+F removes the last filter, anywhere on the page. A page with keys of its own passes `shortcuts: false`, and the Filter button then shows no key. `<Dashboard>` takes the bar's options as `filterBar` (`<Dashboard filterBar={{ shortcuts: false }} />`), so there is no wrapper to write; a bar of your own in `components.FilterBar` is handed them as props too. The count on that button ("+5") says what it counts, in its title and its name: "5 more filters" (`messages.filterBar.moreFilters`).
  - **Share says "Link copied" without moving the header.** It was a line of text between the buttons, which pushed them along as it came and went. It hangs under the Share button now, over the page, and a press goes through it; on a phone it sits at the foot of the screen, inside the page's gutter. Where the clipboard is refused (an iframe without `clipboard-write`, plain http), Share opens a small panel with the link selected in a read-only field, its start in view, a line saying to copy it (`messages.shareCopyByHand`) and Close; Escape, Close, a press outside or focus moving out of it closes it, and a second press of Share closes it too. On a phone its field is 16px, so the browser does not zoom the page as it takes focus, and Close is 44px tall. The note, the panel and the line that says a dashboard cannot be read again take their shadow from `--dd-pop-shadow`, which a filter's popover follows (`--dd-fb-shadow`): `none` gives a flat skin.
  
  Also: a period of one day reads as that day ("Nov 1"), not "Nov 1 to Nov 1"; and in a table, a group that is a number keeps its column's side when a row has none ("No pause months" sits under the numbers, not across from them).
- ca4ec7e: One filter control can reach the tiles of several sources. A filter narrowed only the tiles whose source had its field, and every other tile said "Not filtered by Plan", even when its own source carried a plan of its own under another name. A control now takes `also`, the same field on other sources: `{ kind: "filter", member: "session.plan", also: ["invoice.plan", "save.plan"], ... }`. A tile is narrowed through the first of `member` and `also` its source can read, and the pick is reported as dropped only where none can be. The control's label, type and listed values are `member`'s.
  
  The names are checked: each must be a field of the model, on a source no other name of the control is on, and hold the same type of value as `member` (a text field read through a join, a bucket and a text expression all hold text), with the new issue code `CONTROL_FIELD` and, for a typo, the field it most likely meant. A measure named as a filter's field is said to be one ("is a measure, and a filter narrows by a dimension"), not called a name the model lacks. A dashboard in code that names a filter field the model does not have now stops the server (`DOCUMENT_INVALID`), as a wrong display option does; before, such a filter silently narrowed nothing. An edit that adds one is refused as `EDIT_REFUSED` with the same issue; a filter edit naming a missing field was refused as `QUERY_REFERENCE` before. With `defineDashboard`, an `also` field holding another type of value than `member` does not compile.
  
  A name the model resolves is now only one it declares: `session.toString`, `session.__proto__` or `constructor.plan` is not a field, a measure or a join of any model, where before a filter control could name one, and `constructor.plan` stopped the server with a raw `TypeError`.
  
  An edit's filter fields are asked of the host's `access.can` together, sixteen at a time at most, each once, where they were asked one after another: a save of a dashboard whose filters name many fields no longer waits for every answer in turn. The edit is still refused for the first field named that the editor may not read. An edit with a mistyped field asks the host only about the few members its refusal could name (the five fields nearest the typo, or the name itself when it is a measure; `controlFieldOffers`), never about every member of the model.
- ca4ec7e: **A changed default.** A dashboard whose viewers pick days to come (renewals, bookings, what is planned) passes `filterBar={{ futureDays: true }}` to keep them: `<Dashboard filterBar={{ futureDays: true }} />`.
  
  The date control's calendar no longer lets a viewer pick a day after today. A range that ran into next month drew charts that looked broken, with nothing after today's bar. Days to come are dimmed, the arrow keys stop at today, and "Next month" is off while this month is shown. Today is the dashboard's own, in the zone its days are read in. A dashboard of what is planned passes `futureDays: true` to the filter bar (`(props) => <FilterBar {...props} futureDays />`). The registry's shadcn bar already kept days to come off; it now takes `futureDays` too and reads today in the dashboard's zone (`npx derive-dashboards add filter-bar --overwrite` brings a copy up to date).
- ca4ec7e: Mount the server on Express or plain `node:http` with `nodeHandler` from `derive-dashboards/node`: `app.use("/api/dashboards", nodeHandler(dashboards))`, or `createServer(nodeHandler(dashboards))`. It builds the fetch `Request` from the Node request (the full URL, every header, and the body whether it is still a stream or `express.json()` has already parsed it onto `req.body`), writes the `Response` back with every header kept (each `set-cookie` its own), and streams the body as it is made, so the tiles endpoint arrives a tile at a time and a slow client is never buffered for. When the viewer leaves, the request's signal aborts and the queries stop. An error before anything is sent goes to Express's `next`, or answers 500 and reaches `onError` without one; a failure partway cuts the connection rather than send an answer that looks whole. `x-forwarded-proto` and `x-forwarded-host` are read only with `{ trustProxy: true }`, for a proxy you run. An error that goes out before any byte carries none of the headers the handler's answer had set, and keeps the ones the app's own middleware set before the mount (its request id, its CORS header). `nodeHandler` takes what `deriveDashboards` returned or its `handler`, and refuses anything else as the mount is made, where a wrong argument failed every request with a bare 500. A request target sent in absolute form (`GET http://host/path`) is read by its path, the origin still the Host header's. A body another parser read is written out as JSON only when the request said it was JSON: a form read by `express.urlencoded()` is refused with `BODY_INVALID`, as it is on plain `node:http`. `nodeRequest(request)`, from the same entry, is the Node request a fetch `Request` was built from, so a `viewer` reads who the app's own middleware signed in (`req.user`) instead of checking the session again.
- ca4ec7e: A number tile says how its number moved against the period before as a reader takes it in. It read "+462 from 3,189", in grey. It now reads "↑ 14% from 3,189 in the 13 weeks before": an arrow (and "up" or "down" for a screen reader), the change as a share of where the number was, what it was, and the period's length when that is the period just before the answer's own. A rate's change is in points ("↑ 2.2 pts from 41.8%"), never a percent of a percent. A number tile's rate, and what it was, keep a tenth of a point from ten percent up ("25.2%", where a table's cell reads "25%"): written whole, a tile read "25%" over "down 0.5 pts from 25%". `formatHeadline` writes a rate so too. From nothing, from less than nothing, and where the share is under a twentieth of a percent or a hundredfold and more, the change is said as the amount ("↑ 17 from 0"). The change as it is, is the line's `title` and is in the mark's spoken name ("Revenue up 14% (+462) from 3,189"): an exact amount's with every digit it holds ("+1.23456789" where a cell would write 1.23), money with its cents.
  
  A rate's change is written to a tenth of a point, a smaller move to a hundredth ("↑ 0.01 pts"), and one smaller than that as "↑ less than 0.01 pts", never as "0 pts"; its change as it is, is in points too ("+2.2345 pts" where the line says 2.2). Two floats' change is written by the digits each is written in, rounded to the twelve figures a float keeps, so 0.440000001 less 0.44 is 0.0000001 pts and never a float's 9.99999971718E−8, and 0.30000000000000004 less 0.1 is 0.2; a rate's move is rounded by those digits too, so half a tenth of a point is a tenth whatever rate it moved from. A column of floats is held to twelve figures though its values be whole numbers. A rate whose move no float holds gets no arrow, where it read as an infinite percent. What the number was is written as the headline over it is, so "$27,001" no longer stands over "from $26,999.99"; and where the number did not move, the mark's name sets the measure off ("Revenue: No change from 3,189"). Two floats that differ only past their twelfth figure did not move. A value that is no number (NaN, an infinity) gets no arrow: the line says only what the value was. The period is named only when it is the one just before, the answer's own period moved back a whole number of days: it ends where the answer's starts, or as far short of there as an answer that runs to now is short of whole days. A period of another length is not named (four days before a single day, 91 days before 92), and only a month, of 28 to 31 days, may differ from the month before it, by up to three days. A number a custom source sent as text is read as the headline reads it, so its change is no longer lost.
  
  The line's words changed: `messages.beforeChange` and `beforeSame` are gone. `changeSeen`, `changeSaid` and `changeNone` are whole sentences, so a language can put what a number moved from before how far; `changeUp`, `changeDown`, `changePoints` and `changeUnder` are the words inside them. A host that translated `beforeChange` translates those.
- ca4ec7e: A number over time now shows its trend beside it. With the chart kit's renderers, a number tile whose query has a time grain draws the value it shows large, period by period, in a small box at the right of the number: columns for a count, a line ending in a dot for a rate, with the period still running drawn lighter or dotted. It has no axis or words of its own; each column or point has a tooltip, is reached by the arrow keys, and opens its rows. Without a time grain the tile is the plain number. A number widget takes `display.colors`, a colour for its measure by its label, which the trend is drawn in, so a number can wear the colour its measure has in the chart beside it. The chart alone is `courseChart`, exported from `derive-dashboards/charts`.
- ca4ec7e: A number over time shows the whole range, not its first bucket. A number tile whose query had a grain showed its first week as its headline, since a query by week has no total row. A query can now ask for its whole beside its buckets (`time: { grain, whole: true }`), and the widget builder asks for it on a number with a grain. The tile reads its large value, its second figure, its change and the line under it from that whole, and the large value and the line open the whole's rows. `NumberTile` takes a `course`, a small trend it lays beside the figures (under them in a narrow tile), and `headlineColumn` says which column of the rows by bucket that trend should draw. A tile's CSV writes the whole's rows after the rows by bucket, marked as the total.
- ca4ec7e: A query with a time grain can ask for its whole: `time: { ..., grain: "week", whole: true }`. The answer then carries, beside its rows by week, `whole.rows`: the answer of the same query without its grain, over the same range, read in the same database session, so each group's number over the whole range (a headline beside its weeks) comes from the database and from one snapshot, never from adding or averaging buckets, which is wrong for a rate or a distinct count. Its rows are in the answer's columns without the time column (`wholeAnswer(answer)` gives both), groups first, then Other, then totals, marked as rows are. With a comparison, `compare.whole.rows` is the comparison period's whole, cut to the groups the whole has. The whole stays complete when the row cap cuts the rows by week (the answer still says `truncated`), the receipt's `rowsReturned` counts its groups too, and a whole row drills (`drill.whole`, `drill.previousWhole`) into its group over the range. `time.whole` without a grain is refused with `QUERY_INVALID`, and a server from an earlier release refuses the field, so do not roll a server back after saving a document that uses it. The answer's shape changed (`CONTRACT_VERSION`), so pages and servers must be the same release, as for any change to an answer.
- ca4ec7e: A viewer whose session ended is told so, also where the sign-in layer redirects instead of answering 401. Most sign-in layers send a signed-out request to a sign-in page, which the browser follows, so the client got that page back: a 200 of HTML with no `dd-contract` header. It was read as a proxy stripping the header (`CONTRACT_MISMATCH`), or, with `schemas`, as an answer that did not parse, and the viewer was offered a "Try again" that could never pass. The client now asks with `redirect: "manual"`, so a sign-in page on another origin (Okta, Auth0, Cloudflare Access, Google IAP, oauth2-proxy) no longer fails CORS and reads as "Can't reach the server". A redirect is followed once, to see whose answer is behind it; a host's own `fetch` gets the same two calls. An answer with no `dd-contract` header that was redirected, a redirect the browser would not let the page follow and read, or the handler's own 401 (its host's `viewer` having found no one) is read as a viewer signed out: a redirect is a `NO_HANDLER` failure with status 401, like a sign-in layer's own 401: the page says "Your session may have ended. Sign in again, then reload." wherever it does for a 401, and the console says which request was redirected, and to where when the browser says. A handler's answer behind a redirect that keeps the method (a 307 or 308, or any redirect of a GET, such as a trailing slash) carries the header and is read as before. A 301, 302 or 303 in front of a POST turns it into a GET, which the handler refuses with its own 404; that is now a `NO_HANDLER` failure with status 404, so the page says it is not set up, and the console names the path asked, where the request ended, the handler's own words, and the fix: set `baseURL` to where the handler answers, or redirect with 307 or 308. A web page answered with an error status (a proxy's 503 page) keeps its status and its retry advice, also where a redirect led to it: only a redirect nobody could follow, or one that led to an answer of success, reads as a sign-in page. A request that was stopped stays stopped, and one that never arrived still says "Can't reach the server".
  
  A dashboard already shown that cannot be read again because a sign-in layer turned the viewer away no longer says "Can't reach the server … it updates when the connection is back". It says "Your session may have ended. Showing what was last loaded; sign in again, then reload to update it." (`messages.dashboardSignedOutShown`). It says so too when only the tiles were turned away, as after a pick once the session ended. A tile that still shows its answer to the filters picked before says "Not updated for these filters. Sign in again to see it." (`messages.tileNotUpdated`) above its answer, so it is not taken for the answer to the new pick; its headline number and its chart's shapes are dimmed, its text never is, and each of its marks is described by that note for a screen reader. The dashboard's line saying the session may have ended sits after the tiles, held at the foot of the view, so it moves nothing above it. Neither the dashboard nor its turned-away tiles are asked for again on a timer any more, even while the timer asks again for other tiles the network failed; they are asked again when the viewer comes back to the page, comes back online, or presses a tile's "Try again".
  
  `createDashboardsClient` takes `onSignedOut`, called when a request finds the viewer signed out: the handler's own 401, or something in front of the handler turning them away (each case above that reads as a 401 `NO_HANDLER`, and a sign-in layer's 403). Once, until a request is answered again, and never for a stopped request or the handler's own 403. `createDashboardsClient({ onSignedOut: () => location.assign("/sign-in") })` sends a signed-out viewer to sign in; a host's own `fetch` cannot, since it never sees a sign-in layer's redirect as a 401. The handler's own 401 on the tiles reads as signed out everywhere the page says so: the tiles say they are not updated under the banner, and are not asked for again on a timer, where they kept the old numbers under the new pick with no word.
  
  A web page answered with success that no redirect led to is no sign-in page: it is most often the app's own page, which a single-page app sends for every path nothing is mounted at. It is a `NO_HANDLER` failure with status 404, the page says it is not set up, and `onSignedOut` is not called, where sending the viewer to sign in would loop. A 413 with no handler behind it is said as a body too large for something in front of the handler (a body parser's limit), not as a handler that is not mounted. Where a redirect led to the handler's own answer on the same site, the client asks there directly from then on: one request a call, where asking, meeting the redirect and following it took three.
  
  A filter's list of values that found the viewer signed out says "Sign in again to load the values." (`messages.filterBar.valuesSignedOut`) with no Retry, which could never pass, and an empty list says "No values" (`noValues`) where nothing was typed, not that nothing matches “”. `useControlValues` answers `signedOut` beside `failed`. A tile not updated no longer says which filters did not reach it.
- ca4ec7e: A table's column of large amounts is written in whole units, as a headline is. A dashboard read "$1,491,464" in its headline and "$1,491,463.97" in the total of the table under it, with cents on every six-figure sum. A column of amounts or plain numbers is now set in whole units when every value in it is a thousand or more (or nothing): "$821,016". The value in full is the cell's `title` once the pointer is over it, and a CSV keeps every digit. A column with any smaller amount is left as it was: no amount in it is rounded. `display.full: true` on a table writes every column in full, as it does for a number tile.
- ca4ec7e: Editors can now add, rename, move and remove tabs in the page. While editing, the tab strip
  shows even for one tab, with Add tab after the last one. Double-click a tab's name to rename it,
  or open the small menu beside it to rename it, move it left or right, or remove it. Removing
  asks first and says how many tiles go with the tab, and the only tab cannot be removed. Every
  change is a draft edit, so Undo, Redo and the review list cover it. A name another tab already has is refused as an empty one is, whatever its capitals and however its accented letters are written, the selected tab is the strip's one Tab stop with the arrow keys, Home and End moving between tabs, and screen readers hear the question before a tab is removed; while it is asked, the Remove item reads "Yes, remove".
  
  The strip's words are in `messages`, for a host that translates its UI: `addTab`, `newTab(n)`, `tabName`, `tabNameEmpty`, `tabNameTaken(title)`, `tabOptions(title)`, `renameTab`, `moveTabLeft`, `moveTabRight`, `removeTab`, `removeTabAsk(title, tiles)`, `removeTabYes` and `lastTab`. A tab's name takes at most 500 characters, as the server does: the limit is `TITLE_MOST` in `derive-dashboards/core`, which the dashboard's and a widget's title fields stop at too, and a widget added with a longer title is refused as one renamed to it is. The editor's strip is loaded when editing starts, so a reader's page does not download it.
- ca4ec7e: A tile whose answer to a new pick did not arrive says so. When the request for the filters just picked never reached the server, or the server failed it, the tile kept the numbers of the filters before under the new pick's chip with no word, until the next try (fifteen seconds on) brought the answer. It is now marked as a tile a sign-in layer turned away is: its headline number and its chart's shapes are dimmed, and a note over it says "Not updated for these filters yet. Trying again." (`messages.tileNotUpdatedYet`). The note goes when the answer is in. The note stays until that tile's own answer is in, through a try that has answered other tiles, and the dashboard says how many tiles are not updated once, in a status region a screen reader hears (`messages.tilesNotUpdatedYet(tiles)`).
- ca4ec7e: A tile on a dashboard that is being read is as tall as what it holds. Before, every tile was the height of the rows it was given on the grid: a table or list with more rows than fit scrolled inside its tile, where a pointer with no scrollbar showed nothing was cut, and a funnel, ranked bars or a heatmap with few rows left the rest of its tile empty.
  
  - A table draws its first 12 rows, Other and the total still under them, with a button for the rest where those rows would be, so what is read down the table adds up; once every row is drawn the button folds them back (`messages.showFirstRows`). A list draws its first 12 the same way (it has no Other or total row). A table by more than one field, or over time, keeps the Other and the total of the groups it draws, not of every group. No row scrolls inside the tile; a table too wide for it still scrolls sideways. When the button's last press draws the rest, a keyboard's focus goes to the first row it drew.
  - Ranked bars, a funnel and a heatmap drawn by the charts kit (`CHARTS_RENDERERS`) are as tall as their rows ask, up to `--dd-fit-most` (560px), a new theme variable. The Recharts kit's charts keep the rows their tile was given.
  - A chart over time keeps the rows its tile was given. While editing, every tile is still the box it was given.
  - Tiles side by side still share the grid's rows, so they are as tall as the tallest of them: a short chart beside a long table has bare room under it. Give it a row of its own where that room would be large.
  
  For a renderer of your own: `TileRendererProps.fit` is true while the dashboard is read; spread `fitted(fit)` on your root to be sized by what you draw (it is `data-fit="content"`). `<Chart fit>` sizes a chart of rows by its picture: the kind says the height it asks for as `Scene.natural`, and answers that alone, laying nothing out, when it is asked with `env.sizing`, so a chart with room for its rows is laid out once (one too narrow to draw a row is asked for a height and then laid out to find it has none; a heatmap of more rows than its cells allow at its width asks again once it is measured).
  
  A value axis no longer throws for values a float's least normal step either side of zero.

### Patch Changes

- ca4ec7e: A dashboard whose tiles mostly read every date says "All time", once, where it says its dates. A tab of lifetime figures read "Period: Each widget's own", which says nothing of what is shown. The date control (or the line under the tabs, with no control) now says "All time" when more than half of the tiles that read data cover no range; the tiles that do cover dates of their own still say them under their titles. "Each widget's own" is left for a dashboard whose tiles share nothing. A filter bar of your own is handed the same words as `FilterBarProps.span`: it may now be "All time" (`messages.tileAllTime`) where it was a range of dates or nothing, so show it as text.
- ca4ec7e: A chart of many rows draws quickly again. When ranked bars, a funnel, a dumbbell, a waterfall or a grid has more rows than room, it writes one line naming what it left out ("Not shown: Plan 28, Plan 29, 11 more"). It found how many names fit by measuring the whole line once for every count of names, so the time grew with the square of the rows: a 2,000-row bar chart at 600 by 300 took about 300 ms to lay out, and a 2,000-step funnel the same. It now finds that count by doubling from one name and then halving, measuring a few dozen short lines whatever the number of rows, and the same chart takes about 7 ms (0.9 ms at 200 rows). In the built-in words the line says exactly the words it said before, and so it does in a host's own `notShown` words of the same shape: two names parted by something wider than a digit (", ", " · ", "、"), then the count, written the same way whatever its number. Words that part names by nothing, or that say one left over in other words than many (", another" against ", 14 more not included"), can make a line narrower as it names more; there the line may name fewer than before, and it still fits.
- ca4ec7e: A name in Arabic or Hebrew that a chart cuts to fit keeps its ellipsis at the end it is read to. The ellipsis was set at the far right, where such a name begins, so a cut name read as if its start were missing. The whole name is still the cut one's title.
- ca4ec7e: A dashboard says the dates it is showing in its date control. With nothing picked the control read "Each widget's own" and the dates were a line of small print under the tabs; with a preset picked it read "Last 30 days" and no dates at all. It now reads the dates most tiles cover ("Aug 23 to Nov 20"; "showing Aug 23 to Nov 20" to a screen reader, so they are not taken for a pick), and beside a preset the dates it came to, in quieter type: on a wide screen, and on a phone in the filter row (where the date control is now always the first pill, set or not) and in the sheet. While tiles are still answering a pick of other dates, it says it is waiting where the dates will be ("…", and "loading dates" to a screen reader, `messages.filterBar.datesLoading`), and says dates only once most of the tiles have answered alike: the first tile to answer does not speak for the dashboard. The line under the tabs is drawn only where the bar does not say the dates.
  
  "Most tiles" is now more than half of the tiles that read their data, those that read every date among them: one tile's dates are the dashboard's on a dashboard of one tile (it took two), and two tiles of five no longer speak for a dashboard whose other three read every date.
  
  A bar of your own gets the same text as `FilterBarProps.span`: undefined when the tiles share no dates, null while the answers to another tab or to other dates are on their way. A bar that says it calls `useSaysDates()`, as the built-in bar and the shadcn copy do (so a bar that wraps the built-in one need do nothing); one that does not keeps the line under the tabs, so an older copy of the shadcn bar loses nothing. Run `add filter-bar --overwrite` to get the copy that says the dates.
  
  A tile that reads every date whatever is picked says "All time" (`messages.tileAllTime`) where its dates would be, wherever the dashboard says dates of its own or the viewer has picked some, so a lifetime figure is not taken to cover those dates or to be broken. A tile the viewer may not see says nothing of dates.
- ca4ec7e: A drill's Breakdown of the change writes how each group moved as the line itself is written. A rate's change was the raw difference of two fractions ("7.6%, was 12%, −0.041") and an amount's had lost its currency ("$821.50, was $700, +121.50"). A rate's change is now in points ("−4.1 pts", to a tenth; a smaller move to its first figure, "+0.04 pts"; none at all is "0 pts", with no sign; one that is no number is written as no value) and an amount's is an amount ("+$121.50"), in the rows and in the line over them ("vs 25%, −0.5 pts"). The panel's rate keeps a tenth of a point as the tile's does, with no coarser "value in full" behind it, and the value that was clicked is written the same way, so the panel says a value moved only when it did.
- ca4ec7e: A heatmap now draws a legend under its rows: the least value, a ramp from the palest shade to the
  deepest, the most value and the measure's name, so a grid whose cells are too small for their
  numbers can still be read. A heatmap by two fields names the field across over its column
  names, as it already named the field down over its row names, and in a narrow tile it names
  every column, each name cut to its column, where it named only the first and the last (dates
  over time still do: a date cut short says no date). Its summary now names the lowest
  cell as well as the highest, each where one cell alone reads lowest or highest: among cells
  that read alike none is named, as no chart names a highest among equals. The legend's two
  numbers are written short, as an axis tick is, or in full where short they would read alike
  (1,001 and 1,004 are both "1K"); it is not drawn for a range of one value, or in a tile too
  narrow for its numbers. Where it does not fit beside the row names it starts at the picture's
  edge, under them, so a phone's grid keeps its key. `gridChart` checks `columnTitle` as it checks `rowTitle`. The table a screen reader is given is headed as the picture is: the field down in its corner, the field across over its columns. The legend's ramp has a hairline frame, so its palest step is seen on a dark tile.
- ca4ec7e: A list whose rows end in a time says how long ago each was: "41 min. ago", "3 hr. ago", "3 days ago", in the reader's language, kept up each minute, with the time itself as its `title`. It read "Nov 20, 2026, 9:02 PM", which in a tile a third of the page wide fell to a line of its own under each row. From a week away the date and time are written as before. A brief end (a number, a time ago) now keeps its place at the end of its row in a narrow list. A list that names its `title` and `meta` but no `subtitle` no longer writes under each name what the row already shows: the line is every group not drawn as the row's title, end or avatar.
- ca4ec7e: A table cell with no value in a column that is not the row's name is a dash. A table of offers repeated "No coupon" and "No pause months" down two columns, louder than the few values among them. The words are still the cell's `title` and what a screen reader is told, and a row whose own name is missing still reads "No owner".
- ca4ec7e: On a phone a tile's Rows and CSV are words without a box. There they are on every tile and always in sight, and two boxed buttons a tile were the loudest thing on the page. They are still 36 pixels to tap.
- ca4ec7e: Bars by category drawn by the Recharts kit (`RECHARTS_RENDERERS`) are as tall as their rows ask while a dashboard is read, as the charts kit's ranked bars are: 34px a row, with room for the value axis, up to `--dd-fit-most` (560px). A split's legend is drawn under the picture and adds its own lines to the tile's height, however many its names wrap to, so it never takes the rows' room. Before, they kept the rows their tile was given, so three bars stretched to fill a tall tile and thirty were squeezed into a short one. Past the most a tile grows, the rows are drawn thinner and every name is still written, so a chart of many more rows than about fifteen is hard to read; give it fewer rows (a top N with Other). Bars over time keep the rows their tile was given, and while a dashboard is edited every tile is still the box it was given. Where a split's parts stand side by side (a measure that does not add up), a row is as tall as its bars need, ten pixels a bar past three, so ten side by side are bars of six pixels and not hairlines in a row of 34.
- ca4ec7e: The Recharts kit's tooltip keeps a series' name and its value each in its own direction. A name in Arabic or Hebrew beside a number ran the two together, the number set inside the name. `theme.css` now isolates `.recharts-tooltip-item-name` and `.recharts-tooltip-item-value`.
- ca4ec7e: Small multiples are now as tall as a panel for every series asks, up to the most a tile grows,
  so a phone shows all eight panels of an eight-series chart, two across, where it used to show
  one and a line about the rest. The width alone says how many panels stand across, preferring
  panels wide enough for every name; two stand across down to a tile about 260 pixels wide, while
  each plot keeps its least width. Where a panel's name does not fit beside its value, every
  panel writes its name on a line of its own with the value under it, so names are no longer cut
  to make room for the number; only a name wider than its whole panel is still shortened.
- ca4ec7e: Two things about a table in a narrow tile.
  
  - **A table a little too wide keeps its columns.** It became cards as soon as its columns did not fit a tile under 480px, so a four-column table in a half-width tile on a laptop was a card a row, three times as tall. It is first drawn tighter, still in columns: column names break over lines, words break before they push the numbers out, and bars are shorter. Only when that is not enough does it become cards, or scroll in a wider tile. The table says so as `data-layout="tight"`.
  - **A card's value sits beside its column's name where cells open a drill.** The button that opens a cell took the whole width, so every value fell to the line under its label and a value's bar was lost. The button now holds the label too and lays the line as the cell does: label and value on one line, the bar under them, and the whole line opens the cell.
- ca4ec7e: Fixes for what a viewer saw wrong on a real dashboard.
  
  - **An hour is written as a date and a time.** An hour's bucket was written as the instant it was sent as, `2026-03-11T12:00:00.000000Z`, in a table, a list and a drill's trend. It is now "Mar 11, 2026, 8:00 AM", in the zone the answer's days are cut in, and the hour a clock change repeats says which of the two it is ("1:00 AM EDT", "1:00 AM EST"), however far the clock is set back, from the one namer charts, tables and drills now share (`formatBucket`, given the zone). A renderer's props carry that zone as `timeZone`, and `formatCell(cell, column, props)` writes instants in it too, so a tile and its drill no longer write one time in two zones. With no zone an hour stays as sent: `formatBucket` no longer writes it in the zone of the machine it runs on; a time whose text names no zone is read as UTC, by `formatInstantAt` and `formatInstant` too. Nothing is read in the zone the code happens to run in: a drill's crumb for a time is named by its field until its answer, and so its zone, has come.
  - **A drill into a row of several fields names each field.** Its title was the fields joined on the server, where an empty one read "null": "Discount · HALF_OFF_1M · null". The page now reads "Discount · HALF_OFF_1M · No pause months"; an empty text is named by its field too, and a number, however it was sent, says its field ("Pause months: 1").
  - **The builder's preview draws its chart in the whole card.** The preview's title grew down the card and left the chart a strip at its foot, and a table one row.
  - **A viewer is not shown setup advice.** When something in front of the handler answers with a 401 or a 403 (a session that ended), the page says "Your session may have ended. Sign in again, then reload." (`messages.dashboardSignedOut`). Where nothing is mounted at the path it says "This page is not set up to load it. The browser's console says why." (`messages.dashboardSetup`), with no "Try again" that could never pass. The client's `NO_HANDLER` advice goes to the console, wherever a request fails: loading a dashboard, making one, restoring a version, saving or reviewing a draft, previewing a tile, the tiles' answers, a drill. A tile or a drill a sign-in layer answered for says the session may have ended. A failure that may pass offers "Try again" and says whether waiting helps: "The server is busy. Try again in a moment." (`messages.dashboardBusy`) or "Something went wrong on the server." (`messages.dashboardServerFailed`).
  - **A filter's panel stays on the screen.** It was placed by the size it is drawn at while it scales in, a little smaller than it is, so it ended past the viewport's edge; and by the window's width, which counts a scrollbar that takes room, so it could end under one. Where it does not fit from its chip's left edge it now hangs from the chip's right edge, and where it fits from neither it is kept inside the window.
  - **A drill's large number is a headline.** An amount of a thousand or more is written as a number tile writes it unless told otherwise (`display.full`, which the drill does not read): in whole units for a currency of two decimal places or fewer, with the amount in full a pointer away and in the page for a screen reader.

## 0.8.0

### Minor Changes

- cd3f8b2: A new default look, so a dashboard reads well with no styling of the host's own.
  
  A dashboard that is being read draws its tiles as one ruled sheet: the tiles share hairline rules with no room between, and `--dd-card-shadow` falls under the whole sheet. A place the layout leaves without a tile is bare sheet. `<Dashboard tiles="cards">` keeps each tile a card of its own with room between, as before. Tiles are always cards while editing.
  
  The filter bar sits in the header, at the end of the title's row beside Share and Edit, and moves under the title when there is no room. A host's own `components.FilterBar` is mounted there too, as wide as its content; `docs/filters.md` has the rule that gives it a line of its own. A chip reads as one phrase, its field quiet and its value in ink, with no rules between its parts. Filter and a filter with nothing set are buttons of the same box. The Filter button says its F key quietly beside its name. A long title keeps its words: the filters and buttons move under it before it is cut.
  
  The built-in chart palette is brighter: blue, orange, green, violet, pink and a slate blue, which is deep on the light theme and pale on the dark one. Each colour, and Other's grey, holds 3:1 on the card in both themes, and every pair of them stays apart (a CIE76 ΔE of 10 or more) in normal and simulated colour vision. Earlier each was held to the 4.5:1 of text, though no series colour is used for text.
  
  A stacked area draws each band as a light tint, with every band's upper edge over the tints in the series' own colour, where it drew six near-solid fills. The edge tells one band from the next, and the grid shows through the tint.
  
  A heat grid and a table's heat cells run from a faint tint to a much deeper shade (72% of the hue in a grid with its numbers written, 58% in a table and 62% in the row under the pointer, where both stopped near a third or a half). A grid told to wear another colour of the palette (`slot`) stops at 44%. The ink of a cell's number holds 4.5:1 on the deepest cell of every colour, in both themes.
  
  The neutral colours take a slight cool tint and dark mode a deeper surface. Cards have no shadow by default. Titles, headline numbers and tables have new sizes and weights: a tile's title is 15px, a number's label is quiet above a larger value, the chosen tab is in ink at the weight of the others, and a table's numbers, heat cells among them, are regular weight beside a heavier first column and total row. A row's name keeps room for a few words in a narrow table, and a tile that scrolls shows a thin, quiet bar.
  
  `THEMES` in `derive-dashboards/charts` carries the same colours for charts drawn outside a page.
  
  On a phone a tile's padding is smaller a tile that is not a number is at least four rows tall, so a chart keeps a plot worth reading, and a long dashboard name wraps. The word Loading is no longer dimmed with what it replaces, and every header button has the accent focus ring. A dashboard's title has a tooltip, its name in full. A chart's tile does not scroll, so it is never left scrolled by a hair with an axis cut.
  
  Buttons, filter chips, small boxes and pills take their corners from `--dd-radius` (`--dd-radius-control`, `--dd-radius-small`, `--dd-radius-pill`, each a variable of its own), where they were fixed at 8px, 6px and a full pill. A host that sets `--dd-radius: 0px` gets square controls too. `docs/react.md` has a new section on making a skin from variables alone.
  
  `--dd-font-display`, when a host sets it, is the face of the dashboard's name, a tile's title and a number tile's large value; without it they are set in `--dd-font`. A chart's gridlines are drawn at 60% of the line colour, and a table bar's track is a tint of the bar's own colour, where both were the line colour at full strength: a host's heavy border no longer darkens a plot or a track.
- cd3f8b2: A number tile sets a large value in whole units. An amount or a plain number of a thousand or more is rounded to the unit, so 1,487,340.03 US dollars reads "$1,487,340"; this holds for a measure and for a calc alike. The number's `title` is the value as a table writes it (an amount with cents to two places, a whole amount with none), and what opens its rows is named by the number as it is seen. Values under a thousand, percents and durations are written as before, and so is every other place a number is written: the second figure, the period before, tables, charts and exports.
  
  `display.full: true` on a number widget writes the large value in full whatever its size. `formatHeadline(cell, column, format)` is exported beside `formatCell`, for a tile of your own.
  
  A value a driver sends as its text, in a measure or a calc of numbers, is written as any number of that column is: grouped, with its unit, to the places the column is written in. The text may have a plus before it, or a point with no digit before or after it. It was written as the raw text. A group that is a number (a year, an id) is still written as its text.
  
  Every figure of a number tile writes a negative with a true minus, in the place the locale writes its sign: the large value, the change under it and the second figure. A currency written to three places (a dinar) keeps them, as a headline and everywhere an amount with a fraction is written, where every currency was cut to two.
  
  The large value is sized by its tile's width and its own length (`--dd-chars`, set on it), so a long amount is set smaller, down to 14px, and past that goes onto a second line. It is never cut.
- cd3f8b2: A row that holds only number tiles is as tall as they are. While a dashboard is read on a screen wider than 720px, a row's height comes from its tiles: a tile asks for the rows it was given, whatever is in it, and a number tile asks for the lines it writes (at least 116px). A number beside a taller tile still fills its rows, and tiles keep their fixed rows while editing.
  
  A placed tile carries `--dd-at-rows`, the rows it spans, beside `--dd-at-row`.

### Patch Changes

- d2a328a: A day, week, month, quarter or year bucket starts at the later midnight where a zone's clocks fall back across midnight and so reach it twice (St John's did, at 00:01, until 2011). The day before is then one stretch of 25 hours with the minute after the first midnight in it, and no instant is in two buckets. Before, that hour sat in the day before by its label and in the next day by its bounds.

## 0.7.1

### Patch Changes

- 8f5642a: The English widget builder labels its time grouping “Group dates by” and the ungrouped option “Whole period”. The chart picker and accessible table captions use “Heatmap” and “Small multiples”.
  
  Hosts that translate the builder can continue to override `breakdown`, `allTime`, `kinds.heatmap`, `kinds.multiples`, `chartTable`, and `removedCalcs` through the provider’s `messages`. Update label-based selectors and snapshots that use the old English text.

## 0.7.0

### Minor Changes

- 9c6113e: Refine the shared dashboard theme, table and list layout, chart palette and typography, heat cells, and tooltip spacing. The light dashboard canvas now uses #f7f8fa. Set `--dd-bg: var(--background)` to match the host page. Set `--dd-card-shadow` and `--dd-tooltip-radius` to style the cards and tooltips independently.
  
  The built-in drill opens over the dashboard and keeps the originating chart at its original size. The records summary compares one field across rows, with every column available under All fields. Drill panels name the selected measure, label the active group and date range, and show record counts and sort order above a compact list or table. The trend displays its period and value on hover or keyboard focus.
  
  Large record sets page through 100 records at a time in either layout. Choosing Rows on a phone opens Records directly. Hovering a period updates the trend caption without redrawing the columns. For a PostgreSQL comparison ranked by count with a distinct-customer measure, the database can now compute the named groups, Other and the total in a single statement.
  
  The default English drill labels changed from Items to Records, List to Summary, Table to All fields, and See N to View details. A named measure now reads, for example, `59% of the total for “Accepted”`. An unnamed measure uses “of the tile total”. Hosts with label-based tests can update their selectors. Translations can set `drillMetricTotal`, `drillCompareGroup`, `drillGroupedBy`, `drillRecordPages` and `drillTrendWindow` in the provider’s messages.
  
  Opening a drill reuses the server answer that identifies the selected row. The comparison table pins its group names when scrolling. Long trends keep at most 400 periods on screen, with earlier pages available at the same scale.
- 9c6113e: Table widgets can open grouped comparisons from specific row labels and expand a group by a second field. The built-in drill gives comparisons and full record tables a wide dialog. Clients that call the drill endpoint directly receive a `comparison` view with its measures and totals in `view.answer`. This view omits the single-measure `summary`.
  
  Custom table renderers can open a group with `drill.compare` or create the initial state with `drillFrom(origin, drill, { row, view })`. Hosts can type the configuration with `ComparisonFields<Field>` and `DisplayOf<"table", Field>`. A code-defined dashboard that fails startup validation raises `DashboardDocumentError` with field-level issues.

## 0.6.0

### Minor Changes

- 89ca830: The package's own charts ship, as tiles and as plain functions, with four more kinds of chart.
  
  - **`derive-dashboards/charts-react`**: `CHARTS_RENDERERS`, a chart kit to pass to `<DashboardsProvider renderers>` in place of the Recharts one, with nothing more to install. It draws `line` and `bar`, and four kinds the Recharts kit does not have: `area` (a stacked area, or each band's share of the whole), `multiples` (a small chart per series), `heatmap` (one value by two fields, or by one field over time) and `funnel` (steps in order). Each has a tooltip under the pointer and the keyboard, a table for a screen reader, drill on its values, and a second tap to open on a touch screen. Import `derive-dashboards/charts-react/chart.css` beside the theme (`chart-unlayered.css` beside `theme-unlayered.css`). `Chart` draws one yourself.
  - **`derive-dashboards/charts`**: the charts with no React in them: data in, a picture out as SVG (`lineChart`, `barChart`, `columnChart`, `areaChart`, `multiplesChart`, `gridChart`, `funnelChart` and more, and `renderSvg`).
  - **New display options, typed in `DISPLAY_OPTIONS`.** A bar's `against` names a query entry to read each bar against: a tick on the bar and a line in its tooltip, not a bar of its own. A name the query does not have is refused where a display is checked, as a number's `value` is. An area's `share: true` shows proportions for nonnegative splits with a positive total. Small multiples' `ownScales: true` gives each small chart its own value axis.
  - **The widget builder names the new kinds** ("Area", "Small charts", "Heat grid", "Funnel"), and offers each one the provider can draw.
  
  - **What a tile never does.** An area tile stacks only the parts of one split: separate measures are lines, and shares are read on nonnegative data with a positive total. A funnel's steps are the values read in one unit; over time it draws columns, and where a step is negative or rises, bars, so the number stays in sight. A tile with no value to draw says "No data". A chart's table for a screen reader is captioned by what was drawn.
  - **Long ranges.** With more periods than pixels a line keeps the least and the most of each pixel column, columns share a column as tall as their average, and a heat grid's cells are the average of the periods they hold; each says so.
  - **Browser bundle.** Importing `parseTextTime`, `parseExact` and `formatExact` from `derive-dashboards/core` leaves the calendar and decimal libraries out of the bundle. On a page already using `derive-dashboards/react`, adding the chart renderers cost 64.1 KiB gzip in the release build.
  
  - **Histogram ranges.** A single bin keeps both endpoints in its summary and tooltip when the measure writes them differently, even for adjacent representable numbers. The axis labels both ends when they fit.
  
  `Messages.chartTable` now takes any of the six kinds (`ChartKind`), so a translation that switched on `"line" | "bar"` should name the other four.

### Patch Changes

- 89ca830: An average and a percentile measure can carry a `unit` (`unit: "USD"`), as a sum, a min and a max already could. An average of amounts is an amount: tiles write it "$347.01", where before the model check refused the field and the value read "347.01".
- f6a91dc: A person whose access rule applies but reads a list they hold empty (no websites, no teams yet) now gets empty answers (zeros, empty tables) instead of "You don't have access to this data" on every tile. They still read no rows; no rule that applies, a rule that says `"none"`, or a viewer value they do not have at all stays no access.
- f6a91dc: A filter test with `set` or `notSet` may leave out `values` (it reads none), in a document, a query or a request. A filter that does not fit says what is wrong and where (`all.0: values: ...`, `Needs `values`, `viewer` or `variable`.`, `Expected an object with `all`, ...`) instead of a bare "Invalid input".

## 0.5.1

### Patch Changes

- 02f0478: `derive-dashboards check` names a missing fold function. A dimension with `collation: "ci"` runs `derive_dashboards_fold` in the database; without it `check` passed and every query on that source failed. Now `check` reports `FOLD_FUNCTION_MISSING` on each such dimension, with the fix: run `foldFunctionSql()` once, as a migration, or make the dimension `"binary"`.
- 02f0478: Expose the `dd-contract` header to cross-origin pages (`Access-Control-Expose-Headers`), so a page served from another origin no longer fails with "could not be loaded" when the app's CORS allows it.
- 02f0478: Projects on TypeScript's older `moduleResolution: "node"` (NestJS and most CommonJS backends) resolve the types of every subpath (`derive-dashboards/core`, `/react`, `/mcp`, …) through `typesVersions`. The package check now holds that resolution, so it stays working.
- 02f0478: A row policy that compares a column with the viewer's values (`viewer: "id"`, `viewer: "attributes.teams"`) works on integer and uuid columns. Viewer values are text, so the policy compares the column's text form, code point for code point, the way a tenant column already does: "7" matches 7, and "07" never does. It used to pass `check` and then fail on the first query with `integer = text`. The oracle follows the same rule.
- 02f0478: The React parts run on React 18.2, as well as 18.3 and 19: the peer range is `^18.2.0 || ^19.0.0`, and `doctor` accepts 18.2. They use no API newer than 18.0; the React 18 check in CI now runs the oldest version claimed, 18.2.
- 02f0478: An exact measure over a source's own `sql` passes `check` when the SQL casts the column to `numeric(p, s)`. Postgres describes a query's result without its precision and scale, so `check` refused every decimal measure on such a source; the scale is now taken on the author's word, as the source's key is. A float column is still refused.
- 02f0478: Dashboards follow an app's dark mode when it is `class="dark"` on `<html>` (next-themes, shadcn, Tailwind's class strategy), as well as `data-theme="dark"`. Before, such an app showed white tiles and a near-invisible title on its dark pages; `data-theme="light"` still keeps them light.
- 02f0478: Ship `derive-dashboards/react/theme-unlayered.css`: the same theme outside its cascade layer, for apps whose reset is unlayered (Tailwind 3's preflight, bare `button {}` rules), which otherwise strips the filter bar's padding and borders.

## 0.5.0

Not published by itself: 0.5.1 is the first release with these changes.

### Minor Changes

- b03f846: An answer says whether each measure and calc adds up, and no chart stacks or sums what does not.
  
  - **`additive` on every measure's and calc's column.** A measure says it by the model's merge rule: `true` for a count or a sum, whose parts make a whole; `false` for an average, a rate, a percentile, a minimum, a maximum or a distinct count. A calc says it by its formula: `true` for one value that adds up, times or over a constant, so a share of the total adds up; `false` for a rate, a constant offset, a previous value, and a sum or difference of two entries (a part may have one and not the other).
  - **One reader, `addsUp(column)`, and one rule for an answer that does not say.** `addsUp` (from `derive-dashboards/core`) is true only where the column says `additive: true`. An answer from an older server, which does not say, is never stacked or summed. The bar tile and the chart library's tiles both read it.
  - **A bar chart split by a second field stacks only where the value adds up.** In the bar tile the parts of an average or a rate now stand side by side: stacked, they reached a total that meant nothing.
  - **The model check refuses a merge its kind cannot take** (`MEASURE_MERGE`). A count (without `distinct`) and a sum take `"sum"`; a min takes `"min"`; a max takes `"max"`; an average and a distinct count take only `"none"`; every kind takes `"none"`. A model that declares anything else (an average with `merge: "sum"`) no longer loads: `defineModel` throws and names the measure. Set its merge to one its kind takes. A percentile and a ratio take only `"none"` as before, refused as `PERCENTILE_MERGE` and `RATIO_MERGE`.
  
  The contract version and the engine version change, so answers cached in the older shape or made by the older code are not read. Upgrade the server and the browser together: a browser on this release draws a split from an older server side by side until the server says what adds up.
  
  For a renderer of your own: ask `addsUp(column)` before you stack or sum a split.
- b03f846: A number tile can show a second figure, and its widget can choose which value is large. `display.secondary` names a query entry shown smaller under the number, beside its label ("5,838" with "30% Save rate" beneath it). `display.value` names the entry shown large; without it the tile keeps its own choice: a calc that is not a change when the query has one, else the first value. Naming the query's one calc as `secondary` leaves the measure large. An entry is named as the widget's query names it, or by the id its column has in an answer; a name that is no measure or calc of the query is refused when a dashboard in code is loaded or an edit sets it.
- b03f846: Tables read better, and a viewer can sort them.
  
  - **A new look.** The header is small, muted and set in capitals, and stays in sight while the tile scrolls. Rows are parted by a lighter rule and washed under the pointer. Other is muted, and the total is set apart by weight and a full rule above it. Words keep to one line with an ellipsis, and a cut text's whole self shows on hover; the first column of words takes the room the numbers leave. Yes and no are quiet badges, and a missing value is muted. The drill panel's records table gets the same look, with its numbers set to the right.
  - **Sort by a click.** A column's header sorts its rows for that viewer: values largest first, words A to Z, then the other way, then the answer's own order. Other and the total stay under the rows, a row with no value is last either way, and amounts a float cannot tell apart are compared by their digits. Nothing is saved.
  - **Bars and shading.** `display.bars` (a list of query entries) draws a bar in each cell of those columns, as long as the value is beside the column's largest; `display.heat` shades cells by their value; `display.compact` draws the rows closer together. An entry is named as the widget's query names it, or by the id its column has in an answer. A name that is no measure or calc of the query is refused when a dashboard in code is loaded or an edit sets it.
  - **A table fits its tile.** It measures the room it has. Where its columns do not fit a tile under 480px wide, each row becomes a small card with each value beside its column's label. In a wider tile it keeps its columns and scrolls sideways under its first column, which stays in sight.
  - **Long tables.** A table of more than 500 rows draws its first 500 with a button that draws 500 more at each press, so a long answer does not hold the page up.
  
  New theme variables, each with a default: `--dd-line-soft`, `--dd-hover`, `--dd-table-pad-x`, `--dd-table-pad-y`.
  
  `Messages` has two new words, `sortBy` and `showMoreRows`. A dictionary you pass as `messages` is laid over English, so nothing is needed there; an object you typed as a whole `Messages` needs both.
  
  `sharedDisplay` gives only the two options every kind takes (`keepDateRange`, `empty`), typed `SharedDisplay`. Core exports `entryAliases(query)`: the id each entry of a stored query has in an answer.
- b03f846: A tile's answer can be saved as a CSV file. Every tile with rows has a CSV button beside Rows; the file is made in the browser from the answer the tile already holds, in the answer's order, and is named by the tile's title. Numbers are written as their own digits, as plain decimals, so an exact amount keeps every one and a spreadsheet reads a number; a money column's heading carries its currency and a duration's says seconds; a percent is in percent points with its sign. Fields are quoted as RFC 4180 asks, and a text that begins as a formula does is led by an apostrophe, your words for Other and a total included. The file's name is the title less what a file system refuses.
  
  **On by default:** every tile with rows gets the button when you upgrade. `<DashboardsProvider csv={false}>` leaves it out. For a button of your own: `downloadCsv(title, csvOf(answer, messages))` saves the same file, and `csvOf(answer, messages)` and `exportRows(answer, messages)` give its text and its rows, all from `derive-dashboards/react`.
  
  `Messages` has two new words, `csv` and `csvLabel`. A dictionary you pass as `messages` is laid over English, so nothing is needed there; an object you typed as a whole `Messages` needs both.

### Patch Changes

- b03f846: A number that is not zero is never written as zero. A value too small for its two decimal places (0.0004, a share of 0.02%, $0.004) was written "0", "0.0%" or "$0.00" in tiles, tables and tooltips; it now keeps its first two figures, and under a millionth those with its power of ten (5.6E-17), on a chart's axis too. Zero, and every number its places already held, read as before.
  
  A chart's value axis writes each tick in three figures. One decimal place had written the ticks 0.05, 0.1 and 0.15 all as "0.1", and 0.25 as "0.3".

## 0.4.0

### Minor Changes

- 77b2667: Small additions to `derive-dashboards/react`, for a renderer of your own:
  
  - `pointText(answer, drawn, { point, series }, format)` gives the answer's own cell behind a point of a series, written as its column writes it. A tooltip that reads it shows an exact amount with every digit, where a number re-formatted from the chart's value can lose some. `pointCell(answer, drawn, { point, series })` gives the cell itself.
  - `exactDigits(cell)` gives a cell's digits when they are exact ("12.50"), to add cells up without a float.
  - `toSeries(answer).xAt(point)` is a point's raw x cell, and `.isOther(point)` says whether a point stands for the values a limit folded together, so a renderer can draw it grey and last.
  - `formatInstantAt(text, grain, locale, timeZone)` names the bucket an instant starts, at its grain, in a zone.
  
  The built-in chart table now reads `pointText`. What it shows is unchanged.

### Patch Changes

- 77b2667: A chart no longer makes a narrow page scroll sideways. The table a chart keeps for screen readers was hidden by a class on the table itself, and a table takes the width of what it holds whatever width it is told, so on a phone the page grew as wide as the table. The table now sits in a hidden box.
- 77b2667: Tables and charts write their numbers faster: a number format is made once for a locale and a style, not once for every cell.

## 0.3.0

### Minor Changes

- 79cc2cb: Answers say what a chart needs, so no renderer works it out.
  
  - **Columns have a `role`** (`time`, `dimension`, `measure`, `calc`). Renderers, the drill and the tables read it through `roleOf(column)`; nothing reads the first letter of a column's id any more, except `roleOf` itself for a column with no role (a drill link sealed by an earlier release, or an answer made one release back while a deploy rolls out).
  - **Time as instants.** An answer with a time grain carries `time.buckets`: each bucket the rows name, with `from` and `to` as instants by the request's calendar (a 25-hour day across a clock change, the week on its own start day), and `partial` on a bucket the range covers only part of. `compare.time` is the same for the period before. `toSeries(answer).buckets` gives each point's bucket, for a real time scale, and `lastBucketOpen` reads the server's mark instead of working the bucket's end out in the browser, so hours and fiscal quarters are right too.
  - **A series keeps its colour.** Each series has a `slot`, its place in the palette, which follows the series and not its position. In a chart split by one field, a filter that removes one series repaints no other, and a value has the same slot on every tile inside one `<Dashboard>` (a tile on its own keeps its own book; `SeriesSlotsContext` shares one across your own views). A field whose values the model declares places them in the model's order, the same on every load (`values` on the column); other fields keep their places while the page is open. Within one chart two series share a colour only past the palette's six (`chartColors`); once a page has drawn more than six values of one field, the later ones take whatever colour their chart has free, so theirs can differ between charts. A widget's `display.colors` still wins. A line's dash still goes by where it is drawn.
  - **Typed display options.** The built-in kinds' options are a typed table (`DISPLAY_OPTIONS`, `displayOf`): an edit that sets or changes one to the wrong type is refused (`EDIT_REFUSED` with a `DISPLAY_INVALID` issue), a dashboard defined in code with one stops the server, and `/meta/schemas` lists each kind's options under `display`. Options stored before this release are read as before and never block an edit; unknown options and a host's own kinds are left alone.
  - The result cache now keys on the contract version as well, and the engine version covers the core code that shapes an answer, so an answer cached in an older shape is never read.
  
  For a renderer of your own: read `roleOf(column)`; `ResultColumn` now has a required `role`.
- 9c91808: Works with React 18.3 as well as React 19. The peer range for `react` and `react-dom` is now `^18.3.0 || ^19.0.0`. Nothing in the components used a React 19 feature; a few refs were typed in a way only React 19's types accept, and are now typed for both. CI runs the component and chart tests, and their type check, on React 18.3.1 beside React 19, and `derive-dashboards doctor` takes React 18.3. The filter bar that `derive-dashboards add` copies into an app still needs React 19.
- eb16be9: The model check refuses a field it does not know. A misspelt `where` used to count every row, and a misspelt `policy` to show every row, because a field the library did not read was left alone. `validateModel` and `defineModel` now name each such field at its place, say what was likely meant, and list the fields the object does have (`MODEL_FIELD_UNKNOWN`):
  
  ```
  sources.order.polcy: "polcy" is not a field of a source. Did you mean "policy"? Its fields are table, schema, sql, ...
  ```
  
  - Every object of the model is checked: sources, joins, measures and dimensions by kind, filters, expressions, policies and their rules, and every hint. Maps by name (sources, measures, tenant columns, tones) take any name.
  - A model that passed with a stray field is now refused until the field is removed or spelt right. The field is named beside every other problem of the model, in one pass.
  - A value that must be an object, a map or a list and is something else is `MODEL_SHAPE`. A rule's `when` written as a list has none of `when`'s fields, so the rule used to match everyone.
  - An object that must hold one of a few fields and holds none (a tenant binding, a source's policy, an expression, a filter) is `MODEL_SHAPE` with the nearest field named, where it used to crash a later check.
  - `tenant: { shared: false }` is refused: the engine read the field's presence, so it meant shared and dropped the tenant filter.
  - An unknown key of `records` is `MODEL_FIELD_UNKNOWN`, not `MODEL_SHAPE`. `records.link` still says where it went.

### Patch Changes

- ed3d017: Runs on Node 22.18 and later again. 0.2.0 raised the floor to Node 24, but the library uses nothing Node 24 added, and Node 22 is in long-term support until April 2027. CI runs its main checks on Node 22 and Node 24, and the type check uses Node 22's types, so an API only Node 24 has does not compile.

## 0.2.0

### Minor Changes

- 57d4bf3: Filters: every dashboard now has a modern filter bar by default, with no extra packages. One
  chip per filter (field, is or is not, values, remove), the first four unset filters on the bar
  and the rest in a Filter menu (F) that reads typed words ("stat rev", "last 90"), a searchable
  value list with None, date presets with a two-month calendar read in the dashboard's time zone,
  number ranges from the model's buckets, Undo, Reset, and a one-row bar with a sheet on phones.
  Its styles are `dd-fb-*` classes and `--dd-fb-*` variables in the `derive-dashboards` layer, so
  any host CSS wins. `FilterBar` takes `pinned`, `icons`, `renderMark` and `formatValue`; its words
  are `messages.filterBar` (`ENGLISH_FILTERS`), and date presets use `messages.range`, whose
  English now says "Today", "Last month" and "Previous 3 months". `filterRules`, `Popover`,
  `useFilterFields` and `useControlValues` serve custom bars, and the provider takes
  `components={{ FilterBar }}`. `npx derive-dashboards add filter-bar` copies a shadcn/ui version
  into a shadcn app.
  
  The react part now declares `react-dom` as a peer. `/meta` dimensions carry `tones`, `buckets`
  and `unit`; lookup values come back in the model's declared order; a filter pick with `set` or
  `notSet` takes no values. `FilterBarProps` gains the dashboard's `timezone`.
  
  Breaking: `theme.css` is light unless the host sets `data-theme="dark"` (or `"system"` to follow
  the viewer's OS) on `<html>`; it used to follow the OS by default. A dashboard that cannot load
  shows the handler's reason for a refusal instead of a retry button.
- 326b81f: Needs Node 24 or later (was 22.18). Node 24 is the LTS every major host runs; CI tests on it.
- 73e253b: Dashboards look right by default, however they were saved.
  
  - **Layout:** a viewer never sees a hole, an overlap or a squashed tile. Each kind of tile has a smallest size it reads at, and the editor's resize stops there too. Rows close their gaps and share any spare columns, and a tile beside a taller one matches its height. The saved layout is untouched (`viewLayout` in core).
  - **Axes:** every value axis steps in round numbers from 0 (0, 50, 100, 150), counts in whole numbers, and reaches a stacked bar's total.
  - **Bars by category lie down,** so every name is shown. Bars over time stand up.
  - **The time bucket still running is marked "so far":** shaded on a line, faint on a bar, and named in the tooltip. It no longer reads as a fall.
  - **The date range most tiles share is shown once,** under the filters. A tile shows its own range only when it differs.
  - **The dashboard list opens again:** Copy link no longer covers its row. Rows are links, so Cmd-click opens a new tab, and each shows its description. The list response carries `description`.
  - Larger headline numbers. The Draft label beside a long name is never cut off.

### Changes

- A query's own filters (and each measure's `filter`, a lock, a required filter) can name the signed-in viewer: `{ member: "deal.owner", op: "equals", viewer: "id" }` answers "my deals". The viewer's values are bound on the server, as a row policy's are; a missing value (a public link, a viewer without the attribute) matches no rows, never more. The bound query keys the cache, the receipt and a records cursor, so two viewers never share an answer.
- Percent measures read as percents on chart axes (50%, not 0.5).
- `format: "duration"` on a sum, min, max, avg or percentile: its values are seconds, shown as "3.7 days" or "2 hr" in tiles, axes and drills.
- Charts: the tooltip and the hover band follow the theme (no white box or gray slab in dark mode).
- Editing: with no changes, Discard reads "Done" and leaves without asking "Discard all 0 changes?".
- A number tile leaves out "Before: –" when the period before has no value.
- Percents read as whole numbers from 10% (67%, not 66.67%) and with one decimal below it (4.5%).
- Count axes tick in whole numbers; a percent axis over all-zero values reaches 100%, not 400%.
- The chosen filter chip is filled, so an active filter reads at a glance.
- Edit says Edit, not "Resume editing", when the open draft has no changes.
- A number tile shows its change against the period before ("+17 from 0", "No change from 12"), not "Before: 0".
- Whole amounts read without ".00" (1,168,000); amounts with cents keep two places.
- Percent axes tick on round steps just past the data (0, 5, 10… 25%; 0, 20… 100%), never 6.5%.
- `dashboards_query` answers show percents and durations as people read them (64.3%, 3.5 d); the structured answer keeps the raw values.
- Share is hidden while editing: a link opens the published dashboard, not the draft.
- Docs: React → With Tailwind: the layer order and the `--dd-*` token mapping for a Tailwind or shadcn/ui host.

### Fixes

- A free query's ids are its entries' positions (`m1`, `d1`, the second dimension `d2`), checked when it arrives (`QUERY_INVALID`, naming the path), so a query, its answer and its drill share one id space. `dashboards_query` takes any ids an agent gives and renumbers them, and no longer documents `m0`/`d0`. Before, `order: [{ by: "d0" }]` reached Postgres as `ORDER BY 0`.

## 0.1.1

### Changes

- Drill-in polish: the panel no longer shows "Couldn't load" when React mounts it twice (Strict Mode, a moved subtree); a Breakdown of the change with nothing in the period before draws its values instead of empty bars and drops "vs –, –"; while viewing, a tile's Rows button floats over the end of its header on hover or focus, so the title has the full width.
- Drill-in is on by default; `drill: false` on `deriveDashboards` turns it off for the whole server (answers carry nothing to drill and the drill endpoints refuse with `DRILL_DENIED`, naming the option).
- 52c9a10: Drill-in: a click on a bar, a point, a table row or a number opens what is behind it (broken down by another field, over time, or as its items, each a link into the host app), in the side panel, for people and through `dashboards_query` for agents. See React → Drill-in and Concepts → Drill-in.
  
  A `list` widget: each row an avatar, a title, a subtitle and one number, linked into the host app by `display.href`. Any widget's `display.empty` names its own empty state. `DashboardList` puts the built-in (`default:`) dashboards under "Built in", above the ones made in the app. The optional `vitest` peer accepts 4 as well as 5.
  
  Drill items carry their `link` when the server has `itemLinks`, so a browser client opens them with no copy of the templates.
  
  A number tile shows its query's calc (a share, a rate) when it has one, rather than the first measure the calc divides.
  
  A list's `display` names the widget query's own entries; it maps them to the answer's columns. A line or bar chart's `display.colors` colors a series by its label.

- Charts: the default series palette is checked for color-blind separation in light and dark (blue, orange, aqua, yellow, magenta, green); legend words wear the text color, not the series hue; stacked segments have a gap; bars are at most 56px wide.
- Drill answers are sealed once per answer (`drill: { execution, answer, closed?, previous?, reason? }`), not once per row. A click sends the answer and the row's place; the server answers with one sealed selection per step. `POST /dashboards/drill` and `/query/drill` take `summary: false` when the client already has the path's summary (Show more, another view), and skip reading it.
- The drill summary adds `offered`, `rows` and `operand` ("396 tasks with hours (57 without)"), `range`, `previous`, `foreign` and `omitted`. A first step's share is of the whole tile, a deeper one's of the step before; a sum's share shows only when no row can be negative.
- Breakdown offers `drill.prefer` first, then fields with a known small set of values (declared `values`, refs, booleans, numbers with `buckets`); under Other, the field Other was cut on comes first. Items with no `records` show up to 12 safe fields (was 4), and `records.title` is read even when it is not one of the columns.
- `{key.<column>}` in an `itemLinks` template names one key value. `itemLinks` is typed by source (`ItemLinksFor<M>`) and checked at startup. `itemHref` returning `undefined` turns the link off for that item.
- React: `toSeries` and `rowAt` export from `derive-dashboards/react`, with no chart kit attached (`/recharts` re-exports them). `<DrillPanel controller={useDrill(...)} />` takes a controller you hold; `<DashboardTile state onStateChange />` can be controlled; `<DashboardsProvider viewerKey>` keeps drill answers apart per viewer; the drill panel loads lazily. Refusals render through `messages.drillReasons`, so a host translates them.
- `secret` now seals drill executions, sealed answers, selections, Items cursors and hidden item ids as well as records cursors. Without it a production server warns when it starts (elsewhere, once, on the first drill).
- A `RunSql` gets a third argument, `{ signal }`; `nodePostgres` cancels a running statement (`pg_cancel_backend`) when the request aborts.
- Docs: router recipes (plain history with `popstate`, Next App Router, React Router with a `Link` adapter), a link template reference, a model hints reference, indexes for drill-in, and drill on a custom data layer. The conformance kit (`checkConformance`) and the hand-worked conformance set gain drill cases: a measure's own `where`, Other with a kept set, a ratio's flagged rows, distinct values, exact sums, and records paged through rows that tie on their order.

### Fixes

- aa44058: Fixes from the four reviews of 0.1.0.
  
  - Records cursors are sealed (AES-GCM) and bound to the viewer's tenant and the query, so a cursor shows no row value and a forged or altered one is refused (`CURSOR_INVALID`). An optional `secret` shares the key across instances; without it each process has its own, and the rows panel starts again from the first page when a cursor no longer opens.
  - `defineModel` names an unknown measure or dimension kind, merge, percentile, time storage or a missing field (`MODEL_SHAPE`) instead of passing it or crashing.
  - MCP: `addDashboardTools`'s `viewer` is typed from the server's model; the query tool refuses fields it does not take; an engine refusal keeps its code, and anything unexpected reaches the model as `INTERNAL` while `onError` gets the error. The docs show one call per `op` and bind the viewer in host code for code mode.
  - `init --from dbt` reads manifests that leave out `filter`, and a manifest it cannot read names each problem's path.
  - Tiles that failed because the connection dropped keep their last answer, say so quietly, and ask again when the browser is back online, on focus and every 15 seconds. The review says "Can't reach the server" offline. The desktop edit bar stays in view. Remove moves focus to the next tile's Edit and says what was removed. A refused change says what it was. The Discard question is read out. The rows panel says how many rows show.
  - Version documents are kept in memory once read; a drafts index serves the dashboard list.
  - The package publishes `dist` only, needs Node 22.18 or later, and ships a type declaration for `react/theme.css`.

- Drill access: every member a drill adds to its tile (a step, a Breakdown or Over time field, an Items column) needs `view` on that member, for dashboard and free-query drills alike, and an Items column the viewer may not read is left out. A source with `drill: false` is refused on the server (`DRILL_DENIED`). Sensitive fields are never offered.
- Drill links are bound to the viewer's access, the execution and the steps before them. A link opened by someone else opens without the clicked value, at the deepest step they may read, and says "Part of this link was left out", never how many rows.
- An item key is hidden when `records.key` is `"hide"` or when a sensitive or hidden field reads a key column. A hidden key leaves as an opaque id (an HMAC under the server's secret, bound to the tenant) and never builds a link.
- `validateModel` refuses `records.link` and unknown `records` keys (`MODEL_SHAPE`), a `records.key` other than `"expose"` or `"hide"`, and a sensitive or hidden `records.title` (`HINT_INVALID`). These were accepted silently.
- A drill refusal (`DrillCan`) carries a `code` from `DRILL_REASONS` beside its text.
- A custom data layer without `records` shows Items as unavailable (`RECORDS_UNAVAILABLE`) instead of failing the drill.

- Drill links opened by a viewer who sees less are always counted, so a group their row rules hide is cut back (with or without `summary`), never shown. A distinct list's cursor is bound to the viewer and policy like a records cursor. A distinct value links to its row only for a viewer who may list that source.
- A relative range ("last 30 days") is read again at the instant the tile was drawn, so a change Breakdown's "was" equals the Before drill across a DST change.
- A share divides the count of now by the step before read now, beside the drill's own value, not the whole the chart drew.
- A ratio's numerator rows are its condition and its counted field set, for the flag, Only and its count; a numerator with no condition marks its rows.
- A formula that reads the whole chart or the period before opens on Explanation; Breakdown and Over time are off for it (`FORMULA_SCOPED`). A source or number field with `drill: false` gets no drill and no buckets.
- A restriction of two or more groups is a hashed match (was a nested loop up to 64). Other's change is exact on float lines.
- The drill panel keeps the last view and its controls while a new one of the same step loads (search keeps its letters), Show more keeps focus, Refresh reads the summary again, a table's cells each drill their own line, the Items table names each row, a total step reads "Total", big counts read "10,000+", and only views the drill can show are tabs.
- A dashboard and an open drill stay on screen through a failed refresh, with a quiet "Can't reach the server"; a first load that fails offers Try again.
- `records` takes a `title` alone; `itemLinks` refuses a template naming anything but `{id}` or `{key.<column>}`; a production server with no `secret` warns at startup; `<DrillPanel controller={d} />` needs no state of its own.

- Breakdown offers a source's `drill.prefer` fields, then its fields with a known small set of values. Free text and ids are never guessed at: a source with neither opens on Over time or Items.
- An Other link opened by a viewer who sees less names no group it leaves out (its receipt carries no filter for them). A distinct value links only to a row the viewer's row rules show. A drill reads live, never from the answer cache.
- A ratio lists its rows only when it is a rate of rows (both lines count rows, the numerator inside the denominator); others say why (`RATIO_NOT_ROWS`).
- A distinct list's footer counts its values; every count past 10,000 reads "10,000+". A refresh drops pages read after the old first page; a page read stops when the drill moves on.
- A click on a bar while another has keyboard focus opens it; "Before" is named for screen readers; Escape clears a search before closing; a table names an empty group as the drill does; editing never opens a drill; tiles show the span they cover; charts are not an empty tab stop.
- `withView(search, view)` (core) writes the view into an address and keeps the host's own parameters. `linkTemplateIssues` checks an `itemLinks` template as the link filler reads it; a relative template is refused. `validateModel` names a malformed `records` list or `noun`.
- A receipt names its query by a hash keyed with the server's `secret` (still 64 hex characters), so a hidden part of a query cannot be guessed against it. A link opened by another viewer carries only a fixed list of receipt fields. Sealed tokens are padded to whole blocks.
- The browser's Back to before a drill closes it: `decodeView` says `drill: undefined` when the address has none. Show more after Refresh reads the new pages. A distinct value links to another source only when the viewer may view that source too.
- `records.order` entries must be a field and `"asc"` or `"desc"`; an `itemLinks` template with a `javascript:` or `data:` scheme is refused. Empty groups read "No assignee" in charts and to screen readers; a first step's share reads "of the total"; tooltips read "Tasks: 118".

### Migrating

- Drill-in is on by default. Set `drill: false` on `deriveDashboards` to keep it off.

- `RecordsPanel` is removed. Rows on a tile opens the drill on Items; to place it yourself, use `<DrillPanel>`.
- `records.link` is removed from the model. Pass `itemLinks` (`{ order: "/orders/{id}" }`) to `deriveDashboards` and the React UI.
- `onViewChange` gets a second argument, `{ history }`: push on `"push"`, replace on `"replace"`. A controlled `view` must keep `view.drill`; a view rebuilt as `{ tab, picks }` closes every drill.
- `encodeView(view, options)` takes an options object (`{ prefix, drill: "inline" | "omit" }`); a prefix string still works.
- Drill internals (`composeDrill`, `population`, `drillModel`, `rowSelection` and the rest) moved off the core root to `derive-dashboards/core/engine`.
- `AnswerDrill` is sealed once: read `answer` and `closed`, not `selections`. Use `drillFrom` to turn a click into a drill state.
- A `DrillCan` refusal is `{ ok: false, code, reason }`: switch on `code`.
- `RunSql` takes an optional third argument, `{ signal }`. A wrapper that forwards its arguments should pass it on.

## 0.1.0

The first release: open-source embedded dashboards for your product, in one package.

- **Server** (`derive-dashboards`): `deriveDashboards(options)`, a fetch handler for every
  endpoint, with a Postgres source and store for any driver (`nodePostgres(pool)` for
  node-postgres), the result cache and `createTables`.
- **Model and engine** (`derive-dashboards/core`): `defineModel` with typed member ids;
  tenancy and row rules, opt-in and checked twice before any SQL runs; the Postgres engine,
  your own SQL per source, or your own data layer (`customSource`) with a conformance kit.
  `viewer()` is typed from the model (`ViewerFor<typeof model>`): with tenant keys, a viewer
  without a value for each does not compile.
  The rows behind an answer page by keyset: `/dashboards/records` and `/query/records` take
  `after` (the `next` cursor of the page before), and a custom layer's `records` read gets
  `after` and answers each row's place in the order.
- **React** (`derive-dashboards/react`, `/recharts`): a dashboard with filters, the widget
  builder, editing in a personal draft with undo, review before publish, version history,
  share links, and agents that edit and publish as themselves.
- **Agents** (`derive-dashboards/mcp`): two tools for the MCP server you already run,
  `dashboards_query` (read only: ask, the rows behind an answer, dashboards read out) and
  `dashboards_api` (every endpoint, edits to the agent's own draft), each call as its person.
- **CLI** (`npx derive-dashboards`): `init` proposes a model from your tables, `check` proves
  it against the database, `generate` writes the library's tables for your schema tool.
  - `init --from dbt|cube <path>` imports a model already defined in dbt's semantic layer
    (`semantic_manifest.json`) or Cube's YAML, with exact storage from your database, and names
    everything it cannot express.

`react` and `recharts` are optional peer dependencies, needed only for those parts. Start with
the [quick start](https://github.com/derive-to/dashboards/blob/main/docs/quick-start.md).
