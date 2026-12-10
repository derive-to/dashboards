---
name: data-page
description: Write a data page, an HTML page of words and the library's own charts on a company's real numbers, from a Derive Dashboards endpoint, then check it, fill it and publish it to Derive. Use when asked to write up, report on or explain numbers that a dashboards endpoint can answer, as a page people read, or to refresh such a page.
---

# Data pages

A data page is ordinary HTML: paragraphs, and between them `<dd-chart>` elements, each holding one
question in the library's own words (a dashboard widget). `derive-dashboards page fill` runs the
questions and writes the answers into a copy of the page; the page script draws them as the
library's own tiles, with no request to your endpoint when the page is read. Full format: `docs/pages.md`.

## 1. Find what can be asked

```bash
curl -s -H "$AUTH" "$ENDPOINT/meta"
```

`$ENDPOINT` is the dashboards handler's base (`https://app.example.com/api/dashboards`); `$AUTH` is
whatever header signs you in. Where the host gives you a `dashboards_query` tool, its `describe`
says the same. Measures and dimensions are named `source.member` (`task.count`, `task.status`).

## 2. Try questions until the numbers answer the brief

```bash
curl -s -H "$AUTH" -H 'content-type: application/json' "$ENDPOINT/query/run" \
  -d '{"query":{"kind":"aggregate","source":"task","measures":[{"id":"m1","measure":"task.count"}],
       "dimensions":[{"id":"d1","member":"task.status"}]}}'
```

Keep each question that makes a point as a widget: `{ kind, title, description?, queries: { main:
<query> }, display? }`, the JSON a dashboard holds (the builder's "Copy as JSON" gives one).
The query is the question as you asked it. Its `kind` and every `id` may be left out: an entry
with no id has its position's (`m1`, `d1`, `c1`), which is how `display` and `order` then name
it. An id of your own (`"id": "n"`) is kept, and named by that.

## 3. Write the page

- A title, then two sentences that lead with the finding, then sections of words and charts.
- One chart per point. `kind` is the chart: `number`, `line`, `bar`, `area`, `table`, `list`,
  `funnel`, `heatmap`, `parts`, `scatter`, `slope` and the rest of the library's kinds.
- Every number in a sentence is a `<dd-value>` with a `number` widget of its own. Never type a
  number the page reads from data.
- The words must stay true when the numbers move: state the number; do not write "rose" or "fell"
  unless an agent will rewrite the page at each refresh.
- Each `id` is short, unique on the page and never changes: comments are pinned to it.
- A `<dd-chart>` is a block: put it between paragraphs, never inside a `<p>`.

```html
<!doctype html>
<html lang="en-US">
<head><meta charset="utf-8"><title>Tasks this month</title></head>
<body>
<h1>Tasks this month</h1>
<p>The team opened <dd-value id="opened"><script type="application/json" data-dd="widget">
{ "kind": "number", "title": "Tasks opened",
  "queries": { "main": { "kind": "aggregate", "source": "task",
    "measures": [{ "id": "n", "measure": "task.count" }],
    "time": { "dimension": "task.createdAt", "range": { "last": 30, "unit": "day" } } } } }
</script></dd-value> tasks in the last 30 days.</p>
<dd-chart id="by-status"><script type="application/json" data-dd="widget">
{ "kind": "bar", "title": "Tasks opened, by status",
  "queries": { "main": { "kind": "aggregate", "source": "task",
    "measures": [{ "id": "n", "measure": "task.count" }],
    "dimensions": [{ "id": "s", "member": "task.status" }],
    "time": { "dimension": "task.createdAt", "range": { "last": 30, "unit": "day" } } } } }
</script></dd-chart>
</body>
</html>
```

Optional on `<dd-chart>`: `height="480px"` (else a chart over time or categories is 320px tall,
and a number, a table or a list is as tall as its content) and
`working="open|closed|none"` for the "How this was worked out" block under it (closed by default).
`<html data-theme="light|dark">` pins a theme; otherwise the page follows the reader's. Set the look
with the library's `--dd-*` variables on `:root`.

## 4. Check, then fill

```bash
export DERIVE_DASHBOARDS_ENDPOINT="$ENDPOINT"
export DERIVE_DASHBOARDS_HEADERS='{"authorization":"Bearer ..."}'   # never on the command line
npx derive-dashboards page check report.html --json
npx derive-dashboards page fill report.html          # writes report.filled.html
```

`check` names each problem by the element's id and the path in its widget, with the server's own
suggestion (`... Did you mean "task.count"?`). Fix them in `report.html`, the source, and run it
again. `fill` refuses the whole page if anything is wrong (never half filled) and never writes over
its input. `--runtime inline` writes the page script into the page instead of loading it from the
CDN.

## 5. Publish

Publish `report.filled.html` to Derive, private unless told otherwise: Derive's MCP `publish`, or
the `derive` CLI (`derive accounts` first, to see where it lands):

```bash
derive publish report.filled.html --title "Weekly operations" --workspace-access none --link-role none --json
```

Keep the page's short id. To refresh, fill again and publish with `--id <short_id>`: it becomes the
next version, with what changed shown and comments kept on their charts.

## 6. Refresh without a model

A refresh that only updates numbers needs no agent. For a cron job or a scheduled agent:

```bash
npx derive-dashboards page fill report.html -o report.filled.html
derive publish report.filled.html --id <short_id>   # the same page each time: its next version
```

## 7. What a filled page is

A filled page carries its numbers to everyone who can open it, in every version, for good. The
numbers are what the endpoint answered for the viewer whose headers filled it. Do not put in a page
what its whole audience may not see.
