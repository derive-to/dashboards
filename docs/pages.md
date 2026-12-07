# Data pages

A data page is an HTML report whose charts and numbers are real answers from your dashboards
endpoint, stored in the page. You write the page once, with each chart as a widget; a command
asks your endpoint and writes the answers in; a small script draws them with the library's own
tiles. The filled page is one file: it opens anywhere, inside a sandboxed frame, printed, or
with scripts off, and it asks your endpoint nothing when read. Its one request is for the page
script, from a CDN; `--runtime inline` writes the script into the page, and then it makes none
of its own (a scatter of pictures still loads its pictures: see the end of this page).

```text
weekly-ops.html  ──  derive-dashboards page fill  ──▶  weekly-ops.filled.html  ──▶  publish
(the source: words + widgets)   (asks the endpoint)    (words + widgets + answers)
```

The sample page is [`examples/acme/pages/weekly-ops.html`](../examples/acme/pages/weekly-ops.html).
To have an agent write one, install the skill: `npx skills add derive-to/dashboards --skill data-page`.

## The format

Two elements carry data. Everything else on the page is ordinary HTML, yours to write.

### `<dd-chart>`

```html
<dd-chart id="opened-by-priority">
  <script type="application/json" data-dd="widget">
    { "kind": "bar", "title": "Tasks opened by priority",
      "queries": { "main": { "kind": "aggregate", "source": "task",
        "measures": [{ "id": "opened", "measure": "task.count" }],
        "dimensions": [{ "id": "priority", "member": "task.priority" }],
        "time": { "dimension": "task.createdAt", "range": { "last": 30, "unit": "day" } } } } }
  </script>
</dd-chart>
```

- `id` is required, unique on the page, and never changes between refreshes: a comment pinned
  to a chart stays on it through the id.
- The widget is a dashboard document's `Widget`, the same JSON as a builder's Copy as JSON. It is
  checked by the schema a draft's `widget.add` uses, and as a code dashboard's is at start: its
  `kind` is one the library draws (a kind of your own has no renderer on a page), and each
  option of its `display` is one its kind takes, of the right type, naming a value its query
  has. Its script's `type` is `application/json`, so a browser never runs it.
- `height` (a CSS length) sets the chart's height. Without it, a chart over time or over
  categories is `--dd-page-chart-height` tall (320px), and a number or a table is as tall as what
  it shows.
- `working="closed|open|none"` shows "How this was worked out" under the chart, closed by
  default: what was read, each filter in words, the dates, the dates compared with, when and
  from where it was fetched, the receipt's notes, and the query as JSON.

Filling adds two parts inside the element, after the widget: the answers
(`<script type="application/json" data-dd="answer">`, one `QueryAnswer` per named query, with
`filledAt`, `endpoint` and the names of what it read) and a fallback
(`<figure data-dd="fallback">`: the title, and the main answer as a table of its first 50 rows,
each cell written as the tile writes it). The fallback is what a reader with scripts off, a
search index and a diff between two versions see. The script hides it once the chart is drawn.

### `<dd-value>`

```html
<p>Acme opened <dd-value id="opened-30d"><script type="application/json" data-dd="widget">
{ "kind": "number", "title": "Tasks opened", "queries": { "main": { ... } } }
</script></dd-value> tasks in the last 30 days.</p>
```

A number in a sentence. Its widget is a `number`. Filling writes its answer and its text, the
number tile's headline as the tile writes it (`601`, `68.4%`, `$24,282`); the script adds a
tooltip with its dates and when it was fetched. Version 1 has one widget per value: a value read
out of a chart (`of`, `entry`, `row`) is refused, not ignored.

### The page

- `<html lang>` decides how numbers and dates are written. It is a language tag (`en-US`, not
  `en_US`): `check` refuses one that is not. `data-theme="light"` or `"dark"` on `<html>` pins a
  theme; without it the page follows the reader's system.
- Set the look with the library's `--dd-*` variables on `:root`, as a host does.
- Filling adds the page script before `</head>`:
  `<script src="https://cdn.jsdelivr.net/npm/derive-dashboards@X.Y.Z/dist/page/page.global.js" defer></script>`,
  pinned to the version that filled the page, so the charts and the answers always come from one
  version. A tag already there keeps its attributes and gets the new version. A tag with an
  `integrity` hash is left as it is, with a warning: the hash is of one version's bytes, so
  change its version and its hash together.
- A chart with no answer draws a box that says "No data yet. Run `derive-dashboards page fill`."
  A chart whose answer was refused says the refusal; one the viewer could not read says so, as a
  dashboard tile does. An answer script edited by hand into something that is no answer says it
  could not be read, and the fallback stays in view.

## The commands

```bash
derive-dashboards page check weekly-ops.html --endpoint http://localhost:4317/api/dashboards
derive-dashboards page fill  weekly-ops.html --endpoint http://localhost:4317/api/dashboards \
  --header "cookie: session=..." [-o weekly-ops.filled.html] [--runtime cdn|inline] [--json]
```

| Flag | Does |
| --- | --- |
| `--endpoint <url>` | The dashboards handler's base. `DERIVE_DASHBOARDS_ENDPOINT` when absent. |
| `--header "name: value"` | Sent with every call, as the viewer the page is filled for. Repeat it for more than one; a name given twice sends both values. `DERIVE_DASHBOARDS_HEADERS` (a JSON object) when absent, so a secret never has to be on a command line. They go to the endpoint named and to no other address: a call the endpoint redirects is refused, not followed. |
| `--timeout <seconds>` | How long one call may take before it is ended (120 by default). |
| `-o, --out <file>` | Where `fill` writes. By default `<name>.filled.html` beside the page. It never writes over its input: the unfilled page is the source you edit. |
| `--runtime cdn\|inline` | `cdn` (the default) loads the page script from jsDelivr. `inline` writes it into the page (about 880 kB; 286 kB gzipped), for a page that must open with no network at all, or before the version is on npm. |
| `--json` | Prints the issues as JSON, for an agent. |

`check` runs nothing. It names each problem by the element's id and the path inside its widget,
with the endpoint's own words:

```text
opened-by-priority queries.main.measures.0.measure: QUERY_INVALID "task.cuont" is not a measure of "task". Did you mean "task.count"?
```

An answer that is not JSON is named by what it said it was (`ENDPOINT_NOT_JSON`: "answered with
text/html"), and so is a refusal that is not JSON (`HTTP_401`: "answered 401 with text/html").
It is nearly always a sign-in page in front of the endpoint: check the address and the headers.

`fill` checks, runs every query (`/query/batch`, 50 at a time) and writes the answers. If
anything is refused it writes nothing and exits 1 with the issues: a page is never half filled.
Exit code 0 when the page passes; warnings (a `working` value it does not know, `/meta` not
answering, a script tag kept at its own version) are printed and do not stop it. `check` asks
about eight elements' queries at a time, so a long page does not send every query at once.

Neither command needs React installed: `npx derive-dashboards page fill` runs in an empty
folder. Each number is still written by the tiles' own writers, which the filling step reads
without the components.

## The two functions

`derive-dashboards/page/fill` exports what the commands run, for a host's own job (Node; no
browser):

```ts
import { checkPage, fillPage } from "derive-dashboards/page/fill";

// One call to the dashboards endpoint, as the viewer the page is for: no HTTP hop.
const ask = (path: string, body?: unknown) => dashboards.call(path, { body, viewer });

const issues = await checkPage(html, ask);
const { html: filled, issues, charts, values } = await fillPage(html, ask, {
	now: new Date(), // the filledAt each answer carries
	runtime: "cdn", // or "inline"
	endpoint: "https://app.example.com", // what "Fetched ... from" names; its origin only
});
```

`endpoint` may be a URL or a name in words ("the staging server"). Of an address the page keeps
the origin, or the host where it has no scheme: never a path, a query string or a user and
password, which may hold a key.

`Ask` is `(path, body?) => Promise<unknown>`: the answer, a streamed answer as its lines, a
refusal thrown with its `code` and `message`. `dashboards.call` is that already. An `ask` that
answers `/query/validate` with anything but a list of issues does not pass the page: each
query gets a `VALIDATE_INVALID` issue, since something other than the handler answered. `unfillPage`
takes the answers, fallbacks, value text and the page script out again. It gives back the
source of a page written as this one says (no text in a `<dd-value>`, no script tag of its
own); text or a tag the author wrote there is taken out with the rest.

Filling changes nothing outside the data elements and the one script tag: the page is parsed
with parse5 for positions and spliced, every other byte kept. Laws check that filling twice
with the same answers gives the same bytes, that unfilling gives back such a page, that a page
with no data elements comes back unchanged, and that no title, label or value (`</script>`,
`<!--` included) can end an answer's script or add an element.

## Drawing on a page of your own

`derive-dashboards/page` exports `defineDataPage({ css, words })`, which defines the two
elements, for a page that bundles its own scripts. `page.global.js` is that, with React, the
tiles, every chart kind and both stylesheets in one file.

A `<dd-chart>` a script puts in the page draws from the parts it has, and again whenever its
widget or its answer script is added or replaced, so an element may be given its parts after it
is in the page.

## What a filled page is, and is not

- It is a snapshot. Its numbers are what the endpoint answered for the viewer whose headers
  filled it, at the time it was filled. Everyone who can open the file sees them, in every
  version, for good. Do not put in a page what its whole audience may not see.
- It asks the endpoint nothing when read: the script's client refuses every call before it leaves, and
  nothing it draws reads storage, so it works in a sandboxed frame with no same origin.
- It has no filter bar, no drill and no Rows: a chart is read, not explored. Each tile keeps its
  CSV download, from the stored answer. A list of its records in place (`display.records`) reads
  them as it opens, so `check` refuses it (`RECORDS_ON_PAGE`): group the list, or use a table.
- A chart that draws pictures from addresses (a scatter's `image` field) still loads them from
  those addresses when the page is read. `--runtime inline` takes away the
  page's own request, not theirs: for a page that must make none, leave pictures out.
- Printed, every "How this was worked out" is open, without the query's JSON: what was read,
  the filters, the dates and when it was fetched. A chart wider than the paper is scaled down
  whole, so no bar or label is cut, and a heading stays on the page of the chart under it.
- A refresh that only updates numbers needs no model: `page fill` again and publish the file to
  the same place.
