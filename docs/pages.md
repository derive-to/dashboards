# Data pages

A data page is an HTML report whose charts and numbers are real answers from your dashboards
endpoint, stored in the page. You write the page once, with each chart as a widget; a command
asks your endpoint and writes the answers in; a small script draws them with the library's own
tiles. The filled page is one file: it opens anywhere, inside a sandboxed frame, printed, or
with scripts off, and it asks your endpoint nothing when read. Its one request is for the page
script, from a CDN; `--runtime inline` writes the script into the page, and then it makes none
of its own (a scatter of pictures still loads its pictures: see the end of this page).

Two things build on that, each in its own section below. A [live page](#a-live-page) holds no
answers and asks for them as it opens, so each reader sees what they may read. And a page can be
[kept in your own admin with open-artifact](#in-your-admin-with-open-artifact), with comments,
versions and access by role.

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
- A widget's query may be written as the question `/query/run` answered: its `kind` and every
  `id` may be left out, and `filters` may be a list of conditions
  ([Draft commands](endpoints.md#draft-commands) says how each is filled in). The page keeps the
  widget as you wrote it; the filling step and the page script both read it that way.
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
  `integrity` hash at another version, or at none by name, is left as it is, with a warning:
  the hash is of one version's bytes, so change its version and its hash together. (One already
  at the filling version needs no change and no warning. `--runtime inline` and `--runtime none`
  do to any tag what they say.)
- A chart with no answer draws a box that says "No data yet. Run `derive-dashboards page fill`."
  On a [live page](#a-live-page) it asks for its answer instead. A chart whose answer was refused says the refusal; one the viewer could not read says so, as a
  dashboard tile does. An answer script edited by hand into something that is no answer says it
  could not be read, and the fallback stays in view.

## The commands

```bash
derive-dashboards page check weekly-ops.html --endpoint http://localhost:4317/api/dashboards
derive-dashboards page fill  weekly-ops.html --endpoint http://localhost:4317/api/dashboards \
  --header "cookie: session=..." [-o weekly-ops.filled.html] [--runtime cdn|inline|none] [--json]
```

| Flag | Does |
| --- | --- |
| `--endpoint <url>` | The dashboards handler's base. `DERIVE_DASHBOARDS_ENDPOINT` when absent. |
| `--header "name: value"` | Sent with every call, as the viewer the page is filled for. Repeat it for more than one; a name given twice sends both values. `DERIVE_DASHBOARDS_HEADERS` (a JSON object) when absent, so a secret never has to be on a command line. They go to the endpoint named and to no other address: a call the endpoint redirects is refused, not followed. |
| `--timeout <seconds>` | How long one call may take before it is ended (120 by default). |
| `-o, --out <file>` | Where `fill` writes. By default `<name>.filled.html` beside the page. It never writes over its input: the unfilled page is the source you edit. |
| `--runtime cdn\|inline\|none` | `cdn` (the default) loads the page script from jsDelivr. `inline` writes it into the page (about 880 kB; 286 kB gzipped), for a page that must open with no network at all, or before the version is on npm. `none` writes no script tag and takes out one that is there, for a page whose host loads the script itself (the open-artifact plugin does). |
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

## Checking and filling a page in Node

`derive-dashboards/page/fill` exports what the commands run, for a host's own job (Node; no
browser):

```ts
import { checkPage, fillPage } from "derive-dashboards/page/fill";

// One call to the dashboards endpoint, as the viewer the page is for: no HTTP hop.
const ask = (path: string, body?: unknown) => dashboards.call(path, { body, viewer });

const issues = await checkPage(html, ask);
const { html: filled, issues, charts, values } = await fillPage(html, ask, {
	now: new Date(), // the filledAt each answer carries
	runtime: "cdn", // or "inline", or "none"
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

## Reading and editing widgets

`pageWidgetScripts(html)` from `derive-dashboards/page/fill` lists the direct widget scripts
of each top-level data element in document order. It skips templates and nested data elements.
Each entry has the element's `tag` and `label`, the script's DOM `text`, and the `inner` source span
between its tags when both exist. `isJson` reports the declared type. To check a widget object
against the draft rules, use `parseWidget(input)` from `derive-dashboards/core/schema`.

To edit questions before validation, call `mapPageQueries(html, (query, label, name) => next)`
from `derive-dashboards/page/fill`. Return a new query object for an edit or the original to
keep it. The result holds the updated `html` and the number of widget objects read as
`widgetCount`. A change in key order alone keeps the original bytes. Run `checkPage` or
`fillPage` on the result to catch incomplete scripts, malformed JSON, and invalid queries.

## Drawing on a page of your own

`derive-dashboards/page` exports `defineDataPage({ css, words, live })`, which defines the two
elements, for a page that bundles its own scripts. `page.global.js` is that, with React, the
tiles, every chart kind and both stylesheets in one file.

A `<dd-chart>` a script puts in the page draws from the parts it has, and again whenever its
widget or its answer script is added or replaced, so an element may be given its parts after it
is in the page. To change a widget, replace its script: text edited inside the script that is
there is not seen.

## A live page

A page may hold no answers and ask for them as it opens. Each reader then sees what they may
read, read at that moment. Whatever serves the page says how it asks:

```ts
import { defineDataPage } from "derive-dashboards/page";
// The two stylesheets as text, however your bundler reads a file's text (Vite: `?inline`).
import chartCss from "derive-dashboards/charts-react/chart.css?inline";
import themeCss from "derive-dashboards/react/theme.css?inline";

defineDataPage({
	css: [themeCss, chartCss],
	// Every element that asks, in one call. Send it where you answer as the reader.
	live: (questions) =>
		fetch("/reports/answers", {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify(questions),
		}).then((answer) => answer.json()),
});
```

A page that loads `page.global.js` says the same before that script runs:
`globalThis.deriveDataPage = { live }`.

On the server, `answerPage` answers with the reader's own `ask`:

```ts
import { answerPage } from "derive-dashboards/page/fill";

app.post("/reports/answers", async (c) => {
	const viewer = await viewerOf(c);
	const ask = (path: string, body?: unknown) => dashboards.call(path, { body, viewer });
	return c.json(await answerPage(await c.req.json(), ask, { endpoint: "the admin" }));
});
```

- An element asks when it holds a widget and no answer. One that holds its answer never asks, so
  a page can be part filled and part live.
- A page is one call as it opens, for every element in it then:
  `{ lang, elements: [{ id, tag, widget }] }`. An element a script adds later asks in a call of
  its own, with whatever else was added in the same task. Back comes
  `{ [id]: { answers, text? } }`: `answers` is what `fillPage` would have stored for the element,
  and `text` is a value's words in the page's `lang`.
- `answerPage` reads what a page sends as untrusted. Each widget gets the check a page's widgets
  get. A widget that fails it, and a query the endpoint refuses, comes back as that element's
  `error`, and its tile says it: one element's failure is never another's. It runs the queries
  with `/query/batch`, 50 at a time, and reads `/meta` once for the names. It throws, before it
  asks the endpoint anything, for a question of another shape, for more than 200 elements in a
  call, and for more than 400 queries over them all.
- While a page waits, a chart is a tile loading and a value has `aria-busy` and shows an
  ellipsis in place of whatever it held, an earlier answer included. A call that fails says why
  in every element that asked: a chart in its tile, and a value as the mark for no number (–)
  with the reason in view beside it, and a pointer away. A value its reader may not see says so
  the same way, in the words a chart's tile uses, on a filled page too. An answer with no
  `main` part is no answer.
- A widget replaced while its answer is on its way is asked about again, and only the answer to
  the last question is drawn.
- An id is answered once in a call. A second element with the same id, as the page opens, is
  told so in place of an answer. `page check`, and the publish check of the open-artifact
  plugin, refuse a page whose source has an id twice; an element a script adds later under an
  id already answered is asked about as any other.
- A live page is no record. Nothing in the file says what its numbers were, it has no fallback
  tables, and with scripts off it shows no numbers. Fill a page that must be kept, cited or
  printed later.
- The questions run as the reader. Whoever may change the page decides what its readers' access
  is used to ask, and a script in the page can pass an answer on. Let only people you would show
  those answers to change a live page.

## In your admin, with open-artifact

[open-artifact](https://www.npmjs.com/package/@aniraga/open-artifact-server) keeps HTML pages
inside your own app: each in a sandboxed frame, with comments, versions, who else is reading, and
access by your own roles. `derive-dashboards/page/open-artifact` is a plugin for its server (Node):

```ts
import * as kit from "@aniraga/open-artifact-server";
import { dataPages } from "derive-dashboards/page/open-artifact";

const artifacts = kit.createArtifactServer({
	...backend,
	assets,
	sandboxOrigin,
	host,
	plugins: [
		...kit.starterKit(),
		dataPages(kit, {
			// One call to the dashboards endpoint as whoever acts on the artifact.
			ask: (actor) => (path, body) => dashboards.call(path, { body, viewer: viewerOf(actor) }),
			live: true, // off by default
			endpoint: "the admin", // what a live page says it read from
		}),
	],
});
```

You pass the kit's own module in. The plugin imports nothing of open-artifact, so the library
gains no dependency, and the plugin's one tool is built with the kit's schema library, never a
second copy. It was written against open-artifact 0.5.3, and a test in this repository runs it
on a real open-artifact server.

What the plugin does:

- **The page script.** It is written into each page that holds a data element as the page is
  served, so a page kept there needs no script tag: fill it with `--runtime none`. A tag a page
  does have is taken out as it is served, since the frame's content policy would refuse the
  CDN's. An artifact with no data element is served as it is stored, byte for byte, with no
  script of ours.
- **A check at publish.** A version's data elements are checked against the endpoint as its
  publisher (`checkPage`). A version that does not pass is refused, with each problem in the
  line `page check` prints. An agent publishing over the kit's MCP tools reads the refusal and
  fixes what it names.
- **Comments on a chart.** Each `<dd-chart>` is served with `data-anchor` (its id), which is
  open-artifact's mark for an element that takes comments, and with `role="figure"` and its
  widget's title as `aria-label`, so a comment on a chart is named by the chart. What the author
  wrote of those is kept; a chart named with `aria-labelledby` keeps that name for its readers
  and gains the label for the comment. Only the served page gains them: the stored page is as published.
- **Live pages**, where `live` is on. A page with no answers asks through the frame's own
  `artifact.call`; the plugin's `artifact_dd_answers` tool answers with `answerPage`, as whoever
  is reading, for anyone who may view the artifact. A live version is refused for export: a
  saved copy would hold no numbers.
- **Words for agents.** How to write a data page, in the kit's MCP instructions.

open-artifact's editing of text in place leaves alone any block that holds more than inline
formatting, so a sentence with a `<dd-value>` in it is not offered: change it in the source and
publish the next version.

`ask` is called with the actor open-artifact names: `{ id }`, or `null` for a reader who is not
signed in. Throw for someone your endpoint has no viewer for, and they are told what you threw.

A filled page shows what its filler could read to everyone who may open the artifact. To update
its numbers, fill the source again and publish it as the next version: the versions then keep
what the numbers were, and a comment on a chart stays on it through the chart's id.

### The look

The frame shares no stylesheet with the app around it. `hostLook`, in the browser, reads the
look off your page for open-artifact's reader to hand over:

```tsx
import type { HostContext } from "@aniraga/open-artifact-host";
import { hostLook } from "derive-dashboards/page";

<ArtifactProvider hostContext={hostLook(dark ? "dark" : "light") as HostContext} ... />
```

It carries every `--dd-*` token that has a value on the element you name (the document's root
by default), as the value it computes to, and the MCP Apps style names the frame's base rules
read. It finds the tokens your stylesheets declare, adopted and imported ones too, and those
set on the element itself or one around it, as a theme picker sets them. A stylesheet from
another origin cannot be read: its tokens are found where the browser lists them in the
element's computed style, as Chrome does. A token whose value holds a brace or a semicolon (a
data URL, say) is not carried. Call it again when the look
changes. Where there is no document (a component drawn on a server) it is the theme alone. The tokens travel as one `:root` rule in the host
context's `styles.css.fonts`, the one stylesheet that protocol lets a host hand a page. They
cannot travel as its variables: a host context with a variable name outside the protocol's own
list is refused whole, and the page then never connects. The protocol's type lists every one of
its names, which is why TypeScript wants the cast.

open-artifact's own parts (the comment rail, the version list) read the same protocol names
from your page. Map them onto your tokens where those parts are mounted:

```css
.reports {
	--color-background-primary: var(--dd-bg);
	--color-background-secondary: var(--dd-surface);
	--color-text-primary: var(--dd-ink);
	--color-text-secondary: var(--dd-muted);
	--color-border-primary: var(--dd-line);
	--color-ring-primary: var(--dd-accent);
	--font-sans: var(--dd-font);
	--border-radius-md: var(--dd-radius);
}
```

One cost to know: the script is written into the page each time it is served, so every open of
a data page carries it again (about 880 kB; 286 kB gzipped), where a page on its own caches it
from the CDN. Other artifacts on the same server do not carry it.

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
