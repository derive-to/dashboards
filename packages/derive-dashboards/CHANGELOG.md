# derive-dashboards

## Unreleased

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
