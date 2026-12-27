# React

`derive-dashboards/react` draws dashboards and the editing around them. Everything it draws
sits on hooks you can use on their own, and every hook sits on the endpoints, so you can
replace any layer: keep `<Dashboard>`, draw your own edit bar, or skip React entirely. A Vue 3
app shows these same dashboards through `derive-dashboards/vue`: [Vue](vue.md).

## The whole thing

```tsx
import "derive-dashboards/react/theme.css";
import { createDashboardsClient, Dashboard, DashboardsProvider } from "derive-dashboards/react";

const client = createDashboardsClient<typeof dashboards>();

<DashboardsProvider client={client} viewerKey={user.id} authorName={(a) => names[a.id]}>
	<Dashboard id="default:overview" onPublish={(p) => log(p)} />
</DashboardsProvider>;
```

`createDashboardsClient(options)` takes:

| Option | What it does |
| --- | --- |
| `baseURL` | Where the handler is mounted. Default `"/api/dashboards"`. |
| `fetch` | The `fetch` it calls, for a runtime or test that brings its own. Default the global one. |
| `headers` | `() => ({ authorization: ... })`: headers sent with every request, for a host that signs in by header. |
| `schemas` | `{ answers: answerSchemas, tileLine: tileLineSchema }` from `derive-dashboards/core/schema`: check every answer of the library's endpoints against the contract before reading it, through its named methods and `call` alike (a plugin's answer is typed from its endpoint, not checked). Off by default, so the schema library stays out of the bundle. |
| `onSignedOut` | `() => void`, called when a request finds the viewer signed out: the handler's own 401 (your `viewer` found no one), or something in front of the handler turning them away (a sign-in layer's redirect, its 401 or 403). Once, until a request is answered again; never for a stopped request or the handler's own 403. Send the viewer to sign in here. |

`<Dashboard>` gives editors Edit, the edit bar (change count, Undo and Redo, Discard, Review
and publish), the review panel, History with in-place preview and Restore, and Share. Its
props:

| Prop | What it does |
| --- | --- |
| `id` | The dashboard: `default:<key>` for one defined in code, else its own id. |
| `starterLayout` | `false` offers only Add widget on empty tabs. The default suggests a layout from the viewer’s measures. |
| `editable` | `false` shows it read-only, whatever the viewer may do. |
| `refreshKey` | Optional string or number. Change it to request the active tab's tile data again. |
| `leadWidget` | Widget ID to start before other visible tiles. A focused tile or a tile named by a drill link takes priority. |
| `tiles` | How tiles sit when the dashboard is read: `"sheet"` (the default) joins them as one ruled sheet, `"cards"` keeps each a card with room between. |
| `tileHeight` | How tall a tile is when the dashboard is read: `"content"` (the default) as tall as what it holds, `"saved"` as tall as it was saved, with what it draws scrolling inside (on a phone, at most 70% of the screen). |
| `filterBar` | Options for the dashboard's filter bar: `{ shortcuts: false }` on a page with keys of its own, `{ pinned: 6 }`, and the rest in [Filters](filters.md#options). |
| `view`, `onViewChange` | The tab, filters and drill, when you keep them (in your URL, say). `onViewChange(view, { history })` says `push` for a step Back should undo. |
| `linkFor` | The link Share copies for a view; by default this page's address with the view. Where the clipboard is refused (an iframe without `clipboard-write`, plain http), Share opens a small panel with the link selected in a field to copy by hand, its start in view; Escape, Close, a press outside, focus moving out of it, or Share again closes it. Its words are `messages.linkCopied` and `messages.shareCopyByHand`. |
| `linkDropped` | What `decodeView` could not read from a link, so the page says it was left out. |
| `onPublish`, `onRestore`, `onRemoved`, `onCopied` | A publish happened; an earlier version was made the newest; an unpublished dashboard was discarded; a version was copied into a new dashboard (its id). |
| `drill`, `onDrill`, `itemLinks`, `itemHref`, `onItem`, `renderItem` | Drill-in, below. |

On an empty tab in edit mode, choose a measure and **Add starter layout** for a headline and supporting tiles. The preview shows the proposed tile arrangement and chart types before querying any data. The suggestions come from the viewer’s available fields. The source's declared default date, or its only eligible date, adds a daily trend, and a boolean or small declared category adds a breakdown. Hosts without the line or bar renderer get a table for that view. The author can also use **Add widget** to start from scratch. When a date field is available, the preview shows the dashboard period, or the widget builder’s seven-day period when the dashboard has none. All the suggested tiles are added in one undoable draft edit. Set `starterLayout={false}` on `Dashboard` to offer only **Add widget**. The first measure belongs to a source with the most available supporting views. Hosts can translate the action and its preview list with `messages.addStarterLayout` and `messages.starterPreview`.

While editing, the tab strip shows even for one tab. Add tab (after the last tab) adds one
named "New tab" and opens its name to type. Double-click a tab's name, or use the menu
button beside it, to rename it, move it left or right, or remove it; removing asks first and
says how many tiles go with the tab, and the only tab cannot be removed. Each is a draft
edit (`tab.add`, `tab.update`, `tab.move`, `tab.remove`), so Undo, Redo and the review list
cover it.

### Refresh tile data

Use a counter to refresh this board after a source update or a button press. A standalone
`<DashboardTile>` accepts the same `refreshKey` prop.

```tsx
import { useState } from "react";
import { Dashboard } from "derive-dashboards/react";

function Overview() {
	const [refresh, setRefresh] = useState(0);
	return (
		<>
			<button type="button" onClick={() => setRefresh((n) => n + 1)}>Refresh data</button>
			<Dashboard id="default:overview" refreshKey={refresh} />
		</>
	);
}
```

To refresh one embedded tile, import `DashboardTile` from `derive-dashboards/react`.
In the same button example, use the tile in place of the board.

```tsx
<DashboardTile dashboardId="default:overview" widgetId="revenue" refreshKey={refresh} />
```

The initial key loads the current view once. Changing it requests the current tile answers
with the same document, picks and access checks. Other boards keep their own answers.
Rerendering with the same key adds no request. Refresh targets tile data only. The dashboard
document has its own revalidation. A newer refresh supersedes an earlier one.

The server follows your existing cache policy. With the result cache off, refresh reads the source.
With a TTL cache, an answer can be a hit or a stale result. If a source write must appear
immediately, invalidate the affected tenant and sources on the server before refreshing the UI.
See [result caching](endpoints.md#the-result-cache).

### Answer tiles in the browser

With `local`, a pick redraws the tiles at once. The browser reads a tab's slices once: grouped
rows by day, read under the viewer's access as a tile is. It answers each tile a slice holds from
them. The server answers the rest. It is off unless both sides turn it on:

```ts
// The server
deriveDashboards({ ...options, query: { ...options.query, slices: true } });
```

```tsx
// The page
<DashboardsProvider client={client} local>
	<Dashboard id="default:overview" />
</DashboardsProvider>
```

With either one off, every tile is the server's, as before. The engine that answers in the
browser (`derive-dashboards/core/local`) is loaded only when `local` is on: an app without it
downloads none of it.

- **What is local.** Counts, exact sums (`numeric` with a `scale`), mins and maxes whose groups
  combine (`merge`), and ratios of them, by day, week, month, quarter or year. A percentile, a
  distinct count, an average and a `float` sum stay on the server (a float sum added up by day
  rounds differently from one added up by row): write an average as a `ratio` of two exact sums to
  make it local. A sum whose day of a slice passes 10^38 minor units is the server's too. A tile grouped by a
  field compared without case (`collation: "ci"`) is the server's, as its label is the least
  spelling among the rows read; a pick on such a field is local.
- **When.** The first view of a tab is the server's, as without `local`. The slices load in the
  background and answer the next pick. A pick on a field a slice does not hold, or a range past
  its days, is answered by the server while the slices for it load. Slices read for exactly these
  picks are not read again: what they cannot answer is the server's.
- **One clock.** The slices are read at one instant, floored as every read is (`cache.quantum`,
  60 seconds by default), and each local tile is answered at that instant, cut at the same row
  cap (`query.maxRows`, 5,000 by default). A tab is sent at most four times that many slice rows
  (20,000 by default), the slices of the first tiles first; a slice past it is the server's. Held slices are read again on the first pick after
  five minutes (not on a timer: an idle dashboard reads nothing, as its tiles do not), when the
  `refreshKey` changes, and when the context changes.
- **Access.** A slice is read under the viewer's access, as a tile is, with the lock and the
  host's required filters (`compose.required`). A filter control on a field the viewer may not
  read, or one through a join, is the server's: a tile with a pick on it is answered by the
  server, which refuses it or applies it as it always does. A filter the viewer writes (a
  `filters` pick, below) is asked about as a free question is, whatever `access.everyRead`
  says, and is answered in the browser only on fields the server cleared for it.
- **Drill.** A local tile drills as the server's would (a tile the server does not drill draws
  no marks to click). The click asks the server for that tile, the tile is busy until it answers,
  and the drill opens on the same group in the server's answer, wherever it ranks. If the server
  does not answer, or no longer has that group, the click opens nothing and a screen reader is
  told so (`messages.drillNotOpened`).
- **Check first.** `local={{ onMismatch }}` draws every tile from the server and tells you each
  local answer not seen to be the same: `kind: "answer"` where the two differ (floats compared to
  12 significant digits; rows compared as a set, since a host orders groups and ties its own
  way), `kind: "range"` where they were read over different ranges (the
  server's now moved on) and so were not compared, `kind: "refused"` where the server refused
  the tile (`error`), or the whole request failed (offline, signed out: each tile it carried is
  told, with the error the request failed with). `local={{ onCheck }}` checks the same way and
  is told every comparison, `kind: "same"` included, so a count of checks shows how much was
  compared. Slices that arrive after the server drew a tile compare it then, so a board opened
  and left alone is checked too. Each tile is told once. A callback that throws is reported and
  draws nothing less. Use it on a staging host before you turn local answers on.


A host with its own filter bar sends its filter as the pick of a `filters` control, which the
document declares and the built-in bar draws no chip for: a filter for each source, ANDed into
each tile as the dashboard's own filter is. The conditions on fields a slice holds are read in
the browser; the server reads the rest into the slice. A widget with `keepFilters` ("Lock
filters" in the builder) takes no filter pick, of either kind, and shows a lock mark whose hover
says so (`messages.tileKeepsFilters`).

```ts
// The document's controls
controls: [{ id: "where", label: "Filters", kind: "filters" }],

// The viewer's picks
const picks = { where: { bySource: { orders: { member: "orders.status", op: "in", values: ["paid"] } } } };
```

Such a filter holds values only (no `viewer` reference), names at most 20 sources, 200
conditions in all, and nests at most 12 deep (`WRITTEN_FILTER_LIMITS`); anything else is refused
(`PICK_INVALID`). Each field and source it reads is asked of the host's `can` as a free question
is, with or without `access.everyRead`: one the viewer may not read refuses the tile (`FORBIDDEN`).

A query provider that takes fewer groups in one read than a query may give says so with `groups`
(the time bucket among them), and slices are grouped by no more.

### Set drill motion

Set `motion` on `<DashboardsProvider>` to choose the pace of built-in dashboard transitions.
The drill dialog uses these durations.

| Mode | Open | Close |
| --- | --- | --- |
| `"normal"` (default) | 520 ms | 360 ms |
| `"fast"` | 180 ms | 120 ms |
| `"off"` | Instant | Instant |

Pass an app preference directly. A user who requests reduced motion in their operating system
gets instant transitions in all three modes.

```tsx
import { Dashboard, DashboardsProvider, type MotionMode } from "derive-dashboards/react";

function Reports({ motion }: { motion: MotionMode }) {
	return (
		<DashboardsProvider client={client} motion={motion}>
			<Dashboard id="default:overview" />
		</DashboardsProvider>
	);
}
```

Fast and off also reveal a selected tile without smooth scrolling. While a tile reloads, both
show a static progress line. Fast scales short fades and drill hover movement by half. To tune just the drill
dialog, pass a `DashboardMotion` object with optional `mode`, `openMs`, `closeMs` and
`easing`. Omitted durations use the selected mode. If you omit `mode`, the provider uses
`"normal"`. Off and reduced motion always take precedence over custom timings.

```tsx
<DashboardsProvider client={client} motion={{ mode: "fast", closeMs: 100, easing: "ease-out" }}>
	<Dashboard id="default:overview" />
</DashboardsProvider>
```

In a [custom renderer](#your-own-chart), call the React hook `useDashboardMotion()` to read
the provider's selected `mode`, `openMs`, `closeMs` and `easing`. Here `RevenueChart` is your
app's chart component.

```tsx
import { type TileRendererProps, useDashboardMotion } from "derive-dashboards/react";

function RevenueTile({ answer }: TileRendererProps) {
	const { mode } = useDashboardMotion();
	return <RevenueChart rows={answer.rows} motion={mode} />;
}
```

The hook returns the host setting as `MotionSettings`. Use a valid Web Animations easing
such as `"ease-out"`. The built-in drill falls back to its default curve if the browser rejects
a custom easing. If your chart animates with JavaScript, also check the
user's reduced-motion preference. Set `--dd-motion-fast-scale` or `--dd-motion-normal-scale`
on a dashboard wrapper or on `:root` to tune CSS effects. Filter menus and phone sheets
use their opener’s timing when they open.
The defaults are 0.5 and 1. Custom chart styles can use the effective `--dd-motion-scale`.

```css
.report-chart-mark {
	transition: opacity calc(150ms * var(--dd-motion-scale, 1)) ease-out;
}

@media (prefers-reduced-motion: reduce) {
	.report-chart-mark { transition: none; }
}
```

For data loading, choose a lead tile with `leadWidget` and set the number of widget jobs per server request with
`query.concurrency`. See [Loading a dashboard](quick-start.md#loading-a-dashboard).

### Open an editor

Edit and Resume editing show “Opening editor…” on the focused button while the server opens the
draft. Repeated clicks share that request. After confirmation, the title becomes editable and
the button becomes Add widget. A failed start shows its error beside the button. The viewer
can try again. Draft tiles read under the editor's current permissions.

### Server rendering

Until its document arrives, a dashboard says "Loading" (`role="status"`, seen and announced)
over three tile shapes. Give the provider a dashboard already read and it is drawn as its layout
at once, on the server as in the browser (React 18 and 19); the browser reads it again when it
mounts. Give it the tile answers you read too (`tiles`, by dashboard id) and each of those tiles
is drawn with its answer in the server's HTML, and the browser takes them over as they are,
with no request for them; a tile you leave out says "Loading" until the browser reads it. The
answers are for the view the page opens with: the published dashboard, its first tab, no picks.
A different opening tab, version or filter discards those initial answers. Clearing the filter later
reads the tile again. Changing the provider’s viewer key or client discards the preload. If you
pass bare tile answers without their matching dashboard document, supply answers from the same
live version and viewer. The kit cannot check a version the host omitted.

For a picture outside a dashboard (an email, a report), draw it with the chart functions and
`renderSvg`, below.

```tsx
// On the server, with the request the page is for, so each read is that viewer's:
const dashboardId = "default:overview";
const read = await dashboards.api.getDashboard({ body: { dashboardId }, request });
const widgetIds = read.document.tabs[0]?.layout.map((item) => item.widget) ?? [];
const answers = await Promise.all(
	widgetIds.map((widgetId) => dashboards.api.tile({ body: { dashboardId, widgetId }, request })),
);

<DashboardsProvider
	client={client}
	dashboards={{ [dashboardId]: read }}
	tiles={{ [dashboardId]: answers }}
>
	<Dashboard id={dashboardId} />
</DashboardsProvider>;
```

A widget whose kind no renderer draws (a typo, or `area` with only the Recharts kit's kinds
given) says so in its tile, `No renderer draws "area". This dashboard draws: number, table, list,
…`, in `messages.noRenderer(kind, kinds)`, and a development build warns of it once in the
console. It is never drawn as a table in the chart's place.

## Keep the view in your URL

A link carries the tab, the filters and the drill open, never who is looking: the person who
opens it sees what their own access allows. `onViewChange(view, { history })` says `push` for a
step Back should undo (a drill step) and `replace` for everything else. The library never
writes history itself: push or replace as it says, and show the address's view again when the
browser goes Back or Forward.

```tsx
import { type ViewState, withView } from "derive-dashboards/core";
import { decodeView } from "derive-dashboards/core/schema";

const readView = () => decodeView(new URLSearchParams(location.search)); // { view, dropped }

function SalesPage() {
	const [start] = useState(readView);
	const [view, setView] = useState<ViewState>(start.view);
	useEffect(() => {
		// Back and Forward show the view the address holds.
		const onPop = () => setView(readView().view);
		addEventListener("popstate", onPop);
		return () => removeEventListener("popstate", onPop);
	}, []);
	return (
		<Dashboard
			id="default:sales"
			view={view}
			linkDropped={start.dropped}
			onViewChange={(next, { history: step }) => {
				setView(next);
				const url = `?${withView(location.search, next)}`; // your own parameters stay
				if (step === "push") history.pushState(null, "", url);
				else history.replaceState(null, "", url);
			}}
		/>
	);
}
```

Parameters go under `dd.` (`VIEW_PREFIX`) beside your own: `withView` replaces only those and
keeps the rest of the address's query. `decodeView` checks each value's shape; `<Dashboard>` then keeps only the
tab, the filters and the drill the dashboard has and takes, and names the rest
(`linkDropped`). `examples/acme/web/main.tsx` is this recipe in a running app.

Keep `view.drill` in the view you pass back. A view rebuilt as `{ tab, picks }` drops the drill,
and the click that opened it closes again. A `view` with no `drill` key at all leaves the drill
to `<Dashboard>`: it still opens, but Back and Share do not carry it.

A drill the server has not answered yet is left out of `encodeView`'s parameters (a click names
a row of a sealed answer, not a step). The answer comes back as one more `onViewChange` with
`history: "replace"`, and the drill is in the address from then on. Keep the view in your own
state, as above, rather than reading it back from the address on every change.

### Next App Router

```tsx
"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

function SalesPage() {
	const router = useRouter();
	const pathname = usePathname();
	const params = useSearchParams();
	const [start] = useState(() => decodeView(new URLSearchParams(params.toString())));
	const [view, setView] = useState<ViewState>(start.view);
	const written = useRef(params.toString());
	useEffect(() => {
		// Back, Forward or a link changed the address: show the view it holds.
		if (params.toString() === written.current) return;
		written.current = params.toString();
		setView(decodeView(new URLSearchParams(params.toString())).view);
	}, [params]);
	return (
		<Dashboard
			id="default:sales"
			view={view}
			linkDropped={start.dropped}
			onViewChange={(next, { history }) => {
				setView(next);
				written.current = withView(params.toString(), next).toString();
				const url = `${pathname}?${written.current}`;
				if (history === "push") router.push(url, { scroll: false });
				else router.replace(url, { scroll: false });
			}}
		/>
	);
}
```

`useSearchParams` needs a `<Suspense>` boundary above the page in a statically rendered route.
`next/link` fits the provider as it is: `<DashboardsProvider link={Link}>`. `itemLinks` is plain
data, so a Server Component can pass it down.

### React Router

```tsx
import { Link, useLocation, useNavigate } from "react-router";

function SalesPage() {
	const navigate = useNavigate();
	const { search } = useLocation();
	const [start] = useState(() => decodeView(new URLSearchParams(search)));
	const [view, setView] = useState<ViewState>(start.view);
	const written = useRef(search.replace(/^\?/u, ""));
	useEffect(() => {
		const now = search.replace(/^\?/u, "");
		if (now === written.current) return;
		written.current = now;
		setView(decodeView(new URLSearchParams(now)).view);
	}, [search]);
	return (
		<Dashboard
			id="default:sales"
			view={view}
			linkDropped={start.dropped}
			onViewChange={(next, { history }) => {
				setView(next);
				written.current = withView(search, next).toString();
				navigate({ search: `?${written.current}` }, { replace: history !== "push", preventScrollReset: true });
			}}
		/>
	);
}

// React Router's Link takes `to`; the library draws links with `href`.
<DashboardsProvider client={client} link={({ href, ...p }) => <Link to={href} {...p} />}>
```

### Drill links and URL size

A drill in the address is its sealed path: a few hundred characters per step, and more for an
Other step that names many kept groups (up to 50), so a deep drill can reach a few kilobytes.
Where URLs must stay short, leave it out with `encodeView(view, { drill: "omit" })`: the
dashboard, tab and filters still go in the link, and the drill lives only in your state (Back
and Share then do not carry it). `encodeView(view, "app.")` and
`encodeView(view, { prefix: "app." })` put the parameters under another prefix.

A drill link is bound to whoever opened it. Someone else who opens it gets their own access:
the drill opens without the clicked value, at the deepest step they may read, and says "Part of
this link was left out" when it cut anything. Drill links also need the server's `secret`, the
same on every instance ([Concepts](concepts.md#secret)).

## Explore

`<Explore>` is a page to ask a new question on and keep the chart. The question is one
sentence over its answer:

> Show **[Tasks]** **[by week]** over the **[last 90 days]** split by **[status]**
> Only **[Priority is High]** **[+ Filter]**

Each bold part is a button that opens a menu under it: the number (and another, or none),
in total or by a grain, the dates (the quick ranges, or Custom), what to split by (and a
second field), each condition of the filter, and + Filter. One unit of time reads with no
word before it ("by day this month", "by hour yesterday"). A number with a filter of its own
says so ("Tasks (filtered)"), and keeps that filter when another number of the same source is
picked in its place. A split picked in place of another takes its top N, its ranking and its
Other; the other splits stay as they were. The answer is drawn under the
sentence by the same renderers a tile uses, with only the kinds that fit the question
("Line | Area | Bar"; no chooser where fewer than two fit), **Chart | Table**, **CSV**, **Options** (the time field and a comparison,
sort, calculations, how it looks, a description: a panel of the builder's sections, one open at
a time, the others a line each, with a host's own controls and Copy JSON under them), and a
row of steps to break it down
("By week", "By status"). A question with no grain and no split is one number: it is drawn
large, with no kinds, no Table and no CSV. Several numbers with neither are a table, each under
its name. Before a question the page lists every number the
viewer may ask about, a column per source, with a search, and the charts you give in `starts`.
A source the model describes (`description`, one sentence) says so under its name. Each
statistic of a quantity (`quantity` in the model) is a number of its own here and in the
sentence's menu, under its own name ("Median wait"). Where the viewer's listing could not be
read the card says so, with Try again; where it holds no number, it says that.

A condition on a field the viewer's listing does not hold reads "Built in" on the filter line,
as it does in the builder, never as its id and value; the line under the title leaves it out.

The order of the sentence's parts is fixed in this version: a host translates its words
(`messages.exploreShow`, `exploreSplitBy`, `exploreRangeLead` and the rest), not their order.

The title follows the question ("Tasks by status per week", the builder's own title) until the
person types one; emptied, it follows the question again. A chart opened from `starts` reads
under the title you gave it until the question changes, then follows the question. The head's
actions:

- **Add to dashboard** lists the dashboards the viewer can open, with a search, and **New
  dashboard** first where they may make one. A pick adds the chart to their draft of that
  dashboard (one `widget.add` on its first tab, where edit mode's Add widget would put it) and
  calls `onOpenDashboard(id, { widgetId })`. A refusal is said beside the dashboard picked,
  with the panel still open: they may not edit it, it was removed, or their draft changed
  elsewhere (read again and tried once more first). A viewer found signed out runs the
  client's `onSignedOut`. A tile reads its dashboard's dates, which may not be the ones the
  chart was explored on, so the panel says so before a pick; a chart that keeps its own
  (`display.keepDateRange`, Lock date range in the builder) is not told.
- **Copy link** copies the page's address with the chart in it. A chart over 8,000
  characters as text is too large for a link: the panel says so, and to add it to a
  dashboard to share it.
- **Start over** empties the page.
- **Save to tile**, for a chart opened from a tile of a dashboard the viewer may edit (below).
  It is then the main action, and Add to dashboard a plain one.

Without `onOpenDashboard`, Add to dashboard and Save to tile are not offered.

```tsx
import { Explore } from "derive-dashboards/react";

<Explore
	chart={startingChart} // a link's, or none
	starts={[weeklyTasks, tasksByStatus]} // charts to start from, before a question
	onStateChange={(state, chart) => keep(chart)}
	onOpenDashboard={(id, { widgetId }) => openForEditing(id, widgetId)}
/>
```

`starts` is optional: without it the page offers only the numbers to browse.

Keep the builder's whole state with `state` and `onStateChange` (as in
[Your own edit UI](#your-own-edit-ui)), or only the chart: `chart` opens a chart, and
`onStateChange` gives the chart each change makes as its second argument (none while it is
not a chart yet). Explore opens `chart` again only when you give it another one, so passing
back the chart it gave you changes nothing. No chart, after one, starts the page afresh:
Explore pressed again in your nav, or Back to an entry without one.

`builder` takes what `<WidgetBuilder>` takes for a host's own parts: `filters` (drawn on the
filter line in place of the filter's picks) and `extras` (`extras.options` alone: it is drawn
at the foot of Options, under the sections, with Copy JSON after it. The page has no sections
for `extras.measures` and `extras.groups`, so it does not take them;
[Your own edit UI](#your-own-edit-ui)), `startRange`, `copyJson`, `keptLocked`,
`favorites` (listed first when splitting, and in the steps to break it down) and `onResult`.
A new question, and the page after Start over, starts on `startRange`.

The steps to break it down offer a split by your `favorites`, then by the fields the model says
are categories: one with `values`, `tones` or `buckets`, one shown as another (`shownAs`), or a
yes or no. A field the model says nothing of may be an id, one bar for every row, so it is in
the split menu and not among the steps. The line under the title says each condition that keeps
one value, whole ("Priority is high"), then the dates the answer covers. A condition edited
from the sentence keeps its place in the filter.

On the server `<Explore>` renders nothing: the builder loads in the browser. Draw the page
around it (its heading, a placeholder of your own) so the first paint is not empty.

`onOpenDashboard` opens the dashboard in edit mode with the new tile in view:

```tsx
<Dashboard id={id} startEditing inView={widgetId} />
```

`startEditing` opens the viewer's draft once the dashboard is read, where they may edit;
`inView` opens the tab that tile is on, scrolls to it and, in edit mode, focuses its Edit. Key the dashboard by the
tile (`key={`${id}:${widgetId}`}`) so another tile added later opens it again.

### Keep the chart in your URL

Explore never writes the address. `encodeExplore(chart)` is the chart as text for a link (a
fragment or one query value), and `decodeExplore(text)` reads it back: checked by the same
schema as a draft's `widget.add`, never trusted, and none for text it cannot read or a format
version it does not know. A link carries a chart, never access: whoever opens it reads what
their own access allows. Copy link copies `location` with the chart as the fragment; give
`link={(text) => url}` for another address.

```tsx
import { encodeExplore, type Widget } from "derive-dashboards/core";
import { decodeExplore } from "derive-dashboards/core/schema";

/** The chart in the address's fragment, read again on Back, Forward and a link to this page. */
function useChartInAddress() {
	const [chart, setChart] = useState<Widget>();
	useEffect(() => {
		// The fragment never reaches a server: read it once the page is in the browser.
		const read = () => setChart(decodeExplore(location.hash.slice(1)));
		read();
		addEventListener("popstate", read);
		addEventListener("hashchange", read);
		return () => {
			removeEventListener("popstate", read);
			removeEventListener("hashchange", read);
		};
	}, []);
	return chart;
}

function ExplorePage() {
	const chart = useChartInAddress();
	return (
		<Explore
			{...(chart === undefined ? {} : { chart })}
			onStateChange={(_, made) => {
				history.replaceState(null, "", made === undefined ? location.pathname : `#${encodeExplore(made)}`);
			}}
			onOpenDashboard={(id, { widgetId }) => openForEditing(id, widgetId)}
		/>
	);
}
```

Read the address again when it changes, as above, not once when the page mounts: a link to
Explore from Explore, and Back to an entry with another chart or none, then open what the
address says. Writing the address with `replaceState` raises neither event, so a change made
in Explore is not read back.

#### Next App Router

```tsx
"use client";
import { usePathname, useRouter } from "next/navigation";

function ExplorePage() {
	const router = useRouter();
	const pathname = usePathname();
	const chart = useChartInAddress(); // above: read in the browser, and again when it changes
	return (
		<Explore
			{...(chart === undefined ? {} : { chart })}
			onStateChange={(_, made) => {
				history.replaceState(history.state, "", made === undefined ? pathname : `#${encodeExplore(made)}`);
			}}
			onOpenDashboard={(id, { widgetId }) => router.push(`/dashboards/${id}?edit=${widgetId}`)}
		/>
	);
}
```

Next keeps its own entries in `history.state`: pass it back, as above, when you replace.

#### React Router

```tsx
import { useLocation, useNavigate } from "react-router";

function ExplorePage() {
	const navigate = useNavigate();
	const { hash } = useLocation();
	// Read from the router's own location, so a link or Back to another chart opens it.
	const chart = useMemo(() => decodeExplore(hash.slice(1)), [hash]);
	return (
		<Explore
			{...(chart === undefined ? {} : { chart })}
			onStateChange={(_, made) => {
				navigate({ hash: made === undefined ? "" : encodeExplore(made) }, { replace: true, preventScrollReset: true });
			}}
			onOpenDashboard={(id, { widgetId }) => navigate(`/dashboards/${id}?edit=${widgetId}`)}
		/>
	);
}
```

`examples/acme/web/explore.tsx` is the plain-history recipe in a running app.

### Explore from a tile

```tsx
<Dashboard id="default:sales" onExplore={(chart, from) => openExplore(chart, from)} />
```

With `onExplore`, each tile gets **Explore** after Rows and CSV (and is hidden with them on a
tile too narrow for them, and while editing). It is offered only where the viewer may ask free
questions of every source the tile reads, that is where each is in their `/meta`: `view` on a
dashboard is not a grant to run any query ([Endpoints](endpoints.md)).

`chart` is the tile as a free query that reads the same numbers the tile showed: the
dashboard's filter for that source, its locks on that source, the viewer's filter picks and
dates, all as the chart's own filters and range (`exploreFrom` in `derive-dashboards/core`),
in each query of the widget where a kind of your own has more than one. A pick or a lock that
does not reach the tile's source as a free query is not carried, nor is a time zone of the
dashboard's own (a free query is read in the host's zone); `from.left` names each one, and
Explore shows them as "Not carried over: …" under its head. `from.dashboardTitle` and
`from.widgetTitle` name where it came from ("From Sales · the Revenue tile"); without them the
page says "From a dashboard tile".

One known gap: Explore chooses the dates in the library's own order (the widget keeping its
own, the viewer's pick, the dashboard's, the query's). A server that sets
`compose.datePrecedence` composes its tiles in another order, which the page is not told, so
there a tile and the chart explored from it can read different dates.

Hand `from` to `<Explore from={from}>`. Where the viewer may edit that dashboard, the head
gains **Save to tile**: one apply of `widget.update`, and a `setQuery` for each query that
changed, to their draft, then `onOpenDashboard(id, { widgetId })`. The filters carried from the
dashboard are known by their ids and are not written into the tile (it takes them from the
dashboard already), and the tile keeps its own dates unless they were changed in Explore. A
chart explored and saved with only its kind changed leaves the stored query as it was.

The dashboard's filters go on narrowing the chart whatever its own filter matches by. Where
the person sets Match to any, their own conditions become one group that matches any of them,
beside the dashboard's, which every row still passes (`carriedApart`). So the chart in Explore
reads what the tile will read once saved, and none of the dashboard's filters is written into
it. A display option the chart no longer has (a bar's, once it is a table) is taken off the
tile too.
`from` is not in the link. Keep it with the entry of the history it belongs to (the state
given to `history.pushState` when Explore opens, read back on `popstate` and on load), so
Back, Forward and a reload show Save to tile where that entry had it; the Acme example does
(`examples/acme/web/explore-entry.ts`).

## Drill-in

A click on a bar, a point, a table row or a number opens what is behind it: broken down by
another field, over time, or as the list of items, each item one click from its page in your
app. It works with no setup, and every part can be replaced. Each level is the one below it
plus defaults.

What opens says so under the pointer. A chart's tooltip ends in "Open details"
(`messages.drillHint`). A headline number, the line under it and the value of a table cell are
underlined, as a link is, in their own ink: the value alone, not its bar, its small chart or
how it moved. A touch screen has no pointer to say it under, so a tile's Rows button stays in
sight there.

### 1. As is

Drill-in is on by default. `drill: false` on `deriveDashboards` turns it off for the whole
server: answers carry nothing to drill, the drill endpoints refuse (`DRILL_DENIED`), and a tile
shows no drill and no Rows. `<Dashboard drill={false} />` turns it off for one dashboard, and
`drill: false` on a source or field in the model keeps that source or field out.

```tsx
<Dashboard id="sales" />                                    // drill is on, with no props
<Dashboard
	id="sales"
	itemLinks={{ order: "/orders/{id}" }}                     // rows become links, by source
	itemHref={(item) => (item.key ? `/orders/${item.key.id}` : undefined)} // or decide each link; undefined: no link
	onItem={(item, { event }) => openPreview(item)}           // plain left click; Cmd-click still opens the link
	onViewChange={(view, { history }) => keep(view, history)} // push or replace: see Keep the view in your URL
/>
<Dashboard id="sales" drill={false} />                       // off
```

A mark opens a modal that grows out of its tile: the tile lifts off the page, a picture of it grows from where it stood and fades, and the modal comes in as one column. It is one width whatever it opened from: 720 pixels, or the room the window has where that is less, centred. From the top: a row that names the tile and holds the arrows along its marks, Share and Close, and stays in place as the column scrolls; a picture of the tile, so the mark stays in view among the others while what is behind it is read: the tile's own chart wherever it reads there (a chart that fills its box, as columns or a line over time, drawn 152 pixels tall; a chart with a height of its own, as bars lying down or a heatmap, at that height where it is no more than two fifths of the sheet), and otherwise the tile's marks as a row of columns, the one the drill is of at full strength, each a button that moves the drill to it (a chart too tall to draw again, a table's rows, a number's trend; a table over time and the whole is its rows, each group over the range, not their weeks). A tile with one mark, or a list of records, has no picture. A sheet under 668 pixels of full height draws the picture smaller (a filling chart 120 tall), and one under 520 draws none; then the steps before, the field's label over the step's name, the value with its share under it and the step's dates, the views as tabs, and the view. Everything under the top row scrolls as one, the tabs staying under the top row. The sheet's top edge is where a full-height sheet's is and never moves; it opens at full height, and once its first answer has landed it is as tall as what it holds (never shorter than 400 pixels), its bottom edge easing to a new height only when an answer lands, never for a loading state. From there it only grows: a shorter answer leaves it as tall as it was, so stepping along a chart's marks does not move its bottom edge up and down. A new step starts at the column's top. The mark that was clicked is the one at full strength in the chart on top (a chart's other bars or columns fade back; a table's row is marked), and a click on another mark there moves the drill to it; its arrow keys go along its own marks. Where one place on a chart holds several values (a stack's parts, a group's columns), only the one clicked keeps its strength; along lines that cross a period, only the clicked line's point is lit. The Recharts tiles do the same in their own way: a bar tile fades back every bar but the one clicked, and a line tile keeps a dot on the point. A drill opened from a link (Share, a reload) was clicked nowhere on the page, so its tile marks the row the drill's first step names: the one row with the step's values in the step's fields. Where no one row is so named (a step of Other, a value the tile shows under another name), it marks none, and the header names the step all the same. While the step shown is the mark itself, the top row counts the marks beside it ("2 of 8"), with a button to the one before and the one after (on a phone, and in a panel a host places, beside the step's field); the arrow keys do the same from anywhere in the panel that has no use of its own for them. They follow the order the tile reads its marks in (bars ranked by value), stay on the view open, and are one step of history: Back leaves the drill. A step deeper has no such count: its neighbours are the rows of the breakdown it was opened from, which Back shows. `--dd-drill-panel` sets how wide the column is, in any length, up to the room the window has. A view that needs the width (every field of the rows, a comparison) widens the column to as wide as the window allows, with no chart on top. A tile scrolled out of the window, or on another tab, is not where the modal comes from: it rises where it rests. Escape, Close, or a click outside sends the modal back into its tile and returns to the dashboard. A reader who asks for less motion (`prefers-reduced-motion`) gets none. On a phone a first tap on a chart's mark shows its value and a second tap on the same mark opens the drill; so does the tooltip's own line ("Open details"), which under a finger is a button. This is one rule in every kit (`tapOpens`), the Recharts tiles included; a mouse click or a key opens at once. There the drill opens as a sheet at the foot of the screen, with the value and a button, View details, and the details it opens are the whole screen; a tile's Rows button opens them at once. It is part of the view (`view.drill`), so the page's address holds it, a link to it opens it,
and Back walks up a step when you push on `history: "push"`. The dashboard's own Share
button is under the modal while a drill is open, so the modal's head has Share too: it copies
the same link, the drill in it, and is left out wherever the dashboard's is (a dashboard not
yet published). The library never writes history itself. Rows on a tile opens its
drill on Records (`by: "items"` in the API). That tab is named for what its rows are, with how many ("Sessions 2,114"): the source's noun, except for a count with a condition of its own ("Times picked", `summary.conditional`), which counts some of the source's rows and is named by its own label. A number tile is its number, which the header says large, with nothing on top, and the tile's title is said once, as the heading: the top row does not say it again, nor for a tile's Rows. Each part of a formula on Explanation is written as its own column writes it (`operand.column`): a rate as a percent. The panel's header names the step: its field, its value large under it, then the value with what it counts and under it its share with what the whole is ("58% of 3,654 in this chart"), then its dates. The name takes focus as the drill opens, with no ring. The steps before it are listed above it, each with what it held where the reader came through it, each a way back. Over time is one of the views everywhere, its grains its By choices, read only when its tab is opened. A Breakdown offers its fields as buttons on one line, the one drawn in solid ink; those the line has no room for are in a menu at its end ("More"), so none stands alone on a second line. A field with more values than it draws has a search: a button until it is wanted, then a field at the line's end, which Escape clears and then shuts. Each row has its name, its bar in a column of its own, its value, and its share of the step where the rows add up to it (a count, a sum: what core's `addsUp` says of their column), in whole percents ("<1%" for a part too small to round to one). A rate's bar is that much of a whole, not of the largest row. The rows end in no total: the step's value is at the panel's head. The rows' tab is named for what the rows are, with how many ("Sessions 2,114"), and is "Records" where the source names no noun. It shows how many rows are loaded and their sort order. Summary pairs each record name with one comparable field, using the measure when present and otherwise the first eligible field in Records column order (the host can set `records.columns`). All fields expands the same records into a table that takes the modal's whole width, at the size the modal already is, using the whole screen on a phone; a field the drill's path fixes has no column, since it is the same on every row and the header says it. The record name stays pinned while the other columns scroll. Back returns to the summary on the same page. Once more than 100 records are loaded, both layouts show up to 100 at a time. Previous page and Next page browse loaded records without fetching. Show more fetches the next batch and reveals its first new record. `<DashboardsProvider link={Link}>` makes every link the library draws use your
router's link component.

For an all-time metric, Over time initially charts the last twelve months and labels that window separately from the all-time headline. Set `messages.drillTrendWindow` to translate this caption. In Over time, arrow keys move between periods. On a touch screen, tap a period to read its value. If details are available, tap again or choose Open details. Trends with more than 400 periods open on the latest page. Earlier pages retain the same grain and vertical scale. All periods can be inspected. Only the first 1,500 rows of an answer are eligible for a deeper drill. For longer answers, the trend prompts the viewer to narrow the filters.

A table can give a group label its own group comparison: every measure of the row, regrouped by other fields. (This is not the period before, which a query reads with `time.compare` and a number tile shows under its value.) At registration the host gets a warning if a key falls outside a string dimension’s declared choices. Other values may still occur in the data and are matched exactly. For example, set the widget's
`display.comparisons` to `{ Discount: ["shown.coupon", "shown.plan"] }`. Clicking
**Discount** groups all the tile's measures by coupon. Expanding one coupon groups its
offers by plan. Clicking a number in the same row still opens that measure's usual drill.
Keys match raw values in the first grouping column exactly, including case. Boolean keys are `"true"` and `"false"`. JavaScript numbers use `String(value)`: `1200` matches `"1200"`, and `0.0000001` matches `"1e-7"`. If the driver supplies decimal text `"1200.0"`, that row matches `"1200.0"`. Exact-number cells use the digits in their `v` field. A key may be absent
from the current results. Rows with a missing grouping value or an unconfigured value have a plain
group label. Their measure cells keep their usual drill actions. Each group comparison uses the entire selected row.
On a table grouped by offer type and plan, **Discount · Basic** compares coupons for discount offers on Basic.
Both fields must be available for breakdown and differ from the row’s grouping fields.
For free-text dimensions, set `drill: { prefer: ["coupon", "plan"] }` on the `shown` source.
In a standalone TypeScript variable, use `as const` on the field tuple or annotate it with
`ComparisonFields` from `derive-dashboards/core`. With a typed model, use `ComparisonFields<DimensionId<typeof model, "shown">>` to check names and require distinct fields when assigning a tuple. To check an entire inline display, use `satisfies DisplayOf<"table", DimensionId<typeof model, "shown">>` on the object.

When registering a dashboard in server code, catch `DashboardDocumentError` from `derive-dashboards`. Its `dashboardKey` identifies the dashboard, and each entry in `issues` gives a path and message. A misspelled field in the first Discount grouping, for example, points to `widgets.<id>.display.comparisons.Discount.0`.

Both levels keep the selected group's filters, dates and viewer permissions. They show
the ten leading groups by the first measure, any remaining groups under Other, and a
total computed over the selected rows. Calculations that require the original tile's total
or previous period stay on the original tile.

The panel loads the first time a drill opens, so a dashboard no one drills never loads it. In
the panel, a Breakdown of a field with many values has a search box; a ratio's records have an
"Only <numerator>" filter and a badge on each row in the numerator; a formula's Explanation opens
each measure it reads; and on a tile that reads the period before, the Breakdown shows now,
before and the change. A number tile that reads the period before says how the number moved
against it, under the number: which way (an arrow, and the word for a screen reader), by how
much, from what, and over which period when it is the one just before ("↑ 14.49% from 3,189 in the
13 weeks before"). An amount's change is said as a share of where it was, a rate's in points
("↑ 2.2 pts from 41.8%"), and from nothing, or where the share is too small for its decimals
or a hundredfold and more (10,000%), as the amount ("↑ 17 from 0"). A rate's change is to a
hundredth of a point ("↑ 0.01 pts"), and a smaller one reads "↑ less than 0.01 pts", never "0 pts".
`display.changePlaces` on the tile sets the decimals of either, over the provider's `percentPlaces`. Where the measure (or the calc) says which way is
better (`better: "higher"` or `"lower"` in the model), the arrow and the size are in the good
colour for a change for the better and the danger colour for the worse, marked
`data-better="true"` or `"false"`, and the word is said too: the arrow's `title`, and in the
mark's name ("Sales up 14.49% (+462, better) from 3,189"). Where it does not, they stay in ink. The change as it is, is a pointer away and in the
mark's name: an exact amount's with every digit it holds ("+462", "+1.23456789" where a cell
would write 1.23, "+$27,000.50"), a rate's in points ("+2.2345 pts" where the line says 2.2),
and a float's by the digits its two values are written in, rounded to the twelve figures a
float keeps (0.30000000000000004 less 0.1 is 0.2) and written by its power of ten under a
trillionth. A column of floats is held to those twelve figures though its values be whole
numbers; a count or an exact amount is exact however large. Two floats that differ only past
their twelfth figure did not move ("No change from 0.3"). What the number was is written as
the headline over it is, in whole units from a thousand up, so the two read on one scale. A
number a custom source sent as text is read as the headline reads it. A value that is no
number (NaN, an infinity), a move past what a float holds, or a rate's move that no float
holds, gets no arrow: the line says only what the value was ("Before: 5"), and nothing when
that is no number either. The mark's name sets the measure off from a line that did not move
("Revenue: No change from 3,189"). The
period is named only when it is the one just before, which is the answer's own period moved
back a whole number of days: it ends where the answer's starts, or, for an answer that runs
to now and so stops partway through its last day, as far short of there as the answer is
short of whole days (yesterday up to this hour, against today so far). A period that stops
short of an answer that is whole is not named, nor one of another length (four days before a
single day, 91 days before 92); only a month, of 28 to 31 days, may differ from the month
before it, by up to three days. A click
on the line drills the period before. Its words are whole sentences a translator can reorder:
`messages.changeSeen({ size, was, days })` is the line after its arrow, with the size set apart
wherever the sentence puts it; `changeSaid({ way, size, exact, was, days })` is the same for a
screen reader, with `better` (`"better"` or `"worse"`) when the measure says which way is
better; `changeNone({ was, days })` is the line when nothing moved; `changeUp`,
`changeDown`, `changeBetter`, `changeWorse`, `changePoints` and `changeUnder` are the words
inside them.

### 2. Place the parts

```tsx
<Dashboard id="sales" onDrill={(event) => { event.preventDefault(); setDrill(event.state); }} />
<DrillPanel
	state={drill}
	onStateChange={(next) => setDrill(next)}
	title="Revenue by stage"
	itemLinks={itemLinks}
	renderItem={(item, helpers) => <MyRow item={item} href={helpers.href} />}
	actions={<MyButton />}
/>
<DashboardTile dashboardId="sales" widgetId="byStage" />     // one tile on a record page, with its drill
```

`onDrill` runs before the drill opens. Call `event.preventDefault()` in the handler itself, not
after an `await` or in a timeout: once the handler returns, the dashboard opens its own panel.

To open the dashboard's own drill in a panel of your page, in place of its modal, give it the
panel's element: `<Dashboard id="sales" panelIn={panelElement} />`. It is the same drill, its
state the view's, with its notes, the arrows along the marks beside it, its link and the mark it
opened from lit, drawn flush and full height in the element. Pass `null` while the element is not
mounted. A `<DrillPanel>` placed apart from the dashboard has none of those: they are the
dashboard's.

The dashboard's other panels (the review, the history, the steps, the filters, Add widget) open in
the same element, so the page has one side panel. `useDashboardEditor("sales", (e) => e.panel)` says
when one is open, and `closePanel()` closes it.

A drill's state (`DrillState`, from `derive-dashboards/core`) is plain JSON with its own origin,
so it opens anywhere: in your drawer, on a page of your own, from a link.

`<DashboardTile>` keeps its drill itself, or takes it from you, as an input does:

```tsx
const [drill, setDrill] = useState<DrillState | undefined>();
<DashboardTile
	dashboardId="sales"
	widgetId="byStage"
	state={drill}
	onStateChange={(next, history) => setDrill(next)} // keep it in your URL the same way
/>
```

`<DrillPanel>` takes `state` and `onStateChange`, or a controller you already hold, so your own
header can read the same drill the panel shows without asking the server twice. Its head says
which tile it is of. `useDrill({ ..., trendGlance: true })` also
reads the step over time beside the view shown, for a surface of your own with room to draw
it (the dashboard's modal does not): it reads it as `d.glance` (a view like Over time's: its
`answer` holds a row a period) with `d.glanceLoading` while it is on its way, so you can hold
its place, and `d.setGlanceGrain(grain)` reads it at another grain for the step shown. `d.summaryAt(steps)` gives the summary of an earlier
step where the reader came through it (what the steps above the title say each held), and
undefined for a step a link jumped past:

```tsx
const d = useDrill({ state: drill, onStateChange: (next) => setDrill(next) });
<MyHeader count={d.summary?.itemCount} />
<DrillPanel controller={d} itemLinks={itemLinks} />
```

The panel is exported lazily: it loads the first time it renders.

#### Your own chart

A renderer of your own gets `drill` in its props when drilling is on; spread
`drill.props(row, entry)` on a mark (it gives `onClick`, `onKeyDown`, `role`, `tabIndex`,
`data-roving` and an `aria-label`, or undefined for a mark that does not drill). `entry` names
the line (`m1`) when the answer has more than one.

A renderer that throws (one refusing an answer of a shape it does not draw) takes down only its
own tile: the tile says "This tile could not be drawn." (`messages.tileFailed`, in your words
when you pass `messages`) in the error state a refused query shows, and every other tile and the
dashboard go on. The error itself, a `ChartInputError` too, is a developer's: the provider's
`onError` is told of it for your error log, and React writes it to the console; the viewer never
sees it. `onError` gets one object (`TileError`): the `error`, the tile's `widgetId` and `kind`
(the renderer that threw; the builder's preview is `"preview"`), and React's `componentStack`:

```tsx
<DashboardsProvider
	client={client}
	onError={({ error, widgetId, kind, componentStack }) => {
		log.error(error, { widgetId, kind, componentStack });
	}}
>
```

The tile tries again when its answer, its widget or the renderers change.

A tile's marks are one tab stop together, as a grid is in React Aria, whatever drew them: a
table, a list, a number and its period before, or a renderer of your own that spreads
`drill.props`. Tab reaches one mark and leaves the tile on the next press; the arrow keys move
between marks (Up and Down by row in a table, Left and Right along it), Home and End go to the
first and the last of a table row (Ctrl+Home and Ctrl+End to the table's), Enter or Space opens
one, and Tab comes back to the mark last moved to. The tile's Rows and CSV buttons are its last
line, one arrow press past its data, so a tile is one tab stop. The tile does this (`Roving`,
exported for a page of your own); each mark comes with `tabIndex: -1` and the tile makes one of
them reachable.

```tsx
function MyBars({ answer, drill }: TileRendererProps) {
	return answer.rows.map((row, i) => <rect key={i} {...drill?.props(row)} />);
}
```

`toSeries(answer)` and `rowAt` (from `derive-dashboards/react`, with no chart kit attached;
`derive-dashboards/recharts` re-exports them) map any chart kit's point back to its row:
`toSeries(answer).rowAt(point, seriesKey)`. `drill.open(row, entry)` then opens it from that
kit's own event, ECharts, Nivo or Visx alike.

While a drill is open, `drill.isOpen?.(row, entry)` says whether a mark is the one it opened
from, so a renderer can keep that mark at full strength beside what is behind it, as the
built-in tiles do (a table's row carries `data-open`). It is optional in the type, as
`compareGroups` is, so a `TileDrill` built by hand before it existed still fits: call it with
`?.`. With `<Chart>` from `derive-dashboards/charts-react`, pass it on as `held`, which fades
the other bars or columns back and keeps the value's stop lit as a pointer over it would.
`held` is asked of each of the chart's values, so map a stop back to its answer row the way
your `onSelect` does, and keep the function stable (`useCallback`), since the chart looks for
its held value again whenever it changes: A renderer that draws its marks in another order than the answer's rows (ranked, sorted by the reader) says so with `drill.order?.(marks)`, each mark by its row and its line, first to last: the drill's count and its Previous and Next follow it. `<Chart>` gives the scene it drew to `onScene`, whose `hover.stops` run in the picture's order.

```tsx
// rowOf is your own: the place in answer.rows of the row a stop stands for.
const held = useCallback(
	(stop: HoverStop, item: HoverItem) => drill?.isOpen?.(rowOf(stop), item.key) === true,
	[drill],
);
<Chart draw={draw} held={held} onSelect={(stop, item) => drill?.open(rowOf(stop), item.key)} />;
```

For a split line chart, pass `onSeriesSelect={(key) => drill?.openSeries?.(key, entry)}`
to open one series over the displayed period. `key` is the series key from `toSeries(answer)`,
and `entry` is its measure or calculation column ID. With the keyboard, select a point with the arrow keys and press Shift+Enter to open the series. Use `messages.chartSeriesShortcut` to translate that instruction. On an unsplit line, use
`drill?.openAll(entry, { by: "trend" })`. A press on a plotted point opens that bucket.

A host stylesheet can select the dashboard while its drill is open with
`.dd-dashboard[data-drill-open="true"]`. Elements inside it that open a drill carry `data-drill`.

A picture drawn without `<Chart>` gets the same fade from `heldNodes(scene, stop)` in
`derive-dashboards/charts`: scene nodes to draw over the picture, as `litNodes` gives a lit
stop's. Where a stop has several values and some are held (one part of a stack), pass them as
a third argument, `heldNodes(scene, stop, items)`, and only their own bars are left clear.

A custom table can open a group comparison, all of a row’s measures together. Pass the original answer row or its zero-based index in `answer.rows` to `drill.compareGroups`. When copying, filtering or sorting rows for display, keep the source index. For a previous-period row, pass the original row from `answer.compare.rows`. Equal values can occur in both periods. A closed row returns `undefined`.

```tsx
const compare = drill?.compareGroups?.(row, { by: "comparison", member: "shown.coupon", thenBy: "shown.plan" });
return compare ? <button type="button" onClick={compare}>Compare coupons</button> : null;
```

What `toSeries` draws, so a kit of your own draws the same: key columns in any order give the x
axis (the first) and the series (the rest, combined: "Design · High"); points and series are
keyed by raw values, so two that read alike stay apart. Each series has an `axis`: values in a
second unit (dollars beside counts) are `"right"`, to read on their own scale. What a chart
cannot draw (a third unit, or more values than a split draws) is in `notDrawn`; say so under
the chart, as the built-in charts do, rather than drop it. Every point carries its place as
`point["#"]`, so a tooltip finds its exact cell with `rowAt(point["#"], series.key)` and formats
that cell, not the float it plots.

Helpers for that, all from `derive-dashboards/react`:

- `pointText(answer, drawn, { point, series }, format)` is the answer's own cell behind a point,
  written as its column writes it; `pointCell(answer, drawn, { point, series })` is the cell
  itself. Both are undefined where no row stands behind the point.
- `cellDigits(cell)`, from `derive-dashboards/core`, gives a cell's number as plain decimal text
  ("12.50"): an exact cell's digits, a float's shortest digits, or a driver's decimal text.
  Undefined for a cell that is no number. Use it to add cells up without a float.
- `valueColumns(answer.columns)` is the values `toSeries` draws, in order: the calcs when there
  are any (what the widget was built to see), else the measures. A split draws the first.
  `isValue(column)` says whether a column is a value (a measure or a calc) rather than a field
  the rows are grouped by.
- `toSeries(answer).xAt(point)` is a point's raw x cell (what the point is of, however it
  reads), and `.isOther(point)` says whether the point is the values a limit folded together,
  to draw it grey and last.
- `formatInstantAt(text, grain, locale, timeZone)` names the bucket an instant starts, at its
  grain, in a zone: "Nov 9" for a day or week, "Jul 2026" for a month, a date and clock time
  for an hour. It reads text time as core does (`parseTextTime`); a text core refuses
  ("2026-02-30") comes back as it was sent, as does `formatInstant`'s.
- A renderer's props carry `timeZone`, the zone its answer's days are cut in. Pass the props as
  `formatCell`'s format and an instant, and an hour's bucket, are written in that zone, as the
  tile's drill writes them: "Mar 11, 2026, 8:00 AM". The hour a clock change repeats says which
  of the two it is, "1:00 AM EDT" and "1:00 AM EST", on a chart, in a table and in a drill
  alike. With no zone in its format (`formatCell(cell, column)` on a page of your own), an
  hour's bucket stays as it was sent, an instant: there is no zone to read it in that a server
  and a browser would agree on. `formatBucket(label, grain, locale, { timeZone })` is the one
  namer of a bucket behind it: given the zone it names an hour the same way, and with none it
  leaves an hour as sent too.

Four things a renderer reads and never works out:

- **Whether a column's values add up.** Ask `addsUp(column)` (from `derive-dashboards/core`)
  before you stack or sum the parts of a split, and never guess from a format. It reads the
  column's `additive`, which every measure and calc of an answer says. A measure says it by
  the model's merge rule: `true` for a count or a sum, whose parts make a whole; `false` for
  an average, a rate, a percentile, a minimum, a maximum or a distinct count. A calc says it
  by its formula: `true` for one value that adds up, times or over a constant (a share of
  the total, whose parts add up to within the rounding of each cell); `false` for a rate, a
  constant offset, a previous value, and a sum or difference of two entries (gross less
  refunds has no value in a part with no refunds, so that part would be left out whole). The
  parts are the groups of one time bucket: a share of its bucket adds up across them, which
  is what a chart stacks, and not across the buckets. There is one rule for an answer that
  does not say (one from an older server, met while a deploy rolls out): `addsUp` is false,
  so it is never stacked or summed.
- **What a column is.** Every column has a `role`: `"time"`, `"dimension"`, `"measure"` or
  `"calc"`. Read it with `roleOf(column)`, never from the first letter of the column's id.
  (`roleOf` also reads an answer made one release back, which has no roles, so a page loaded
  while a deploy rolls out still draws.)
- **Time, as instants.** When the x axis is time, `toSeries(answer).buckets` holds each point's
  bucket, in the points' order: `{ label, from, to, partial? }`, with `from` and `to` as
  instants. Draw a time scale from them; `point.x` is only the bucket's name. `partial` is
  `"end"` on a bucket the answer's range stops inside (the week still running), `"start"` on
  one it starts inside, or `"both"`: its value is not the whole bucket's, so a chart can mark
  it rather than draw it as a fall. The server works both out by the dashboard's calendar,
  clock changes and week start included (`answer.time`, and `answer.compare.time` for the
  period before). `lastBucketOpen(answer)` says whether the last row's bucket is still
  running, which is the one the built-in charts mark.
- **A series' colour.** Each series has a `slot`, its place in the palette, and it follows the
  series, not where it is drawn. Pass the renderer's `slots` prop to
  `toSeries(answer, format, slots)`. In a chart split by one field, a value of that field then
  keeps its slot whatever else is drawn: a filter that removes one series repaints no other,
  and every tile inside one `<Dashboard>` agrees, because they share one book of slots. A tile
  drawn on its own keeps a book of its own; provide `SeriesSlotsContext` (a `seriesSlots()`)
  to share one across views of your own. A field whose values the model declares
  (`values: ["todo", "doing", "done"]`) places them in the model's order, the same on every
  load. Any other field's values take a place the first time they are drawn and keep it while
  the page is open; after a reload they are placed again, so declare the field's `values`, or
  set `display.colors`, to fix a colour for good. A chart split by two fields places each
  pair of values, and series that are measures go by position. A value of a field your chart
  colours that is no series (a category of your own chart) asks the book as a split of that
  field does, so it wears the colour the split's series wears:
  `splitSlot(slots, [column], [cell])` (no slot for Other). `chartColors(series, size)`
  turns the slots of one chart into palette colours: two series of a chart share a colour
  only when it has more series than the palette has colours. The price of that: once a page
  has drawn more values of a field than the palette has colours, two values whose slots are a
  palette apart want the same colour, and in a chart that shows both the one placed later
  takes a free colour. That value's colour then depends on what else its chart shows, so a
  filter or another tile can change it. Up to a palette of values per field, a series' colour
  never changes. Other has no slot: it is always `--dd-other`.

#### What the built-in charts draw, and how they read without sight

| Shape | Drawn as | Limits |
| --- | --- | --- |
| One key, one or more values | a line or bars per value | two units at most: the first on the left axis, the second on the right; a third is named in `notDrawn` |
| Two or more keys, one value | bars split by the second key ("Design · High"): stacked, Other on top, where the value adds up (`addsUp`); side by side where it does not (an average, a rate) | the first value is drawn; the rest are named in `notDrawn` |
| No key | not a chart: use `number` or `table` | — |

A series takes the colour of its slot, `--dd-series-1` to `--dd-series-6` (Other is always
`--dd-other`), or a widget's own `display.colors` by series label; two series of one chart
share a colour only past six. A line's dash goes by where it is drawn, not by its slot.
Color is never the only thing that tells series
apart: lines also differ by dash (four patterns: the fifth line repeats the first's), the
legend shows each line's dash, and every value is in the chart's table. Bars differ by colour and
place in the stack, in the legend's order. A chart that needs more than four lines to tell apart
without colour reads better as a table widget.

The built-in palette holds each of its six colours, and Other's grey, at 3:1 on the card in both
themes, and keeps every pair apart in normal and simulated colour vision.

Every chart carries a visually hidden table of what it draws, with a caption ("Weekly work, a
line chart of 12 points"), a header per series and each value formatted from its exact cell, so a
screen reader reads the chart with its table keys. The drawn picture is hidden from screen
readers, so its tick labels and shapes are not read as noise. The table is not in the tab order:
a keyboard never walks every value.

With drill on, the marks that open are one list and one tab stop, however many there are: Tab
reaches the list, the arrow keys (and Home, End) move between marks, Enter opens one. On a
calendar the arrow keys move to the square drawn that way: a day, or a week. The chart
outlines the mark that has focus. Pointing at a mark of a chord, a loom or a slope chart, whose
marks cross, fades every other mark back, so the one pointed at is seen whole. With drill off there is nothing to open, and nothing in the tab
order. A renderer of your own can do the same with `drill.props` and its own table.

To make a drill's state from an answer yourself (a chart outside `<Dashboard>`, a link of your
own), call `drillFrom(origin, answer.drill, { row, entry })`. Use a row index, or `{ previous: i }`
for a row from the period before. For a group comparison, supply its view in the same options.
A closed row returns `undefined`.

```tsx
const state = drillFrom(origin, answer.drill, {
	row: index,
	view: { by: "comparison", member: "shown.coupon", thenBy: "shown.plan" },
});
if (state) setDrill(state);
```

### 3. Headless

```tsx
const d = useDrill({ state, onStateChange: (next, history) => setDrill(next) });
// d.summary (value, clicked value, item count, share, what it can show), d.path (breadcrumbs;
// a step over several fields has `value: null` and one crumb per field in `parts`; a crumb
// marked `instant` holds a moment, text to write as a date and time in the dashboard's zone),
// d.view, d.setView(view), d.open(selection), d.back(), d.goTo(step), d.close(),
// d.shown (the view's answer), d.items { items, more(), hasMore, loadingMore }, d.status, d.retry(),
// d.openEntry(entry) (a formula's measure, as its own drill)
```

No markup or styles of ours. A view the drill cannot show says why: `d.summary.can.items` is
`{ ok: true }` or `{ ok: false, code, reason }`, and the panel shows `messages.drillReasons[code]`,
so a host translates every reason with the rest of `messages`.

`<DashboardsProvider viewerKey={session.userId}>` keeps each person's drill answers apart in the
provider's cache: a new key starts empty, so a person who signs in after another never sees
their drill.

`memory={answers}` keeps the answers lately drawn past the provider's own life. Make it once for
each viewer with `createAnswerMemory()`: a dashboard left and opened again is drawn at once, while
its tiles are asked for again.

`percentPlaces` sets the decimals (0 to 6) of every percent that asks for none of its own: the shares a chart
works out, a calc with no `places`, a change. With `percentPlaces={1}` a tile reads "67.0%" beside
"4.5%"; left out, a percent has two at most, as any number ("67%", "4.5%", "14.49%"). A measure, a calc or a table's column still has
the last word with its own `places`, and an axis keeps its short ticks.

`deferTiles` reads a long dashboard as a person moves down it: the tiles on screen and the two
screens below, then each as a scroll nears it. Without it a tab asks for all its tiles, those on
screen first.

`opening={response}` starts a dashboard before the page's code has loaded: a `fetch` of
`/dashboards/open` from the page's head, or its promise
([how](quick-start.md#start-before-your-pages-code-has-loaded)).

Register your server once to type items by source:

```ts
declare module "derive-dashboards/react" {
	interface Register {
		server: typeof dashboards; // what deriveDashboards(...) returned
	}
}
// itemHref, onItem and renderItem then get `Item`: item.source === "order" narrows item.key
// to the order key's columns. ItemFor<typeof dashboards> is the same type, without registering.
```

### Item links

Items are `{ source, id, key?, values }`. `id` is stable for the same row and viewer's tenant;
`key` is the source's key, for links, unless it is hidden. A link template per source
(`itemLinks`, on the server, the React UI or the MCP tools) names two parts, each encoded for a
URL:

| The source's key | `{id}` | `{key.<column>}` |
| --- | --- | --- |
| One column, `["id"]` | The key's value: `/orders/{id}` gives `/orders/1042` | The same value: `{key.id}` |
| Compound, `["org_id", "number"]` | The values as JSON: `["o1",1042]`, encoded | One value: `/orgs/{key.org_id}/orders/{key.number}` |
| Hidden (`records.key: "hide"`, a key column is sensitive, or a hidden field is on a key column) | An opaque id sealed by the server; no link is built | No link is built |

A key value that is empty builds no link either. `itemLinks` is checked when the server starts:
a source the model lacks, a template that is neither a path starting with one `/` nor an `http(s)`
URL with its host written out (so `//host/{id}`, `javascript:`, `data:` and any space or control character are refused), a part other than `{id}` or `{key.<column>}`, or a `{key.<column>}` not in that
source's key stops it with the problem named. `ItemLinksFor<typeof model>` (from `derive-dashboards/core`) types a map you keep
elsewhere.

`itemHref(item)` decides each link itself and wins over the template: return a string for that
item's link, or `undefined` for no link on that item (its row still opens `onItem`).

What a drill shows, and what it never does, is in [Concepts](concepts.md#drill-in).

## Your own edit UI

`useDraft` is the viewer's draft of one dashboard. Requests run one after another, each
against the draft the one before returned, so quick edits never collide.

```tsx
import { useDraft, useReview } from "derive-dashboards/react";

function MyEditor({ id }: { id: string }) {
	const edit = useDraft(id, (closed) => closed.published && toast("Published"));
	const review = useReview(id, edit);
	if (edit.draft === undefined) return <button onClick={() => edit.start()}>Edit</button>;
	return (
		<>
			<span>{edit.draft.changes.length} changes</span>
			<button disabled={!edit.canUndo} onClick={() => edit.undo()}>Undo</button>
			<button disabled={!edit.canRedo} onClick={() => edit.redo()}>Redo</button>
			<button onClick={() => edit.apply([{ type: "meta.set", title: "Weekly ops" }])}>Rename</button>
			<button onClick={() => review.open()}>Review</button>
			{review.preview === undefined ? null : (
				<MyReview review={review} />
			)}
		</>
	);
}
```

| `useDraft(id, onClosed)` | |
| --- | --- |
| `draft` | The draft: `doc`, `changes` (what it changes, for a person to read), `steps` (how many edits Undo can step back), `revision`. |
| `start()`, `apply(commands)`, `discard()` | Open the draft, apply edits (all or nothing), drop it. |
| `undo()`, `redo()`, `canUndo`, `canRedo`, `lastStep` | Step back and forward through every edit; `lastStep` is what the last Undo or Redo did (`{ commands, redone }`), for saying so. |
| `status`, `busy`, `error` | Saving, saved, or what went wrong in words. |
| `type(commands, step)`, `flush()`, `unsent` | An edit being typed: drawn at once, sent after a pause, one step of Undo for each `step`. |
| `asking`, `retryApply()`, `giveUp()` | Why an edit waits for an answer: `"both"` changed the same thing, or the draft was `"closed"` elsewhere. Keep this one, or the other. |

An edit is kept until the server has it: through a lost connection, and with the provider's
`viewerKey` through a reload. Where the draft moved on in another window, the edit is made again on
the draft as it is now, and a person is asked only when both changed the same thing.

`useDashboardEditor(dashboardId)` gives the same actions to anything under the provider: a header,
a menu, an agent's panel. With a second argument it reads one part of the state, and draws again
only when that changes: `useDashboardEditor(id, (editor) => editor.saving)`. A host's own header
goes in `<Dashboard header={Header}>`, given `{ dashboardId, doc, editor, filters }`, and its own
library of widgets in `addWidget`, given `{ onAdd, onPlace, onClose }`: `onAdd(kind)` starts a new
one of that kind, and `onPlace({ widget, size })` adds one the library made whole. `builder` passes
the builder's options, or `{ page }`: a component of the host's own that a widget is built on in the
builder's place. It is given the widget, its `id` and `onSave(widget, { size, also })`, where
`also` is what the host keeps beside the widget (`ext`), saved in the same step.

A page whose own filters make the provider's `context` is drawn above the provider. Wrap it in
`<DashboardEditors>`, and `useDashboardEditor` works in the page and under the provider alike.
`refresh()` reads the dashboard again after the page changed it some other way.

`publish()` publishes the draft from a Save of the page's own, or for an agent. Where there is
something to decide (someone else published since, or a change no longer applies) it opens the
review instead, and resolves to `false`.

`apply(commands)` changes the dashboard, one step of Undo, and opens the draft where there is none.
Give it a function to make the commands of the document as it is by then: `apply((doc) => [...])`.
It suits a page with settings of its own on the document (`ext.set`). While someone types, pass
`{ step: "a name" }`: each change is drawn at once and the run of them is one step. `read()` is the
document at this moment, with edits that are not drawn yet.

| `useReview(id, edit)` | |
| --- | --- |
| `open()`, `close()`, `preview` | What publishing would do now: `changes`, and over a newer version `since` (what others published), `refused` (what no longer applies), `overlaps` (the caller's changes to a part of a widget the newer version also changed) and `publishedBy`. |
| `drop(...commandIds)`, `putBack(widgetId)` | Drop changes that no longer apply or overlap, or put a removed widget back. |
| `publish()` | Publish exactly what the preview showed. If someone published in between, the preview refreshes in place and `moved` says so. |

The pieces `<Dashboard>` uses are exported too: `EditBar`, `ReviewPanel`, `HistoryPanel`,
`StepsPanel`,
`VersionBar`, `Panel`, `ChangeList`, `FilterBar`, `Tile`, `WidgetBuilder`, `DrillPanel`. The
editing parts (`EditBar`, `ReviewPanel`, `HistoryPanel`, `VersionBar`, `WidgetBuilder`) and
`DrillPanel` load their code on first mount, so a viewer who only reads never downloads them:
each draws nothing on the server or until its code arrives.

`WidgetBuilder` starts a new widget on the search for its measure, with the kinds the provider
can draw in sight over a sketch of the one picked: a kind may be picked before the measure or
after, and either order comes to the same widget. A kind draws what its name says, or the
builder says over the preview what it still asks for and offers it, one press each. A line, an
area or small multiples picked for values with nothing beside them are drawn over time at
once, at the grain their range reads best at (a day for a month, a week for a quarter, a month
for a year); a person who then asks for the whole period keeps it. A bar or a list of one
value, a heatmap short of two fields and a funnel short of steps are offered the first fields
to group by, and the widget's dates where those would do. A funnel drawn over time is offered
the whole period, since it has no time axis, and so are a parts bar, a density, a scatter, a
slope, an interval, a chord and a loom; each of those with no field is offered one, and a chord
or a loom with one field a second. A calendar with dates at another grain is offered them by
day. Group by, opened with no field yet, is the search for one.

`WidgetBuilder` also sets how a tile looks, under Options: a number's main and second figure
and its target, a table's bars, shading and closer rows, a list row's parts and link, a bar's
mark to read against, its goal, its level, its names inside and its shading, a line's level and
fill, an area's shares, small multiples' own scales and columns, a parts bar's names under it,
an interval's low, high, line and words, a scatter's fit, panels, levels and pictures, a loom's
words for its sides, amounts in full, the tile's own dates and what it says with no data. It offers only the entries the server lets each option name,
and drops an option whose entry is removed from the query or that a new kind does not take:
colours go with a change to a kind that draws none, and a table's comparisons with a change to
any other kind, or where the server would refuse them. So the widget it saves, copied as JSON
into a dashboard in code, starts. A host's own `display` keys are kept as they are, and a
host's own kind keeps every option but the ones the builder edits for other kinds.

Beyond adding and removing, the builder edits what a query has. A measure opens on its own
name (the tile's column and the title then say it), the rows it alone counts (a filter of its
own, which leaves the other measures as they are), and a grip to move it among several. Over
time compares with the period before or the same period a year before. Sort and rows, once the
query groups by a field, puts the rows in order of one entry, either way, and keeps the first of
them. The line under the title is the widget's description.

A group opens on its own name too, which its column then says, beside its top values. A
number's target is an entry of the query or a figure typed in its place (a calc of that one
number under the option's own id, `target__figure`, which goes when the target names an entry
again). A condition on a field the viewer's listing does not hold is kept as written. A host adds its own controls to a section with `extras`: `measures`, `groups` and
`options` are each given the builder and drawn under the kit's controls, to add an entry the
meta does not list (`b.addGroup(member, { params, label })` for a member that takes a parameter,
with the name it should show) or to keep an option of the host's own.

A measure opens on how its values are written too: `places` (0 to 6 decimals) and, for a
duration, `durationUnit` (day, hour, minute or second), which every table, headline and label
then writes it by. Compare with takes a count of units back (`time.compare: { back: 4, unit:
"week" }`) beside the period before and the year before; a span whose ends both land on one
short month's last day (March 30 to 31, back a month) keeps its length from there. A group can hide its empty values (a
"has a value" condition on its field), where the builder edits the filter. `keptLocked` locks
the parts of a filter the builder cannot edit, for a host whose measures are defined by one;
`onResult` is told each answer the preview draws. `favorites` (`{ members, heading, toggle? }`) lists a
host's favorite fields first in the Group by search, each row with a star that calls `toggle`. A
dimension whose values have no total that adds up says `total: false` in its hints; the builder
then asks no Total row when grouping by it. `copyJson={false}` hides
Options' Copy as JSON. A figure typed for a target is a calc of that one number that reads as the
tile's main value (`readsAs`): in its unit and, for a percent of one, typed as the percent (60)
and kept as the fraction (0.6), once the preview has drawn that value. It carries `typedFor` (the
option it was typed for): only such a calc is the builder's to change or remove, so a host's own
calc is never taken for one, whatever its id. A favorite this person may not change (`canToggle` returns false)
shows a plain star. Under `places`, a change too small for them still says which way it went and a
value that is not zero never reads as zero.

The provider's `components` take parts a host draws. `TileMenu` (`{ widgetId, widget,
exportRows? }`) is drawn after a framed tile's own actions: `exportRows()` gives the rows the CSV
file holds, the header first, where the tile offers one. Where a tile's head is too narrow for its
buttons they fold into one menu of the kit's (`messages.tileOptions(title)`). To have one menu
there, give `TileActionsMenu` in place of `TileMenu`: it takes the tile's own `actions` too (Rows,
CSV and Explore, each `{ id, label, name, disabled, run }`), and must list them, since the buttons
of a narrow tile then fold into it. Either is for reading: while a dashboard is edited, a tile has
the kit's menu instead. `TileMark` (the same first two
props) is drawn beside the tile's title, and `ValueIcon` (`{ dimension, value }`) before a
dimension's value in a table's rows and a drill's records (a logo, an avatar); either draws nothing
where it returns null. `RecordValue` (`{ member, value, text }`) draws one field of a listed record
in place of the kit's words for it. `RecordTools` (`{ view, complete, fields, showFields, find, readAll, children }`)
is drawn wherever the kit lists records, over a drill's and in a tile that lists its own, for a host's own search, sort, columns or file: `view.items` are the
records read so far, `complete` says they are all there are, and `children(view, changed)` draws what
the tools leave of them, with `changed` true where some are left out. To search or sort the
whole list, read or not, call `find.set({ search?, order? })` with what `view.can` says the list
offers; `find.updating` is true while the rows shown are still the last ask's. `readAll({ signal?,
limit? })` gives every page from the first, as searched and sorted, for a file: a page marked
`truncated` says more rows match than the list can page through. Draw `children` always and in
one place, so the list keeps its page and focus as more is read. `FilterBar` replaces the whole filter bar (see [Filters](filters.md)).

The kit's own controls can be a host's too, so the builder, the drill, notes and the filter bar
look like the rest of the app. Each one given replaces the kit's control everywhere it appears;
leave one out to keep the kit's.

| Slot | Props | Replaces |
| --- | --- | --- |
| `Select` | `SelectProps`: `label`, `items` (`{ id, label }`), `chosen`, `onPick(id)`, `className?`, `id?`, `describedBy?` | Every single choice: the builder's grain, comparison, units, sort and display entries, a drill's "More" fields, a filter's "is / is not" |
| `Input` | `InputProps`: an `<input>`'s props and its ref | Every text, number, date and search field |
| `Textarea` | `TextareaProps`: a `<textarea>`'s props and its ref | Every note and formula box |
| `Checkbox` | `CheckboxProps`: `checked`, `onChange(checked)`, `children` (its words), `className?`, `describedBy?` | Every tick box in the builder |
| `Popover` | `PopoverProps`: `anchor`, `open`, `onClose`, `label`, `role?`, `className?`, `children` | Every panel the kit opens under a button: filter panels and menus |

What a host's control must keep:

- `Select` gets plain string ids. Call `onPick` with one of the `items`' ids; the kit reads it back
  to its own value and ignores an id it did not give.
- `Input` and `Textarea` take the kit's ref: the kit focuses and selects through it. On React 18
  wrap the component in `forwardRef`; on React 19 a plain `ref` prop works.
- `Popover` closes on Escape and a press outside by calling `onClose`, and gives focus back to
  `anchor`. A kit menu in it focuses its own chosen item.
- The drill is a modal `<dialog>`: the rest of the page is inert while it is open. Any host
  control that draws in a portal (a `Popover`, a `Select`'s list) must portal into the open
  `<dialog>` that holds it, else into `<body>`.
- An item's id may be the empty string (an "Automatic" choice). Map ids to values your select
  accepts, and back, as below.

```tsx
import * as Select from "@radix-ui/react-select";
import { useRef } from "react";
import type { Components, SelectProps } from "derive-dashboards/react";
import * as Ui from "@/components/ui";

function HostSelect({ label, items, chosen, onPick }: SelectProps) {
	const trigger = useRef<HTMLButtonElement>(null);
	// Radix takes no empty value: prefix each kit id, and take the prefix off a pick.
	const value = (id: string) => `v:${id}`;
	return (
		<Select.Root
			value={chosen === undefined ? undefined : value(chosen)}
			onValueChange={(picked) => onPick(picked.slice(2))}
		>
			<Select.Trigger ref={trigger} aria-label={label}>
				<Select.Value placeholder={label} />
			</Select.Trigger>
			{/* Inside the drill's dialog, the list is drawn in it. */}
			<Select.Portal container={trigger.current?.closest("dialog[open]") ?? undefined}>
				<Select.Content position="popper">
					<Select.Viewport>
						{items.map((item) => (
							<Select.Item key={item.id} value={value(item.id)}>
								<Select.ItemText>{item.label}</Select.ItemText>
							</Select.Item>
						))}
					</Select.Viewport>
				</Select.Content>
			</Select.Portal>
		</Select.Root>
	);
}

const components: Partial<Components> = {
	Select: HostSelect,
	Input: Ui.Input, // forwardRef on React 18
	Textarea: Ui.Textarea,
	Checkbox: ({ checked, onChange, children }) => (
		<label className="flex items-center gap-2">
			<Ui.Checkbox checked={checked} onCheckedChange={(on) => onChange(on === true)} />
			{children}
		</label>
	),
};

<DashboardsProvider client={client} components={components}>
	{children}
</DashboardsProvider>;
```

A list tile with `display.records: true` lists its records in place, with no Rows or CSV.

A host can hold the builder's state, to keep it in an address, undo a change, or let an agent
make one: pass `state` and `onStateChange`. `builderState(widget)` makes the state of a widget
(of none, an empty one) and `builtWidget(state)` is the widget it saves, undefined until it has
a measure. A host that saves with a button of its own leaves `onSave` and `onCancel` out, and
the header is the title alone. A host whose engine filters in its own words passes its editor
as `filters`: it is drawn over the preview in place of the Filters section, and the host keeps
what is picked in the query's `params`, so the preview reads with it and the widget carries it.

```tsx
const [state, setState] = useState(() => builderState(widget));
<WidgetBuilder state={state} onStateChange={setState} filters={<MyFilters />} />;
```

An editor of your own reads the same rules, from `derive-dashboards/core`, so it never restates
them:

| Export | What it says |
| --- | --- |
| `displayOptionsOf(kind)` | A kind's options and each one's type (`"boolean"`, `"text"`, `"texts"`, `"colors"`, `"comparisons"`). A kind the library does not draw, a misspelt one among them, has only the shared options: check the kind against `DISPLAY_OPTIONS` first. |
| `SHARED_OPTIONS` | The names of the options every kind takes. |
| `namesValues(kind, option)` | Whether an option names a measure or a calc of the widget's query. |
| `entryNamed(query, name)`, `entriesNamed(query, value)` | The entry a name means, and the entries an option's value names, read as the tiles and the server read them: an entry's own id first, else the id its column has in an answer. |
| `comparisonsByQuery(query, comparisons)` | Whether a table's query takes comparisons at all, and which of them it refuses. |
| `refusedDisplayOptions(widget)` | The options that name what is no value of the widget's query. |
| `TITLE_MOST` | The most characters a dashboard's, a widget's or a tab's title holds. |
| `signOf(column)` | The `Intl.NumberFormat` sign option a column's numbers are written with, for a number writer of your own. |

## Lists

A `list` widget draws each group of its answer as a line: an avatar, a title, a subtitle and one
number, each line a link into your app. A row that folds groups (Other, a total) is not a line. It is for the short to-do lists on a dashboard ("not
read yet", "waiting on you"). `display` names the query's entries; every key is optional.

```ts
{
	kind: "list",
	title: "Most revised",
	queries: { main: { kind: "aggregate", source: "version", measures: [{ id: "m0", measure: "version.count" }],
		dimensions: [{ id: "t", member: "version.artifact.title" }, { id: "s", member: "version.artifact.shortId" }],
		order: [{ id: "o", by: "m0", dir: "desc" }], limit: 5 } },
	display: { title: "t", subtitle: [], meta: "m0", href: "/a/{s}", empty: "Nothing revised yet." },
}
```

With no `display`, the first group is the title, the other groups the subtitle, and the last
value the number. A `display` that names no `subtitle` gets every group the row does not show
elsewhere (as its title, its `meta` or its `avatar`), so a time said at the row's end is not
written again under its name; `subtitle: []` is a row with nothing under its title. `href` replaces each `{entry}` with that row's value; a row without one drills
like a table row, into the value at its end: the one `meta` names, or, where `meta` names a
group (a time, say), the row's last value. Links go through `<DashboardsProvider link>`. A row that ends in a time
(`meta` naming a time dimension with no grain, such as when a session was saved) says how long
ago it was, in the reader's language ("41 min. ago", "3 days ago"), kept up each minute, with
the time itself as its `title`; from a week away it is the date and time as written anywhere.
In a narrow tile a brief end (a number, "41 min. ago") keeps its place at the end of its row,
and a long one goes under the row's words. Any widget's `display.empty`
replaces "No data" when its answer has no rows, and a line, bar or parts chart's `display.colors`
(`{ Failed: "var(--red)" }`) colors a series, or a part, by its label.

`display.calendarTimezone` (`"Europe/Paris"`) counts one widget's days in a zone of its own, over
the dashboard's: its ranges, its buckets and the drill of each. `display.compareQueries` names
other queries of the widget (`["lastYear"]`) whose values are drawn beside `main`'s: each is
planned and read under the viewer's access as `main` is, their rows are joined on their groups,
and a mark of one opens a drill of its own query.

The options of the built-in kinds are typed (`DISPLAY_OPTIONS` in `derive-dashboards/core`):
every kind takes `keepDateRange`, `keepFilters`, `empty`, `calendarTimezone` and `compareQueries`; `line`, `bar`, `area`, `multiples`, `parts` and
`number` take `colors`; `bar` takes `against`, `goal`, `around`, `namesInside`, `shade`, `striped` and `valueLabels`, `line` takes
`around`, `between`, `fromZero` and `joinGaps`, `area` takes `share`, `multiples` takes `ownScales` and `columns`,
`parts` takes `namesUnder`, `scatter` takes `fit`, `corners`, `panels`, `image`, `across` and
`up`, `interval` takes `low`, `high`, `reference` and `intervalLabel`, and `loom` takes
`fromLabel` and `toLabel`; `heatmap`, `funnel`, `calendar`, `slope`, `density` and `chord` take
only the ones every kind takes (see [Charts](#charts)); `number` takes `value`, `secondary`,
`target`, `changePlaces` (the decimals its change is written to, 0 to 6) and `full`; `table` takes `bars`, `heat`,
`dots`, `parts`, `trend`, `change`, `compact`, `comparisons` and `full`; `list` takes `title`, `subtitle`, `avatar`, `meta` and `href`. An edit that sets or changes one to the wrong
type is refused (`EDIT_REFUSED`, with a `DISPLAY_INVALID` issue naming the option), and a
dashboard defined in code with one stops the server. At startup, the error carries
`code: "DOCUMENT_INVALID"` and an `issues` list with the paths to fix. An option stored before options were
typed is left as it is and never blocks an edit of something else;
`displayOf(kind, widget.display)` gives a renderer the typed options and leaves out one stored
with the wrong type (of `colors`, only the colours that are not text). In a dashboard defined
in code an option a built-in kind does not take (`agaist`) does not compile and stops the
server, naming the one it most likely meant; an edit leaves one alone. A kind of your own keeps
its own options, unchecked.
`sharedDisplay(display)` gives the options every kind takes (`SHARED_OPTIONS`),
`answerIds(widget)` (from `derive-dashboards/react`) turns a name a display option gives an
entry into the id its column has in the answer, and
`entryAliases(query)` the id each entry of a widget's query has in an answer, for a renderer of
your own that reads an option naming an entry. `/meta/schemas` lists each kind's options as JSON
Schema under `display`. `DashboardList` lists `default:` dashboards (the
ones your server registers in code) under "Built in", above the ones made in the app.

## Numbers

A number tile shows one value large: a calc of the period asked for when its query has one (a
rate, a share), else its first value. Never, unasked, a calc that reads the period before: a
change from it is written under the number, and its value alone
(`{ ref: "sessions", of: "previous" }`) is a figure like any other, shown where the widget
names it. `display.value` names the query entry to show large
instead, and `display.secondary` puts a second, smaller figure under it beside that entry's
label, so one tile reads "5,838" with "30% Save rate" beneath it where two tiles were needed
before.

The large value is a headline: an amount or a plain number of a thousand or more is set in
whole units, rounded ("$1,487,340" for 1,487,340.03). The value in full (an amount with
cents to two places, a whole amount with none) is its `title`, and, when the
headline rounds it, also in the page (`.dd-number-full`): the headline's description for a
screen reader, shown under it while it has focus. What opens its rows is named by its measure
and the number as it is seen ("Revenue $1,487,340"), and its period before by the measure too
("Revenue up $340.03 from $1,487,000"). A rate is written as its cell in a table is ("25.24%"; a whole rate stays "25%"). What the value
was in the period before is written the same way as the headline ("down 0.5 pts from 25.7%",
"up 14.41% from $1,300,001"). Smaller values, durations and a currency written to three places
are written as everywhere else. `display.full: true` writes the large value in full whatever
its size, for a unit price whose cents matter. A tile of your own can
write a headline the same way with `formatHeadline`, exported beside `formatCell`. Both take a
cell, its column from the answer, and the renderer's own props for the locale and words:

```tsx
import { formatHeadline, type TileRendererProps } from "derive-dashboards/react";

function Headline(props: TileRendererProps) {
	const column = props.answer.columns[0];
	return <strong>{formatHeadline(props.answer.rows[0]?.[0] ?? null, column, props)}</strong>;
}
```

```ts
{
	kind: "number",
	title: "Sessions",
	queries: { main: { kind: "aggregate", source: "session",
		measures: [{ id: "sessions", measure: "session.count" }, { id: "saved", measure: "session.saved" }],
		calc: [{ id: "rate", formula: { op: "*", args: [{ op: "/", args: [{ ref: "saved" }, { ref: "sessions" }] }, { lit: 100 }] }, format: "percent", label: "Save rate" }] } },
	display: { value: "sessions", secondary: "rate" },
}
```

An entry is named as the widget's query names it (`"rate"`), or by the id its column has in an
answer (`"c1"`); a name that is both is the query's own. Only a measure or a calc is a figure.

Every number the kit writes, in a headline, a table, a chart's labels, tooltip and live text,
its reader table and its axis, is written by one rule, core's one writer of numbers, which the
plain charts (`derive-dashboards/charts`) write by too. A number is written to its column's
places (two, or its currency's own) while rounding to them moves it by no more than a tenth of
itself; a smaller one keeps its first two figures, so 0.0049 reads "0.0049" and 0.0051 reads
"0.0051", never "0.01". A number that is not zero is never written as zero, and a larger
number never reads as the smaller. An amount with no cents drops them ($1,200, $4.50). A
percent follows the same rule: two places at most (67%, 14.49%), and its first two figures where
those would not hold it (0.006%). An axis tick has three figures, short (1.25K, $1.5M); money stays short at any
size ($15,000T), where a plain number past a thousand trillion is written by its power of ten.
Every negative is written with a true minus (−12.5, −$205.35), in the place the locale writes
its sign. A change (a calc that sets the period before against this one, as a change or a
difference does) is written with its sign whatever it is a change of: +3.2%, +2.32, +$340.03,
and nothing as 0. An answer's column says so as
`signed: true`, beside its `format` and not inside it, so a column of your own writes a change
with `formatCell(2.32, { ...column, signed: true }, props)`. A calc that is only the period
before's value (`{ ref: "m1", of: "previous" }`) is a value, not a change: its column has no
`signed` and reads as `m1` does, so a table writes "145" and "33%" under "30 days before",
never "+145" and "+0.33".
`formatCell`, `formatTick` and `formatHeadline` follow both rules.
A tie rounds half away from zero (0.125 at two places reads "0.13", −0.125 "−0.13"), on screen and in every exact quotient the server computes.
Naming the query's one calc as `secondary` leaves the measure large. A change against the
period before (a `signed` column) is written once, under the number: it is not
drawn again as the second figure.

A number over time asks for its whole: `time: { grain: "week", whole: true }` (the widget
builder sets `whole` on a number with a grain). The tile then reads every figure (the large
value, its second figure, its change and what it was in the period before) from the whole
range, `answer.whole` and `compare.whole`, and the large value opens the whole's rows. Before,
a number with a grain showed its first bucket. Its rows by bucket are left for a small trend
beside the number: `NumberTile` takes a `course` (any React node), laid at the right of the
large number in `.dd-number-course`, at its middle (under it in a tile under 280px wide), with
the lines under the number at the tile's whole width, and
`headlineColumn(props)` gives the column shown large as a column of the rows by bucket, with
its index, for the trend to draw. The chart kit's trend takes the widget's own colour for its
measure, as a chart of it does: `display: { colors: { "Offers shown": "var(--dd-series-2)" } }`,
by the measure's label. A tile's CSV writes the whole's rows after the rows by bucket, under
the word for a total.

`display.target` names the entry the number fills toward: a goal, or a limit where the measure
is better lower. It is a calc of a constant most often, read from the same row as the number
(the whole range's with `time.whole`), and is never itself the number shown large
([Levels and goals](concepts.md#levels-and-goals)). A line under the number says how much is
reached, "72% of Goal 500", and the chart kit draws a ring in the small trend's place: the trend
gives way, so the tile says one thing. Past a limit the line reads "112% of Budget 40,000, over"
in the danger colour (`data-over="true"`), and the ring's arc is the bad colour. Only an amount
that adds up or a share fills: for an average or a percentile, a target of zero or less, or a
value below zero, the line says only where the number stands ("Over Target 4 hr") and the trend
stays. A target read in another unit than the number is dropped: no line, no ring.

```ts
{
	kind: "number",
	title: "Tasks closed, last 30 days",
	queries: { main: { kind: "aggregate", source: "task",
		measures: [{ id: "n", measure: "task.done" }],
		calc: [{ id: "goal", formula: { lit: 500 }, label: "Goal" }],
		time: { dimension: "task.closedAt", range: { last: 30, unit: "day" } } } },
	display: { target: "goal" },
}
```

The line's words are `messages.targetShare({ share, label, target, over })` and
`targetStands({ way, label, target })`, `way` being `"over"`, `"under"` or `"at"`. A number tile
of your own reads the two figures as the tile does with `numberTarget(props)`, and hands
`NumberTile` its own ring as `course` with `ring` set, which lays it in a square of the trend's
height.

## Tables

A table tile draws the rows and columns of its answer: the groups, then Other and the total
under them. Its header is small and muted and stays in sight while the tile scrolls; words keep
to one line and are cut with an ellipsis (a cut text's whole self is its title), and numbers
are never cut. The first column of words takes the room the numbers leave. Yes and no are
quiet badges, and a value that is missing is muted. A group with no value is named as that
where it is the row's name ("No owner"). In any other column it is a dash, so the words do
not repeat down the column; they are the cell's `title` and what a screen reader is told.

A column of amounts or plain numbers is set in whole units, as a headline is, when every value
in it is a thousand or more (or nothing): "$821,016" over "$326,403", and a total that reads
as the headline above it does. The value in full is the cell's `title` once the pointer is over it, and a CSV keeps every
digit. A column with any smaller amount is not rounded at all, so no small amount loses its
cents and no amount is whole beside one that is not: each is written as a cell writes it
anywhere, an amount with no cents without them ($1,200 beside $19.99); percents, durations and a currency written to three places
are written as everywhere. `display.full: true` writes every column in full. A cell of a
column of changes (a calc that reads `previous`) whose calc says which way is better is marked
`data-better="true"` or `"false"` by its own sign and drawn in the good or the danger colour,
with the word for a screen reader after the value; no change and no value are left plain.

A click on a column's header sorts by it for that viewer: values largest first, words A to Z,
then the other way round, then the answer's own order again. Other and the total stay under
the rows, a row with no value is last either way, and amounts are compared by their digits
where a float cannot tell them apart. Nothing is saved; the order a dashboard opens in is its
query's. A group that is a number is written as one, to the right and never cut, and sorts as
one; a number a driver hands over as text sorts by its size too, and a cell that is no number
is last either way. A table with a subtotal between its groups is not sorted.

A table widget accepts the following `display` options.

| Option | Does |
| --- | --- |
| `bars: ["revenue"]` | Draws a bar in each cell of those query entries, as long as the value is beside the column's largest. A percent no row takes past the whole is measured against the whole. Other's bar is grey, a value below zero is in the warning colour, and the total has none. A column with an amount too large for any float (past about 1.8 × 10^308) draws none. A column whose values fall on both sides of zero draws from a centre line, below. |
| `heat: ["rate"]` | Shades each cell of those entries by where its value stands between the column's least and most, darker for more; in two hues when the values fall on both sides of zero, below. |
| `compact: true` | Draws the rows closer together. |
| `columnSettings: { revenue: { label: "Income", width: 160, places: 0, hidden: false } }` | How each column is shown, by its query entry: its name, its width in pixels, how its numbers are written and whether it is out of sight. Edited from its heading. |
| `columnOrder: ["orders", "revenue"]` | The columns in order. One not named comes after those that are. |
| `comparisons: { Discount: ["shown.coupon", "shown.plan"] }` | Opens the selected row grouped by coupon. The optional second field expands each coupon by plan. |

```ts
{
	kind: "table",
	title: "Revenue by plan",
	queries: { main: { kind: "aggregate", source: "order", dimensions: [{ id: "plan", member: "order.plan" }],
		measures: [{ id: "revenue", measure: "order.revenue" }, { id: "orders", measure: "order.count" }],
		total: true } },
	display: { bars: ["revenue"], heat: ["orders"], compact: true,
		comparisons: { Pro: ["order.region"] } },
}
```

The example groups Pro orders by region when the viewer clicks **Pro**. For a free-text region,
include `"region"` in the order source’s `drill.prefer`.

A column whose values fall on both sides of zero (Other and the total left out) is read around
zero, with no option to set. Its `bars` start from a line down the middle of the column: right
for a value above zero, left for one below in the warning colour (Other's in its grey), each as long as the value
beside the column's largest size either way. Its `heat` shades in two hues, `--dd-series-1`
above zero and `--dd-series-2` below, each paler toward zero. It turns on the values, not on
the column being a change, so a margin or a balance that dips below zero draws so too, and a
percent that crosses zero is measured against its largest size, not against the whole. A column
of one sign draws as before.

A table draws more than numbers in a value column when its widget asks:

| Option | Draws |
| --- | --- |
| `bars` | a bar beside each value, as long as the value beside the column's largest |
| `heat` | each cell shaded by its value, darker for more |
| `dots` | each value as a dot on a scale the column shares, with a tick where the total row stands: how each row compares with all of them. For a rate or an average, which is a place on a scale and no length. The scale ends on a round number no value is past (rates of 41% at most are read on a scale to 50%), and the total row is the tick alone |
| `parts` | two values, one a part of the other (accepted, of shown), as one bar in the whole's column: as long as the whole beside the column's largest, the part filled inside it. Either may be named first; two values of which neither is a part of the other on every row draw nothing. The two colours are keyed in the two columns' headers |
| `trend` | a small chart of each row's time buckets before its number: columns for a value that adds up, a line for one that does not |
| `change` | how each value moved against the comparison period, after the value: an arrow and how far (points for a rate, a percent of where it was for an amount), in the colour of better or worse where the measure says which is which, and the whole of it in words a pointer away and for a screen reader |

`trend` needs a query over time that also asks for its whole (`time.grain` and `time.whole`):
the table then has one row for each group over the whole range, not one for each bucket, and the
buckets are what the small charts draw. `change` needs `time.compare`, and over time buckets
`time.whole` too. The builder offers each only where the query has what it needs, and asks for
the whole itself when a table over time ticks its first small chart.

```ts
{
	kind: "table",
	title: "Offer performance",
	queries: { main: { kind: "aggregate", source: "offer",
		dimensions: [{ id: "type", member: "offer.type" }],
		measures: [{ id: "shown", measure: "offer.count" }, { id: "taken", measure: "offer.accepted" },
			{ id: "rate", measure: "offer.acceptRate" }],
		time: { dimension: "offer.shownAt", range: { last: 13, unit: "week", includeCurrent: false },
			grain: "week", whole: true, compare: "previous_period" },
		total: true } },
	display: { trend: ["shown"], parts: ["shown", "taken"], dots: ["rate"], change: ["rate"] },
}
```

Known gaps: a small chart is for the eye (it is hidden from a screen reader; the buckets' own
numbers are in the tile's rows), and a table over the whole sorts and exports the rows it
draws, while Rows and CSV open the buckets.

`bars`, `heat`, `dots`, `parts`, `trend`, `change`, and a number's `value` and `secondary` name a measure or a calc of the
widget's query, by its own id or by the id its column has in an answer (`"m1"`, `"c1"`). A name
that is no value of the query is refused where a display is checked (a dashboard in code at
start, an edit when it sets the option), with the names it could be; one stored before is
ignored by the tile. On a dashboard written in code, `display: { ... } satisfies DisplayOf<"table">`
has the compiler catch a misspelt option or one of the wrong type.

A table fits the room it has, which it measures, since no width fits every table. One a little
too wide for its tile is first drawn tighter, still in columns: its column names break over
lines, its words break before they push the numbers out, and its bars are shorter. Where its
columns do not fit even so, in a tile under 480px wide each row becomes a small card: its
first cell as its name, then each value beside its column's label, words broken over lines and
nothing cut. A table as cards has no header in sight, so it keeps the order it had. In a wider
tile the table keeps its columns and scrolls sideways under its first column, which stays in
sight, with a shade at the far edge while there are more columns that way. A table is measured
in the browser: one rendered on a server is columns until then. The table says how it is drawn
in `data-layout` (`tight`, `cards` or `scroll`; none for plain columns), for a host's own
styles.

A table of more than 500 rows draws its first 500, in the viewer's order, with Other and the
total still under them and a button that draws 500 more at each press. A CSV has every row
either way.

The look is four variables: `--dd-line-soft` (the rule between rows, half the strength of
`--dd-line`), `--dd-hover` (the wash under the pointer), and `--dd-table-pad-x` and
`--dd-table-pad-y` (a cell's padding). A bar is drawn in `--dd-series-1`.

## Charts

Two chart kits ship in the package, and a provider takes either (or a mix: `renderers` is a
plain record of kind to component).

| Import | Kinds | Needs |
| --- | --- | --- |
| `derive-dashboards/recharts` (`RECHARTS_RENDERERS`) | `line`, `bar` | `recharts` installed |
| `derive-dashboards/charts-react` (`CHARTS_RENDERERS`) | `line`, `bar`, `area`, `multiples`, `heatmap`, `funnel`, `number`, `parts`, `calendar`, `slope`, `interval`, `density`, `scatter`, `chord`, `loom` | nothing more: its scales come with the package |

```tsx
import "derive-dashboards/react/theme.css";
import "derive-dashboards/charts-react/chart.css";
import { CHARTS_RENDERERS } from "derive-dashboards/charts-react";

<DashboardsProvider client={client} renderers={CHARTS_RENDERERS} viewerKey={user.id}>
	<Dashboard id="default:overview" />
</DashboardsProvider>;
```

A chart of filled marks over time (`bar`, `area`) keeps to the eight colors of its palette: past
them it draws the largest series and names the rest under the picture. To draw every one, wrap
the tile: `area: (props) => <AreaTile {...props} everySeries />`.

`chart.css` holds the tooltip, the focus ring and the rule that writes the words on a shaded cell white or dark (without it they keep the ink); it sits in the theme's layer
(`chart-unlayered.css` goes with `theme-unlayered.css`). The widget builder offers every kind
the provider can draw, so a dashboard's editor picks an area chart or a funnel as they pick a
line. Every chart has a tooltip under the pointer and the keyboard, a hidden table for a
screen reader, and opens the row behind a value where drill is on, as the Recharts tiles do.
A tooltip stands inside its chart's box. Where the box is too short to hold it (the small chart
beside a headline number), it stands over the box instead, above it where the window has room
and below it where not, drawn over the page so no tile cuts it.
On a touch screen the first tap on a value lights it and shows its tooltip, and a second tap
on the same value opens it. Past the palette, a series whose colour an earlier one wears is told
apart by a second cue, in the picture and in its legend: its line and its band's edge are
dashed, and its columns are hollow, ringed in a dash of its colour.

What each kind draws, by the shape of its widget's answer:

| Kind | Over time (the query has a time grain) | By category |
| --- | --- | --- |
| `line` | a line per value or per part of a split; `display.around` reads one line around a level, `display.between` fills between two lines or a line and its period before; `display.fromZero` starts its axis at zero, `display.joinGaps` draws it on over periods with no value | bars, in the answer's order |
| `bar` | columns: the parts of a split stacked where the value adds up, side by side where it does not, and separate measures side by side; `display.shade` shades one series by its value | bars ranked by value, Other last; `display.against` puts a tick on each, `display.goal` reads it as a goal, `display.around` starts every bar at a level, `display.namesInside` writes each name in its bar |
| `area` | a stacked area of the parts of a split where the value adds up, lines where it does not, and lines of separate measures (Tasks and Hours are never stacked); `display.share: true` fills the plot, each band its share of the whole, when all parts are nonnegative and at least one period has a positive total | bars, in the answer's order |
| `multiples` | a small chart per series, headed by its value over the whole range when the query asks for it (`time.whole`, which the builder sets), else by its last, on one shared scale so their heights compare; `display.ownScales: true` gives each its own, `display.columns: true` draws columns | bars, in the answer's order |
| `heatmap` | a grid: time buckets across, the values of the second field down, each cell shaded by its value; with more buckets than the picture has room for, neighbouring buckets share a column, each cell their average | the first field's values down, the second's across |
| `funnel` | columns over time: a funnel has no time axis | steps in order, each with its share of the first and of the one before |
| `parts` | columns: a parts bar has no time axis | one field and one value: one bar cut into parts, largest first, Other last |
| `calendar` | one value by day, not split: a square a day; any other grain, a split or several values: lines | bars, in the answer's order |
| `slope` | columns, saying it has no time axis | one field and one value against the period before, or two values: the order then and the order now |
| `interval` | columns, saying it has no time axis | one field, an estimate and the two values `low` and `high` name: each estimate on its interval |
| `density` | columns | a field a record and an optional field of groups: how each group's values are spread |
| `scatter` | columns | a field a record, an optional field of groups, and two or three values: a dot a record |
| `chord` | columns, saying it has no time axis | two fields, from and to, and a value that adds up: a ring of pieces joined by ribbons |
| `loom` | columns, saying it has no time axis | the same: senders on the left, receivers on the right |

A `number` tile from the chart kit is the dashboards' own number with its course beside it: when
its query has a time grain and the answer carries the whole range, the value it shows large is
drawn week by week (or by whatever grain) in a small box at its right, with no axis or words.
A count is drawn as columns standing on zero and a rate as a line ending in a dot; the period
still running is lighter or dotted, and each column or point has a tooltip and opens its rows
like any chart's. The chart alone is `courseChart` in `derive-dashboards/charts`.

A funnel's steps are said one of two ways. A query with no field to group by makes each of its
values a step, in the query's order: three counts of one source read "Started", "Saw an
offer", "Saved". The steps are the values read in the first one's unit: an amount beside counts
is named under the chart, not drawn as a step. A query grouped by one field makes each group a
step, in the answer's order (so order the query), by its first value. A negative or rising step switches the tile to bars in step order. This preserves values such as refunds and avoids describing an increase in separate counts as a continuation rate. A share that is not nothing is never written as nothing: three of a
million read "<0.01%", as every share under a hundredth of a percent is. Where the measure says
which way is better, each step's drop is set in the colour of worse (of better, for a measure
that is better lower).

A chart over time takes a query with a time grain; the bucket is the x axis and a second field
splits the series:

```ts
{
	kind: "area",
	title: "Offers shown by week",
	queries: { main: { kind: "aggregate", source: "offer",
		measures: [{ id: "shown", measure: "offer.count" }],
		dimensions: [{ id: "type", member: "offer.type" }],
		time: { dimension: "offer.shownAt", grain: "week", range: { last: 13, unit: "week" } },
		fill: "zero" } },
}
```

A chart's table for a screen reader is captioned by what was drawn: an area tile that drew
lines says "a line chart".

```ts
{
	kind: "bar",
	title: "Saves by offer",
	queries: { main: { kind: "aggregate", source: "offer",
		dimensions: [{ id: "offer", member: "offer.kind" }],
		measures: [{ id: "saved", measure: "offer.saved" }, { id: "goal", measure: "offer.goal" }] } },
	display: { against: "goal" },
}
```

`display.against` names a query entry, as a number tile's `value` does: by the name the query
gives it or the id its column has in an answer. That entry is not drawn as a bar; its value is a
tick on each bar and a line in the tooltip ("vs Goal 40"). A name the query does not have is
refused where a display is checked, with the names it could be. It applies to bars by
category that are not split, and the entry must be read in the bars' own unit (a count against
a count, a percent against a percent): a tick is a place on the bars' scale, so a value in
another unit is left to the table, as any second value is. A query with calcs draws its calcs
(the measures are what they are made of), so where the tick is a calc, the bars are the
query's other calc.

What a chart does not draw is named under it, never dropped without a word: a value in a
second unit, the measures after the first on a chart of one value, a row with no time bucket.
A chart with no drawable values displays the widget's `display.empty` or the dashboard's `noData` message. If the plot needs more room, the tile asks the viewer to enlarge it. In a share chart, a period with zero total has no percentage. When every total is zero, the tile draws the original zeros.

The small-multiples table has a row per period and a column per visible panel. Heatmaps use the same row and column headings on screen and in the accessible table, the words over the rows' names and over the columns' among them. A heatmap's cells write their numbers in full, as its table does, where every cell has the room, else short. A heatmap's shade runs from the least value of the rows it draws to their most, unless a `range` is given: rows left out for room take no part of it. A heatmap draws a legend under its rows, from that least value to that most, whether or not its cells have room for their numbers; a narrow tile starts it at the picture's edge, under the row names, then drops the measure's name from it, then the whole legend. Its two numbers are written short, as an axis tick is, or in full where short they would read alike; a range of one value has no legend. The one cell that holds the best value (the highest, or the lowest of a measure that is better lower) is outlined in ink, and keyed after the legend ("Highest") where that fits without moving it; no cell is outlined where two share the best value. A grid of few rows draws its cells as tiles, taller and set 3px apart; one of many rows keeps them closer, 2px apart, and a hair where a cell is under 12px. Its summary names the highest and the lowest cell, each where one cell alone reads so. A heatmap by two fields writes the second field's name over its columns, and names every column even where the names must be cut to fit (the whole name is the cut one's title); over time the columns are dates, have no such word, and are named by the first and the last where they do not all fit. Arrow keys move in both directions across the grid. Day and week labels include the year when the chart crosses a year boundary.

Table notes take their translations from `messages.tableComparePeriod(dates)`,
`messages.tableDotScale(column, start, end, tick?)` and `messages.tableLimitedGroups(shown)`.
The drill uses `messages.drillEarlier(range, days?)` for the earlier period and
`messages.drillLargestMoveFirst` for the active change ranking. A standalone scatter chart
takes its fit description from `env.words.scatter.relationship(x, y, direction, count)`,
where `direction` is `"up"`, `"down"` or `"none"`.

Known gaps: past six series a chart's colours repeat (limit a split with `limit` and `other`);
a name written right to left beside a value can draw the value's sign on the wrong side in an
end label. A scatter tile uses `messages.chartPanelsNeedGroup` to explain why an ungrouped answer appears in one plot. Chart summaries are English. A host can translate funnel labels, partial-period notes, per-value averaging notes, the visible column note and the note under bars that add up a split through `messages.chartFunnel`, `chartPartial`, `chartAveraged`, `chartMerged` and `chartSummed`; a chart function called on its own takes its words from `env.words` ([Parts, stacks, treemaps, flows and swarms](#parts-stacks-treemaps-flows-and-swarms) and [Chords, looms, slopes, intervals, densities, calendars and rings](#chords-looms-slopes-intervals-densities-calendars-and-rings) list the newest).

### Goals, levels and fills on bar, line and small multiples tiles

These options read a bar, line or small multiples tile another way. An option that names a goal
or a level names an entry of the query: [Levels and goals](concepts.md#levels-and-goals) says
how to write one. An option the answer cannot honour is left out, and the tile says why under
the chart ("No goal is drawn: there is no value to read the bars against.").

| Kind | Option | What it does |
| --- | --- | --- |
| `bar` | `goal: true` | Reads the entry `against` names as each bar's goal: a pale band runs from the bar to its goal behind a thinner bar, and the gap is written, in the good or bad colour where the measure says which way is better. Where lower is better the goal is a limit to stay under: its tick stands alone, with no band. Needs `against`. |
| `bar` | `around: "<entry>"` | Starts every bar at a level, and the axis counts from it. Each bar carries its difference from the level, in points for a share ("+5 pts"), and is good or bad by its side where the measure says which way is better. For bars by category that are not split, and not with `against`. |
| `bar` | `namesInside: true` | Packs the rows close: each bar pale with a solid rule along its foot, its name in ink on it, the numbers in a column at the right. Not with `goal`. A bar that runs left (below zero, or below its level) keeps its name beside it. |
| `bar` | `shade: true` | Shades one series of columns over time: each column as strong as its value is far from zero, with a key under the header as a heatmap's. Not for two series, nor for bars by category. |
| `line` | `around: "<entry>"` | Reads one line around a level: the space between them is filled, on a good and a bad side where the measure says which way is better, and a pointer reads each period's gap. For one line, not split, and not with `between`. By category, the bars start at the level, as a bar tile's do. |
| `line` | `between: ["a", "b"]` or `["a"]` | Fills between the two lines the entries are drawn as, or between one line and its own period before, which needs `time.compare` and then draws that period as a dashed line. A line tile with `time.compare` and no `between` looks as it did. |
| `multiples` | `columns: true` | Draws each small chart as columns standing on zero. A value that does not add up stays a line, since a rate's columns would read as amounts. |

Each team's tasks closed, against the same goal for each:

```ts
{
	kind: "bar",
	title: "Tasks closed by team, against the goal",
	queries: { main: { kind: "aggregate", source: "task",
		measures: [{ id: "n", measure: "task.done" }],
		// A query with calcs draws its calcs, so the bars are a calc too.
		calc: [
			{ id: "closed", formula: { ref: "n" }, label: "Closed", better: "higher" },
			{ id: "goal", formula: { lit: 150 }, label: "Goal" },
		],
		dimensions: [{ id: "team", member: "task.project.team" }],
		time: { dimension: "task.closedAt", range: { last: 30, unit: "day" } } } },
	display: { against: "goal", goal: true },
}
```

Each week against the same week of the six before, the gap filled:

```ts
{
	kind: "line",
	title: "Tasks opened each week, against the 6 weeks before",
	queries: { main: { kind: "aggregate", source: "task",
		measures: [{ id: "n", measure: "task.count", label: "Opened" }],
		time: { dimension: "task.createdAt", grain: "week", range: { last: 6, unit: "week" },
			compare: "previous_period" },
		fill: "zero" } },
	display: { between: ["n"] },
}
```

### Parts, calendar, slope, interval, density, scatter, chord and loom tiles

Eight tile kinds draw what bars and lines do not. They are in `CHARTS_RENDERERS`, and the server
takes them with no `widgetKinds`. Each reads its answer in one shape and explains what it needs when the data has another shape.
In that case it draws bars by category or columns over time. A calendar draws lines over time. On a dashboard that sizes tiles by what they hold, a parts
bar, a slope, an interval, a chord, a loom and a scatter in panels are as tall as they ask; a
calendar, a density and a scatter in one plot fill the height they are given ([How tall a tile
is](#how-tall-a-tile-is)).

| Kind | The question | Its query | Options | A click opens |
| --- | --- | --- | --- | --- |
| `parts` | What is this whole made of? | one field, one value that adds up | `namesUnder`, `colors` | a part's row |
| `calendar` | Which days were busy? | `time.grain: "day"`, one value, no split | none | that day's row |
| `slope` | Who moved up the order, and who down? | one field, and one value with `time.compare`, or two values in one unit | none | the row |
| `interval` | How sure is each estimate, and is it clear of the line? | one field, an estimate, a low and a high | `low`, `high`, `reference`, `intervalLabel` | the row |
| `density` | How are the values spread, group against group? | a field a record, an optional field of groups, one value | none | nothing: a band is many records |
| `scatter` | How do two values move together? | a field a record, an optional field of groups, two values and an optional third for size | `fit`, `panels`, `across`, `up`, `corners`, `image` | the dot's row |
| `chord` | Inside one set, what moved where, and who gained? | two fields, from and to, one value that adds up | none | a ribbon's row; a piece of the ring opens nothing |
| `loom` | From each of these, how much went to each of those? | the same | `fromLabel`, `toLabel` | a ribbon's row; a side's piece opens nothing |

#### A parts tile

One bar cut into parts, each named with its share and value: a field's values are the parts and
the first value their sizes, largest first (in time order for a field that is a time), Other
last. `namesUnder: true` names them under the bar instead of over it, for a bar right under a
headline. A part that adds up a second field's values stands for many rows and opens nothing,
and so does an Other the chart folded. Values after the first are named under the bar. A value
that does not add up (an average, a rate) has no whole: the tile says so where the bar would be.

```ts
{
	kind: "parts",
	title: "Where open tasks stand",
	queries: { main: { kind: "aggregate", source: "task",
		measures: [{ id: "n", measure: "task.open" }],
		dimensions: [{ id: "status", member: "task.status" }],
		filters: { id: "open", member: "task.status", op: "notEquals", values: ["done"] } } },
	display: { namesUnder: true },
}
```

#### A calendar tile

A square for each day, stronger for more ([the chart](#chords-looms-slopes-intervals-densities-calendars-and-rings)). The span chooses a block for each month or a
column for each week, never the tile, so a tile keeps its arrangement as it is resized. A count
needs `fill: "zero"`, or a day with nothing in it reads as a day with no value, a dashed square
([Empty periods](concepts.md#empty-periods)). The week starts on the dashboard calendar's first
day. A day the answer has no row for opens nothing. The arrow keys move to the square drawn
that way. Another grain, a split, or several values draw lines, as a line tile does.

```ts
{
	kind: "calendar",
	title: "Tasks closed each day",
	queries: { main: { kind: "aggregate", source: "task",
		measures: [{ id: "n", measure: "task.done" }],
		time: { dimension: "task.closedAt", grain: "day", range: { last: 90, unit: "day" } },
		fill: "zero" } },
}
```

#### A slope tile

The order then on the left, the order now on the right, a line a row ([the chart](#chords-looms-slopes-intervals-densities-calendars-and-rings)). Then and now come
one of two ways. One value with `time.compare`: then is the period
before, and each side is named by its dates. Two values in one unit: the first is then and the
second now, each side named by its value's label, and the tile's title names the measure.
Nothing is drawn as good or bad, since a row can gain value and still lose a place. The period
before keeps only this period's groups, so a group that was there only before is not drawn. Where a limit cut the rows (an
Other, the query's `limit`, the row cap), places are among the rows shown, and the tile says
so. A third value is named under the chart.

```ts
{
	kind: "slope",
	title: "Who closed the most, against the 30 days before",
	queries: { main: { kind: "aggregate", source: "task",
		measures: [{ id: "n", measure: "task.done" }],
		dimensions: [{ id: "who", member: "task.assignee.name" }],
		time: { dimension: "task.closedAt", range: { last: 30, unit: "day" },
			compare: "previous_period" } } },
}
```

#### An interval tile

Each estimate a dot on a pale bar from its low to its high ([the chart](#chords-looms-slopes-intervals-densities-calendars-and-rings)). `low` and `high` name the
two ends; the estimate is the first other value, in the query's
order. `reference` names a line every interval is judged by, one value in every row ([Levels
and goals](concepts.md#levels-and-goals)): a row is coloured only when its whole interval is
clear of it, and one that crosses it is not settled. `intervalLabel` says under the chart what the span is ("95%
interval"); without it the span is named by its two ends. A row whose low is above its high,
or whose estimate is outside its interval, is left out and named under the chart.

```ts
{
	kind: "interval",
	title: "Hours of open work, by project",
	queries: { main: { kind: "aggregate", source: "task",
		measures: [
			{ id: "likely", measure: "task.estimate" },
			{ id: "low", measure: "task.estimateLow" },
			{ id: "high", measure: "task.estimateHigh" },
		],
		calc: [{ id: "capacity", formula: { lit: 200 }, label: "A month's capacity" }],
		dimensions: [{ id: "project", member: "task.project.name" }],
		filters: { id: "open", member: "task.status", op: "notEquals", values: ["done"] } } },
	display: { low: "low", high: "high", reference: "capacity", intervalLabel: "Best to worst case" },
}
```

#### A density tile

How one value is spread over many records, a curve for each group ([the chart](#chords-looms-slopes-intervals-densities-calendars-and-rings)). Group the query by
the field each record is (a task, an account), so a row of the answer is one record; a second
field is the group. Two or three groups read best. Values after the first are named under the
chart.

```ts
{
	kind: "density",
	title: "How long tasks take to close, by team",
	queries: { main: { kind: "aggregate", source: "task",
		measures: [{ id: "days", measure: "task.cycleP50", label: "Time to close" }],
		dimensions: [{ id: "task", member: "task.id" }, { id: "team", member: "task.project.team" }],
		time: { dimension: "task.closedAt", range: { last: 90, unit: "day" } } } },
}
```

#### A scatter tile

A dot for each record: the query is grouped by the field each record is, a second field is the
group, the first value is across, the second up and a third the dot's size. Values past the
third are named under the chart. Its options:

- `fit: "line"` draws a straight line by least squares, `"smooth"` a curve that follows the
  points: one through every point, in ink, or one for each group, in its colour. A line needs
  10 points and a smooth fit 50; what was fitted is said under the chart.
- `panels: true` draws each group in a small plot of its own, all on the same two axes, each
  with its own fit. It needs a field of groups.
- `across` and `up` name levels on the first and the second value ([Levels and
  goals](concepts.md#levels-and-goals)); one on each parts the plot in four.
- `corners` names the four corners in reading order: top left, top right, bottom left, bottom
  right. With `across` and `up`, the summary counts the points in each quarter.
- `image` names a field (not the first) whose cells are each point's picture, drawn as its mark
  over its dot. Only an address that starts `https:` or `data:image/` is drawn. That field is
  then not the group. Pictures are drawn for 80 points or fewer, and not beside a size.

What it says of a link between its two values is under [the chart](#chords-looms-slopes-intervals-densities-calendars-and-rings).

```ts
{
	kind: "scatter",
	title: "Tasks closed against hours per task, by person",
	queries: { main: { kind: "aggregate", source: "task",
		measures: [{ id: "n", measure: "task.done" }, { id: "hours", measure: "task.avgHours" }],
		calc: [
			{ id: "goal", formula: { lit: 40 }, label: "Goal" },
			{ id: "everyone", formula: { ref: "hours", of: "total" }, label: "Everyone" },
		],
		dimensions: [
			{ id: "who", member: "task.assignee.name" },
			{ id: "face", member: "task.assignee.avatar" },
		],
		time: { dimension: "task.closedAt", range: { last: 30, unit: "day" } } } },
	display: {
		image: "face", across: "goal", up: "everyone",
		corners: ["Few tasks, long ones", "Many tasks, long ones", "Few tasks, short ones", "Many tasks, short ones"],
	},
}
```

A density and a scatter draw one value or one dot for each row of the answer, and an answer
stops at 5,000 rows (`query.maxRows`): past that the tile says it shows the first rows.

#### A chord tile

Inside one set of things, how much moved from each to each other ([the chart](#chords-looms-slopes-intervals-densities-calendars-and-rings)). The first field is
where each amount came from and the second where it went; a row is one link. A thing is one
piece of the ring whichever field it is a value of, and a cell with no value is one thing too.
A link from a thing to itself is not drawn, and the words say how much stayed. A value that
does not add up has no whole to cut: the tile says so.

```ts
{
	kind: "chord",
	title: "Hours spent on another team's projects",
	queries: { main: { kind: "aggregate", source: "task",
		measures: [{ id: "h", measure: "task.hours" }],
		dimensions: [
			{ id: "from", member: "task.assignee.team" },
			{ id: "to", member: "task.project.team" },
		],
		filters: { id: "assigned", member: "task.assignee.team", op: "set", values: [] } } },
}
```

#### A loom tile

One step between two sets: senders down the left, receivers down the right, a ribbon for every
row ([the chart](#chords-looms-slopes-intervals-densities-calendars-and-rings)). `fromLabel` and `toLabel` are the
words over the sides ("Last year", "This year"); without them, the names of the two fields, and
an empty one writes none.

```ts
{
	kind: "loom",
	title: "Where last week's open tasks went",
	queries: { main: { kind: "aggregate", source: "task",
		measures: [{ id: "n", measure: "task.count" }],
		dimensions: [
			{ id: "before", member: "task.statusWeekAgo" },
			{ id: "now", member: "task.status" },
		],
		filters: { id: "wasOpen", member: "task.statusWeekAgo", op: "in", values: ["todo", "doing", "review"] } } },
	display: { fromLabel: "A week ago", toLabel: "Now" },
}
```

A chord and a loom need one row for each pair of from and to; an answer that repeats a pair is
drawn as bars, and the tile says why. Every example here is a tile of the sample app's Charts
dashboard (`examples/acme/src/dashboards/charts.ts`), which shows each kind and option on one
set of tasks.

Known gaps in these tiles: the notes a tile writes under its chart when it leaves an option out
or draws another picture are in English only, not in `messages`. The builder cannot set a
scatter's `corners` (a list of words), which work in a dashboard written by hand or by an agent,
and it does not yet say what every kind needs ("a scatter needs a second value", "a slope needs
a comparison or a second value", "an interval needs a low and a high"): the tile says it under
the chart. There is no log scale: a density says when most of its values sit in one band,
and a scatter whose points crowd one corner says nothing of it. `display.colors` does not reach a number's ring.
There is no tile yet for a stat, a treemap, a stack, a flow, a swarm, a dumbbell, a histogram
or a waterfall: draw one in a renderer of your own ([A tile of one of
them](#a-tile-of-one-of-them)). A level on a measure of elapsed time is written in microseconds
([Levels and goals](concepts.md#levels-and-goals)).

### Charts from your own data

The charts themselves are plain functions with no React in them, for a server-rendered
picture or a kit of your own. Data in, a scene out, `renderSvg` to draw it; `Chart` from
`derive-dashboards/charts-react` draws the same scene with its tooltip, keyboard and table:

```tsx
import { barChart, measure, renderSvg, tableMeasure, THEMES } from "derive-dashboards/charts";
import { Chart } from "derive-dashboards/charts-react";

const revenue = measure("Revenue", { currency: "USD" });
const rows = [
	{ label: "Pro", value: 48_200 },
	{ label: "Team", value: 31_900 },
	{ label: "Starter", value: 9_400 },
];

// On a server, or anywhere with no DOM: the picture as SVG text. Its colours are the theme's
// variables (`var(--dd-ink)`), which a page with the theme's stylesheet fills in, and nothing is
// painted behind it. For a picture that stands alone (an <img>, an email, a PDF), give it the
// colours: THEMES.light or THEMES.dark. It is then drawn on that theme's surface, so a dark
// picture's light words read on a white page too.
const svg = renderSvg(
	barChart(rows, { measure: revenue, sort: "value" }, { width: 480, height: 200, measure: tableMeasure }),
	{ theme: THEMES.light },
);

// In React: the chart measures its box and draws for the size it has.
// A server draws its picture only when given `width` and `height`; otherwise only its words.
<Chart draw={(env) => barChart(rows, { measure: revenue, sort: "value" }, env)} height={200} />;
```
A measure writes its values with as many decimals as they need, two at most; `places: 1` in its
style writes every one to one ("67.0%", "4.5%"). The shares a chart works out are no measure's:
`percentPlaces` in the `env`, or on `<Chart>`, sets theirs.

A grid (`gridChart`) reads its rows, its columns and a value for each pair, and takes a word
for each side:

```tsx
import { gridChart, measure, renderSvg, tableMeasure } from "derive-dashboards/charts";

const rate = measure("Save rate", { percent: true });
const env = { width: 400, height: 240, measure: tableMeasure };

const grid = gridChart(
	{
		rows: [{ label: "1" }, { label: "3" }],
		columns: [{ label: "10" }, { label: "20" }, { label: "30" }],
		values: [
			[0.14, 0.2, 0.31],
			[0.22, 0.4, 0.49],
		],
	},
	{ measure: rate, rowTitle: "Length, months", columnTitle: "Discount, %" },
	env,
);
const svg = renderSvg(grid);
```

`rowTitle` stands over the rows' names and `columnTitle` on a line of its own over the columns',
cut with an ellipsis where it is wider than the cells. Both are checked as every option is: a
value that is no text is refused with `ChartInputError`, naming the option.

### Parts, stacks, treemaps, flows and swarms

Five kinds draw a whole and its parts, where a quantity goes, and every point of a spread. The parts chart has a tile of its own ([A parts tile](#a-parts-tile)); the other four draw what no tile draws yet. They are: the parts of one whole (`partsChart`, one bar cut into segments, where another library would draw a pie, and `treemapChart`, cells whose areas are their shares, for a whole of many parts), several wholes split into the same parts (`stackChart`), where a quantity goes stage by stage (`flowChart`), and every point of a spread as its own dot (`swarmChart`). Each is a plain function of `derive-dashboards/charts`; [A tile of one of them](#a-tile-of-one-of-them) draws one from a tile's answer. Below, each kind's picture, use, data, options and what it does when things do not fit; then what they share. The pictures are gallery cards drawn by `packages/charts/gallery/images.ts` (`pnpm --filter @derive-to/dashboards-charts images` writes them to `docs/images/`), so they are made again from the library as it draws.

#### partsChart

![A parts chart: one bar of five reasons for cancelling, each segment named over it with its share and value, the total under its right end.](images/parts.svg)

`partsChart(rows, options, env)` draws the parts of one whole as one bar cut into segments, each as long as its share and named over it with its share and value: what another library draws as a pie, read along one line, where lengths compare more truly than angles. For a whole of a few parts; a treemap takes many.

A row is a part: its `label` and `value` (a number, decimal text, or null), and, when it has them, a `key` (when two parts share a label), its own `text` for the value, `other` (`true` makes it Other; `false` keeps a part named Other a part of its own) and a palette `slot` (a whole number from 0 to 5) or its own `color`.

| Option | Type | Default | What it does |
| --- | --- | --- | --- |
| `measure` | `Measure` | required | What the values are and how they are written. One that does not add up (`additive: false`, an average or a rate; a percent never adds up) has no whole: no bar is drawn, and the chart says why. |
| `sort` | `"given"` or `"value"` | `"given"` | The parts in the order given, or largest first, ties by key; what Other holds and the parts with no segment follow the same order. Other is last either way. |
| `names` | `"over"` or `"under"` | `"over"` | Where the parts are named: over the bar, or mirrored under it, for a bar right below a headline that names over it would crowd. |
| `title`, `subtitle`, `source` | `string` | none | The header's three lines: a title and a subtitle over the chart, a source at its foot. |

When things do not fit:

- Labels that would collide slide apart, tied to their segments by leaders (a thin grey tick where one runs straight, the part's own colour where a label had to move away), then take a second line; then each gives up its value and keeps its name and share; then the bar stands alone with a row per part under it; only then do the smallest parts lose their labels and get a row under the bar.
- Past the palette's six colours the smallest parts fold into one grey Other ("Other (4)"), and so do parts too thin to point at when two or more are. A lone part that thin keeps its segment, and a pointer finds it in a band 4 pixels wide centred on it (cut at the bar's ends).
- A part with no value, or one below zero, has no segment. Its row under the bar names it with why (with no room for its row, the line under the rows names it, by why), and so does the summary. The shares are of the parts drawn, and say so: a pointer is told "Share of those with a value" or "Share of those above zero", and the summary names such a part as not in the shares. No total is written, since the parts drawn are not the whole.
- With no part above zero there is no bar: a row for each part says why.
- Every segment is named, over the bar or in a row under it: with no room for that, it writes "Too small to draw" where the bar would be. Given no rows, or a measure that does not add up, it says why there.
- It says how tall it would like to be (`scene.natural`), as a chart of rows does.

#### stackChart

![A stack: five plans as bars split into kept, paused and left, a legend over them and each bar's total past its end.](images/stack.svg)

`stackChart(data, options, env)` draws bars by category, each split into the same parts: sessions by plan, split by outcome. It answers how the split differs from one row to the next and, stacked, which rows are largest. A legend over the rows names the parts in their palette colours, in the order given, the same in every row. Stacked, each segment is as long as its value on one scale every row shares, the 2 px partings between segments aside, so a part reads the same in every row and a bar runs past its total by its partings; as shares, each row's partings come out of its width first, as a parts bar's do. Sorted by total (`sort: "value"`), rows that tie go by key, so the same rows in any order draw alike.

The data is `{ rows, parts, values }`: each row and part a `label` (and a `key` when two share one; a row may be `other`, a part `other`, a `slot` (a whole number from 0 to 5) or a `color`), `values[row][part]` a number, decimal text or null (a row's list may be shorter than the parts, the rest missing), and `texts[row][part]` the host's own text for a value. A query of category, part and value returns long rows instead, one a pair: `stackOf(rows)` makes the stack of them (`{ row, part, value }`, and `text` when the host writes a value its own way), its rows and parts in the order they first come, a pair no row gives missing (never zero), and two rows for one pair refused with a `ChartInputError` that names both.

| Option | Type | Default | What it does |
| --- | --- | --- | --- |
| `measure` | `Measure` | required | What the values are and how they are written. One that does not add up (`additive: false`, an average or a rate; a percent never adds up) is always drawn side by side, whatever `arrange` asks: a sum of rates means nothing. |
| `arrange` | `"stacked"`, `"share"` or `"grouped"` | `"stacked"`; `"grouped"` for a measure that does not add up | Each bar as long as its row's total, the total written past its end (in full, else short, else not at all); every bar the whole width, cut by each part's share of its row; or each part a thin bar of its own, read on an axis along the foot. |
| `sort` | `"given"` or `"value"` | `"given"` | The rows in the order given, or by total, largest first. Other is last either way. |
| `title`, `subtitle`, `source` | `string` | none | The header's three lines: a title and a subtitle over the chart, a source at its foot. |

When things do not fit:

- Rows that do not fit are left out: the first that fit are drawn, and a line where the next would be names the rest ("Not shown: Plan 8, Plan 9, 13 more").
- The legend takes as many lines as it needs to name every colour the rows drawn wear. With no room for that and a row, nothing is drawn in colours it cannot name: it writes "Too small to draw".
- Past the palette's six colours, the parts smallest over all rows fold into one grey Other, last in every bar; a host's own Other folds into it too. A measure that does not add up has no sum to fold: its parts past six are not drawn, and the line under the rows names them ("Not shown: Merged, Closed"), as do the summary and `scene.left`; its tooltip and the reader's table give each row's value for them, said to be not shown.
- A missing value has no segment, and in a stack neither has a value below zero, nor anywhere a value of zero: the line under the rows names each by why ("No value: Growth · Paused. Below zero: Scale · Left. Zero: Starter · Paused"), and so does the summary; a row's total is written only when it has every value, a zero among them. A row's shares are of its values above zero: its tooltip and the summary say so, and as shares the line under the rows says a missing value is not in them.
- Given no rows, no value, or no value above zero to stack, it draws nothing and says why where the rows would be.
- It says how tall it would like to be (`scene.natural`), the same at every height.

#### treemapChart

![A treemap: reasons for cancelling as cells laid largest first from the top left, each with its name, value and share, deepest for the largest.](images/treemap.svg)

`treemapChart(rows, options, env)` draws the parts of one whole as cells whose areas are their shares, laid out largest first from the top left, near square, and shaded in one hue, deepest for the largest: for a whole of more parts than one bar can name, where a reader looks for the few that are most of it.

A row is a part, as the parts chart's: its `label` and `value`, and, when it has them, a `key`, its own `text` and `other`. The cells wear one hue, so a row takes no colour of its own.

| Option | Type | Default | What it does |
| --- | --- | --- | --- |
| `measure` | `Measure` | required | What the values are and how they are written. One that does not add up has no whole: no cell is drawn, and the chart says why. |
| `slot` | `number` | `0` | The palette place of the cells' one hue: a whole number from 0 to 5. |
| `title`, `subtitle`, `source` | `string` | none | The header's three lines: a title and a subtitle over the chart, a source at its foot. |

When things do not fit:

- A cell writes its name, value and share as its room allows, then fewer of them, a long name broken over lines before it is cut.
- A cell too small to point at folds into one grey Other cell, laid last, which says how many it holds; its tooltip names the first few, and `scene.left` every one. Other holds only parts with no room of their own: when the smallest are too small to find even together, they are left out, the line under the plot names them ("Too small to draw: …"), and the summary gives their sum. The room they would have taken is left as surface, so every cell's area is still its share of the whole.
- Parts that tie are laid by key, and the rows with no cell are named by value and key too, so the same rows in any order draw the same picture.
- A host's own Other (a row with `other: true`, or named the host's word for Other, as a query with a limit returns its rest) is that grey cell, laid last under its own name, and holds whatever is folded ("Other +3").
- A value that is missing, zero or below zero has no area: the line under the plot names it by why ("No value, not in the shares: …", since the shares are of the parts with a value, then "Below zero: …", "Zero: …"), and the summary in the same groups. With a part below zero, a share is of those above zero.
- With no part above zero it names each row and why in rows, as the parts chart does. Given no rows, or a measure that does not add up, it says why where the cells would be; with no room for them, "Too small to draw".

#### flowChart

![A flow: cancel sessions from started to kept or left, and kept on to a discount, a pause or a plan change, kept in green and left in red.](images/flow.svg)

`flowChart(data, options, env)` draws where a quantity goes, stage by stage: each node an upright bar as tall as what passes through it, each path a ribbon as thick as what took it, on one scale, in a tint of the colour of the node it leaves. A node's stage is its longest path from a start, by every link given: a link that is not drawn (of zero, below zero or with no value) still places its nodes, so a node only such a link enters is no start. Beside each node are its name, its value and its share of the first stage, as many of those as fit.

The data is `{ links, nodes }`. A link is `{ from, to, value }`, by node key, as rows of a query of from, to and value arrive, one a pair; its value a number, decimal text or null. `nodes` names nodes (`{ key, label, tone }`, `label` and `tone` each optional): a node it does not name is drawn under its key, so a host lists only the nodes it renames or gives an outcome, and one listed only for its outcome keeps its key as its name. A `tone` of `"good"`, `"bad"` or `"neutral"` draws the node green, red or grey, and that colour runs on to where it ends. Green and red differ by hue alone to many readers, so the words say it too: beside the node's name in its tooltip and the reader's table, "better outcome", "worse outcome" or "neutral outcome", and on a node that wears the colour after it, "after a worse outcome" (the `outcome` word).

| Option | Type | Default | What it does |
| --- | --- | --- | --- |
| `measure` | `Measure` | required | What the values are and how they are written. One that does not add up (`additive: false`, an average or a rate) has no path to draw: what goes one way and what goes another make no whole, so nothing is summed, no share is written, and the chart says why where it would be. |
| `slot` | `number` | `0` | The palette place of the chart's own colour: every node's, but for one a `tone` colours. A whole number from 0 to 5. |
| `branches` | `boolean` | `false` | Each node of the second stage in a palette colour of its own, top to bottom, and every node after them in the colour of the node most of it came from: a flow told apart by branch. When a node is good or bad, the branches skip the palette's green, which beside those would read as better. |
| `title`, `subtitle`, `source` | `string` | none | The header's three lines: a title and a subtitle over the chart, a source at its foot. |

A pointer on a node is told its value, its share of the first stage, and its share of all that passed through the nodes it came from, named, when none of those is upstream of another (else no sum of them is a whole, and that share is not said). A pointer on a path is told its value and its share of all that passed through the node it leaves, the same whole, so a node with one source and the path into it say one number (Paid 1,200, Paid to Renewed 900: both 75% of Paid, though only 900 left Paid). A node's name is set apart from its numbers in Unicode isolates, so a name read right to left does not reorder them, and every label sits on a thin ring of the surface, so it reads wherever ribbons cross under it. The ribbons are light tints, under 3:1 against the surface: what a path carries is written at its nodes, and a path is found by pointer and by keyboard, its value in its tooltip and the reader's table. Where a row of that table has no share to give, its cell says why: "no source" for a node no path enters, "not known" for a share that is not known; a path's share of all, which it does not have, is blank.

When things do not fit:

- A stage's labels give up their shares first, then cut their names to the room their values leave (the whole name in each label's title), as the value is what a flow is read for; only where even a cut name and its value do not fit does the stage write names alone.
- A stage with more nodes than its height has room for folds its smallest into Other, which says how many it holds ("Other (2)", written whole or not at all, never cut so its count is lost); their paths become Other's, so every path is still drawn, in a ribbon it shares.
- With no room for the ribbons between two stages, it writes "Too small to draw" where it would be.
- Every colour it draws but its own is named on screen by some node that wears it, whole or cut. Where a branch's colour has no such name, the flow is drawn by no branch; where an outcome's or Other's grey has none (its nodes in a middle stage too narrow for a name), the nodes that would wear it wear the chart's own colour, and a colour that is named keeps it. It gives up a colour, never the picture.
- A link with no value, below zero, or of zero is not drawn, nor is a `nodes` entry whose key no link has (a stage a fixed list names that has no rows this period, or a misspelt key, which is then seen beside the node drawn under its own key). The line under the plot names each, links by their two nodes, grouped by why ("No value: Kept to Paused. Below zero: Kept to Refund. Zero: Kept to Pause. No paths: Escalated"), and so do the summary and the reader's table (`scene.hover.unseen`).
- A missing value is not zero: a node a link with no value enters or leaves is at least what its other links add up to. Its label writes "≥ 1,300", its pointer "at least 1,300", and the summary says each such node once as at least its value; no share is written of it, or of a whole it is part of, since that share is not known. A node a link enters with more out than in holds more than came to it, and writes its value alone.
- Two links for one pair of nodes are refused with a `ChartInputError` that names both, as `stackOf` refuses two rows for one pair: a query that repeats a pair (a join that fans out) is never added up in silence. A link from a node to itself, and links in a loop, are refused naming the link that closes it.

#### swarmChart

![A swarm: net revenue retention of every account, a row a plan, each dot sized by its MRR, a dashed median in each row and a key to the sizes under the axis.](images/swarm.svg)

`swarmChart(points, options, env)` draws every point as its own dot along one value axis, piled up where values are close: the shape of a spread, with every point still there to point at. With a `group`, each group is a row of its own on the same axis, the highest median first. A dot's place across is exactly its value; only its height moves, by rule, never by a simulation. The axis runs from the lowest value to the highest (from zero when the values sit near it), never further, its round numbers marked inside it, so the dots fill the plot at every width. A dashed line marks the median of each row of three or more points, named over it. The summary writes the median, the lowest and the highest (by name; where points tie at an end, its value and those points, "Highest: 94 (Amber, Birch)"; neither when every point reads alike) with every digit when the points came as decimal text, and orders points a float cannot tell apart by those digits, so it names the true median and ends whatever the points are called.

A point is its `label` and `value` (a number, decimal text, or null), and, when it has them, a `key` (its label when it has none), a `group` (the row it lies in) and a `size`.

| Option | Type | Default | What it does |
| --- | --- | --- | --- |
| `measure` | `Measure` | required | What the values are and how they are written. |
| `size` | `Measure` | none | What each point's `size` is in. A dot's area is then in proportion to its size from zero up to the largest, which is drawn widest; no dot is smaller than a pointer can find, so the smallest sizes may share that least dot; no size is capped. A scatter sizes its dots by the same rule. Points given a `size` with no `size` measure are refused with a `ChartInputError` that names this option. |
| `focus` | `string[]` | none | The points kept in colour on a dot of their own, by key; the rest are grey. Each is named beside its dot where its name fits, else in its tooltip and the summary, which names every one. A key no point has is refused. |
| `label` | `"focus"` or `"ends"` | `"focus"` | Which dots are named: those in focus, or also the few furthest out at each row's ends. |
| `colors` | `"one"` or `"group"` | `"one"` | One colour for every dot, or a palette colour for each group's row, top to bottom (the row of points with no group, and rows past the palette's six, grey). |
| `slot` | `number` | `0` | The palette place of the chart's own colour: a whole number from 0 to 5. |
| `unit` | `string` | `"points"` (`words.swarm.unit`) | What the points are, counted many, in the host's language: "accounts" in "Each dot is 5 accounts". |
| `curve` | `boolean` | `false` | Each row's spread as a curve over its dots, on the bands every row shares (the density chart's), each scaled to its own tallest band. A row of fewer than 30 values gets none, and the summary names it. |
| `title`, `subtitle`, `source` | `string` | none | The header's three lines: a title and a subtitle over the chart, a source at its foot. |

When things do not fit:

- When the piles do not fit, the rows first give up the medians' names: the lines stay, and the line under the plot says what they are ("Dashed lines: median"). Where that line has no room to say it, no dashed line is drawn, and the summary names each row's median.
- Past that, each dot stands for up to 2, 5, 10 or more points, the same count in every row, and the line under the plot says so ("Each dot is 10 accounts"; where that does not fit whole, "10 per dot"; with no room for either, nothing, never cut: the summary and each handful's tooltip still say it). A row's points are taken in value order, never further apart than a dot is wide, and each dot is drawn at the middle of their values, so it holds every one of them, the lowest and the highest too: a point out on its own is never folded in with points far from it. A dot that holds fewer is a ring, drawn inside a full dot's edge, so it never looks larger than one. The points in focus keep their own dots while that fits; when even that does not, they fold into grey handfuls like the rest, and the summary still names them.
- Sizes are drawn while every point has a dot of its own and the sizes have room to be told apart; else every dot is one size, and there is no key.
- The line under the axis keys the sizes: two dots at the true areas of a small round value and the round value at or just under the largest size, each value after its dot, then the size's name ("● $200 ● $6K MRR"), the line as tall as its larger dot needs where the rows keep their room with it; else, and where the dots do not fit across, in words ("Dot area: MRR"). A point with no size, or a size below zero (which no area can show), is a hollow dot, and the key then draws a ring and says "no MRR" or "MRR below zero" (in words, "Ring: no MRR"); with room for the key's dots or its ring but not both, the ring keeps its words. The key's words are written whole or not at all, never cut: it falls back to its shorter words, and with no room for the ring and its words it writes nothing, the summary saying what is hollow. The summary says what is drawn hollow apart from what has no value ("Drawn hollow, no MRR: 2 points"; a size below zero by name with its value, which a pointer is told too).
- A point with no value has no dot. It is counted under the plot, named in the summary in the order of the points' keys ("No value: Cedar, Birch, and 3 more"), and is a row of the reader's table after the dots, its value "no value" (`scene.hover.unseen`). The line under the plot keeps that count longer than it keeps what the dashed lines are, and gives it up before a key to the sizes.
- Rows that do not fit are left out and named under the axis. With no room for a row, it writes "Too small to draw".
- Two points with one key are refused with a `ChartInputError` naming both.

#### What the five share

- **Values.** A number, decimal text as a driver sends a numeric (`"1240.50"`), or null. A missing value is never zero: it has no mark, and the chart names it.
- **Shares.** Every share (a part's, a cell's, a row's, a node's) is worked out from the digits a reader reads: a value's decimal text when it came as one, else the shortest digits that read back as its number. They are added and divided exactly and rounded once, so $4.02 of $10.72 is 37.5%, as 9 of 24 is. A share above zero and under a hundredth of a percent is written "<0.01%", never 0% and never with a power of ten; one under the whole is never written as the whole, however small the rest: "99.6%" (9,960 of 10,000), and ">99.99%" within a hundredth of a percent of it (1 beside 1e-21 too); a part is written "100%" only when no other part is above zero. A funnel writes its shares by the same rule.
- **Totals.** A total with any value given as decimal text (the parts chart's, a stack row's, a flow node's) is added exactly, each value given as a number by the shortest digits that read back as it, so no digit a float would lose is lost, a host's number beside a driver's text too; it is written in the measure's places, as any value is: in dollars, "4.02", "6.70" and "0.000001" add up to "$10.72", and "12345678901234567.89" and the number 0.12 to "$12,345,678,901,234,568.01". A total of numbers alone is a number.
- **Shares of what.** Shares are of the parts drawn. Where a part has no value or is below zero the chart says what they are of, wherever it writes one ("Share of those with a value", "Share of those above zero", "75% of those above zero"), a stack's summary too ("Largest part: Kept, 64% of those above zero"), and its summary names that part as not in the shares.
- **What is not drawn.** The line under the plot names it, a group a reason, in the same words in every kind ("No value", "No value, not in the shares", "Below zero", "Zero", "Too small to draw", "No paths", and a stack's "Not shown"), and the summary names it in the same groups. The line is never cut: every group names one at least, and a count of the rest only follows a name. Where one name a group does not fit, a treemap and a flow give it a second line when the plot has room for it (a treemap only when the second line costs no part its cell); else it says one count that fits ("5 not drawn", the `notDrawn` word), every name still in the summary and the reader's table. A part the parts chart or the treemap draws no mark for, a link a flow does not draw, and a point a swarm has no value for, is a row of the reader's table after those drawn (`scene.hover.unseen`), with why; its value is written when the row is first read, so a treemap of thousands too small to draw writes none of them to draw its cells.
- **Nothing to draw.** Given no rows or no value, each says why where it would be, in one muted line ("No rows", "Every value is missing"), or, in the parts chart and the treemap, a row for each part with why. Given data and no room, it writes "Too small to draw" (`words.noRoom`). The line is written whole or not at all: it is its header alone in a picture too low or too narrow for the whole line, where `<Chart noPlot>` shows the host's words. The parts chart, the stack and the flow draw no colour they cannot name on screen.
- **Other.** The Other a chart makes of what it folds has one key, however many parts it holds, so a picture of thousands of parts stays small; a host's own Other keeps its own. Its tooltip names the first few it holds, and `scene.left` lists every one.
- **Summaries.** A summary names the first four of a long list and counts the rest ("Other holds 16 parts: Billing, Setup, Docs, Speed, and 12 more"), in one form in every kind, a swarm's points with no value too; the swarm names every point in focus, since the host chose each. A treemap with no one largest part (one part, or two largest that read alike) names its parts that way.
- **Keys.** Their data takes only the keys it reads. Any other key of the data object, a row, a part, a link, a node or a point is refused with a `ChartInputError` at its path, with the key it most likely meant and the keys there are, as an unknown option key is: a misspelt `nodes` ("node: Unknown key "node". Did you mean "nodes"?"), a node's `name` for its `label` ("nodes[0].name: … The keys here are key, label, tone."), a part's `colour`. A treemap takes a row's `slot` and `color` and draws its cells in its one hue, so rows read for a parts chart draw as they are. Long rows handed to `stackChart` are refused naming its shape and the fix ("data: Expected an object { rows, parts, values }. For long rows of a row, a part and a value each, as a query returns them, make it with stackOf(rows)."), and so is a list handed to `flowChart` ("Expected an object { links, nodes? }. For a list of links, pass { links }."). A label or key must be text: a driver's integer id or a year is refused with the fix ("Expected text. Convert a number with String() before drawing."), and so is a NULL group's null label ("Expected text, not null. Give the group a name, for example with ?? "None"."). The older kinds pass over a key they do not read, as before.
- **Twins.** Two things one would be refused with a `ChartInputError` that names both: two parts of one whole with one key (a parts chart, a treemap, a stack), two rows of a stack with one key, two links of a flow for one pair of nodes, and two points of a swarm with one key (a part, a row or a point given no key is known by its label). The older kinds (bars, a funnel, a waterfall, a grid) draw twin rows as they always have.
- **Resizing.** Each reads its data once a list: drawn again at a new size, it redoes only its layout and what it says of the size (how many rows are shown). It reads the list again only to see it holds what it held, once a draw, each value once and nothing made; a list changed in place (a value set, a row pushed, as a store that updates its rows does) is read again, never drawn as it was. The time kinds and the histogram keep their tables and values so too. What hangs on the width (a swarm's handfuls) is kept for the last width only, so a list resized across many widths keeps one width's worth; a swarm too crowded for a dot a point starts its search for how many points a dot holds from the count the last width took, which finds the same count as a search from the smallest.
- **Keyboard.** A value a key chooses within a stop is read with the stop's name ("Missing features, Share of total 26%"). A swarm point's group says what the point is, not a value of it (`HoverItem.describes`): it is read with the point and is a column of the table, but neither a key nor a click chooses it.

#### Their data, one example each


```tsx
import {
	type FlowData,
	flowChart,
	measure,
	partsChart,
	renderSvg,
	stackChart,
	stackOf,
	swarmChart,
	tableMeasure,
	treemapChart,
} from "derive-dashboards/charts";

const env = { width: 560, height: 240, measure: tableMeasure };
const cancels = measure("Cancellations");

// Parts and a treemap: rows, each a label (and a key, when two share a label) and a value.
// A row may carry its own `text` for its value, and `other: true` to be drawn as Other; a row
// named Other (what a query with a limit returns for its rest) is Other unless `other: false`.
const reasons = [
	{ label: "Too expensive", value: 1240 },
	{ label: "Missing features", value: 590 },
	{ label: "Switched tools", value: "410" },
];
renderSvg(partsChart(reasons, { measure: cancels, sort: "value" }, env));
renderSvg(treemapChart(reasons, { measure: cancels }, env));

// A stack: rows, parts, and values[row][part] (`texts[row][part]`, when given, writes a value
// the host's own way). A query of category, part and value returns long rows, one a pair:
// `stackOf` makes the stack of them, rows and parts in the order they first come, a pair no row
// gives missing (Growth has no Paused row), two rows for one pair refused.
const stack = stackOf([
	{ row: "Starter", part: "Kept", value: 412 },
	{ row: "Starter", part: "Paused", value: 138 },
	{ row: "Starter", part: "Left", value: 590 },
	{ row: "Growth", part: "Kept", value: 655 },
	{ row: "Growth", part: "Left", value: 402 },
]);
renderSvg(stackChart(stack, { measure: measure("Sessions"), arrange: "share" }, env));

// An average does not add up: say so (`additive: false`), and it is drawn side by side,
// never stacked and summed, whatever `arrange` asks. `measure` takes values as adding up unless
// told, a percent aside.
const minutes = stackOf([
	{ row: "Starter", part: "Web", value: 12.5 },
	{ row: "Starter", part: "App", value: 18 },
	{ row: "Growth", part: "Web", value: 21 },
	{ row: "Growth", part: "App", value: 30.5 },
]);
renderSvg(stackChart(minutes, { measure: measure("Avg session minutes", { additive: false }) }, env));

// A flow: links from one node to another by key, and the nodes a host names or gives an
// outcome. A node no entry of `nodes` names is drawn under its key, so list only the nodes you
// rename or tone. An entry whose key no link has (a stage with no rows this period, or a
// misspelt key) is not drawn, and is named under the chart as having no paths.
// `satisfies FlowData` keeps each tone the word it is, where a plain object would widen it to
// any string.
const flow = {
	links: [
		{ from: "started", to: "kept", value: 1300 },
		{ from: "started", to: "left", value: 2700 },
		{ from: "kept", to: "discount", value: 700 },
	],
	nodes: [
		{ key: "started", label: "Started cancel" },
		{ key: "kept", label: "Kept", tone: "good" },
		{ key: "left", label: "Left", tone: "bad" },
	],
} satisfies FlowData;
renderSvg(flowChart(flow, { measure: measure("Sessions") }, env));

// A swarm: points, each a label (and a key), a value, and a group and a size when it has them.
const accounts = [
	{ key: "a", label: "Amber Labs", value: 92, group: "Pro", size: 4800 },
	{ key: "d", label: "Delta Studio", value: 18, group: "Starter", size: 180 },
	{ key: "e", label: "Ember Health", value: 55, group: "Starter", size: 900 },
];
renderSvg(
	swarmChart(
		accounts,
		{ measure: measure("Health score"), size: measure("MRR", { currency: "USD" }), focus: ["d"] },
		env,
	),
);
```

#### A tile of one of them

The parts chart has a tile (`parts`); for a treemap, a stack, a flow or a swarm, draw one in a
renderer of your own, a widget kind you name (`widgetKinds`, as [the quick start](quick-start.md)
says). Give it a name the library does not draw (`LIBRARY_WIDGET_KINDS` in
`derive-dashboards/core` lists them): a kind of yours named as one of the library's is read as
the library's, its options checked against the library's, and `CHARTS_RENDERERS` holds a
renderer of that name too. `derive-dashboards/charts-react`
reads a tile's answer for each, by the rules the built-in tiles read theirs by: a value of a
field is named as the tile names it and keyed by its raw cell, Other is Other where a limit
folded it, a value keeps the answer's own text for it, a decimal the answer gives as text is
given to the chart by its own digits (so a total past what a float holds says what its parts
say), and the measure is made from the value's column by `measureOf(column, format)`, which
says whether the values add up (`additive`, from `addsUp(column)`), so a rate is never stacked,
summed or cut into shares, and writes a decimal's digits as the tile writes its cell. Each takes the
renderer's `{ answer, locale, percentPlaces, messages, timeZone, slots }` and gives the kind's data, its
`measure`, and `rowAt(stop, item)`, the answer's row behind a mark a host selects, with the
arguments `<Chart onSelect>` gives, for `drill.open` and `drill.props`; a host never reads a
stop's key.

| Reader | The answer it reads | What it gives | `rowAt` finds a row for |
| --- | --- | --- | --- |
| `answerRows` | a field and a value: a row a category; a split's parts summed (exactly) where they add up, else its first part; of several values, the first, or the one `value` names by its column's id (`value: "m2"`) | `rows` for `partsChart` or `treemapChart`, `measure`, and `unused`: the values it did not draw, each column's `id` and `label` | a part or cell of one category (not a split summed, not an Other the chart made) |
| `answerStack` | two fields, the rows' then the parts', and one value; one row for each pair | `data` for `stackChart` (made by `stackOf`), `measure` | a segment: the row's stop and the part's item |
| `answerFlow` | two fields, where a path comes from then where it goes, and one value; one row for each pair | `data` (`links`, and `nodes` named as the tile names them, keyed by their raw cells), `measure` | a path (not a node, not a path through an Other the chart made) |
| `answerSwarm` | a field of points and a value, then a field of groups and a value of sizes when it has them | `points` (keyed by their raw cell), `measure`, `size` when there is a second value, and `keyAt(row)`, the key of the point a row of the answer is, for `focus` | a dot of one point (not a handful) |

One colour for one value: a category of a parts chart and a part of a stack take their palette
place (`slot`) from the dashboard's book of places (the renderer's `slots`), as a built-in tile
split by that field does, so "Bugs" wears one colour in a parts tile, in a stack tile beside it
and in a line tile split by reason. A treemap's cells wear one hue. Every reader refuses alike,
with a `ChartInputError` that names what is missing and what there is: what is no answer, a
column that is none, an answer of another shape than the reader reads ("answer.columns:
Expected two fields to group by (the rows, then the parts) and one value; the answer has Status
(dimension), Tasks (measure)."; a widget of the kind should ask the query for that shape), two
rows for one row and part of a stack or one path of a flow, both named ("answer.rows[2]:
Expected one value for each row and part; answer.rows[0] already gives "Starter" and
"Price"."; the chart's own words for it), and a locale that is none, as `measure` refuses it ("locale: Expected a locale
such as en-US, not "en_US"."). An answer of the right shape and no rows is read as nothing to
draw. A chart of rows draws one value a category: given an answer of several (Cancels and
Revenue by reason), `answerRows` draws the first and names the rest in `unused`
(`[{ id: "m2", label: "Revenue" }]`), so a tile can say what it leaves out
(`` `Also in this answer: ${parts.unused.map((one) => one.label).join(", ")}` ``), or draw
another: `answerRows({ answer, locale, percentPlaces, messages, timeZone, slots, value: "m2" })`. A `value`
no value column has is refused, naming those there are. Thrown in a renderer, a refusal is shown in that tile's error state, and the other tiles
go on. To keep a swarm's point in colour, find its row by the cells you know it by and give
its key, or none when this answer has no row for it (a filter left it out), as `keyAt` then
gives none:

```ts
const key = swarm.keyAt(answer.rows.findIndex((row) => row[0] === accountId));
const scene = swarmChart(swarm.points, { measure: swarm.measure, focus: key === undefined ? [] : [key] }, env);
```

Give `<Chart>` a stable `draw` (`useCallback`), so it lays out again only when its rows or its
size change:

```tsx
import { useCallback, useMemo } from "react";
import { type Env, type HoverStop, treemapChart } from "derive-dashboards/charts";
import { type AnswerRows, answerRows, CHARTS_RENDERERS, Chart } from "derive-dashboards/charts-react";
import type { TileRendererProps } from "derive-dashboards/react";

// A treemap tile, a kind of your own ("share-map"), drawn from its answer: a category and a value a row.
export function ShareMapTile(props: TileRendererProps) {
	const { answer, locale, percentPlaces, messages, timeZone, slots } = props;
	// Read once an answer: the rows, their measure from the column (whether it adds up), the way back.
	const parts = useMemo(
		() => answerRows({ answer, locale, percentPlaces, messages, timeZone, slots }),
		[answer, locale, percentPlaces, messages, timeZone, slots],
	);
	return <ShareMapOf parts={parts} {...props} />;
}

function ShareMapOf({ parts, drill, fit, messages }: TileRendererProps & { parts: AnswerRows }) {
	// A stable `draw`: the chart is laid out again only when its rows or its size change.
	const draw = useCallback(
		(env: Env) => treemapChart(parts.rows, { measure: parts.measure }, env),
		[parts],
	);
	// A cell opens the row behind it where the drill says that row opens.
	const opens = useCallback(
		(stop: HoverStop) => {
			const row = parts.rowAt(stop);
			return row !== undefined && drill?.props(row) !== undefined;
		},
		[parts, drill],
	);
	const open = useCallback((stop: HoverStop) => drill?.open(parts.rowAt(stop)), [parts, drill]);
	return (
		<Chart
			draw={draw}
			fit={fit === true}
			selectable={opens}
			onSelect={open}
			hint={messages.drillHint}
		/>
	);
}

// The server is told of the kind too: `deriveDashboards({ widgetKinds: ["share-map"] })`.
export const renderers = { ...CHARTS_RENDERERS, "share-map": ShareMapTile };
```

A stack, a flow and a swarm are drawn the same way; one chart that opens the row behind a mark
serves all three, since each reader's `rowAt` takes what `onSelect` gives:

```tsx
import { useCallback, useMemo } from "react";
import {
	type Env,
	type FlowTone,
	flowChart,
	type HoverItem,
	type HoverStop,
	type Scene,
	stackChart,
	swarmChart,
} from "derive-dashboards/charts";
import {
	answerFlow,
	answerStack,
	answerSwarm,
	Chart,
	type RowAt,
} from "derive-dashboards/charts-react";
import type { TileRendererProps } from "derive-dashboards/react";

type Drawn = { draw: (env: Env) => Scene; rowAt: RowAt };

// A chart whose marks open the row behind them where the drill says that row opens.
function Opening({ draw, rowAt, drill, fit, messages }: TileRendererProps & Drawn) {
	const opens = useCallback(
		(stop: HoverStop, item: HoverItem) => {
			const row = rowAt(stop, item);
			return row !== undefined && drill?.props(row) !== undefined;
		},
		[rowAt, drill],
	);
	const open = useCallback(
		(stop: HoverStop, item: HoverItem) => drill?.open(rowAt(stop, item)),
		[rowAt, drill],
	);
	return (
		<Chart draw={draw} fit={fit === true} selectable={opens} onSelect={open} hint={messages.drillHint} />
	);
}

// Plan and reason by count: a bar a plan, split by reason; a segment opens its row.
export function StackTile(props: TileRendererProps) {
	const { answer, locale, percentPlaces, messages, timeZone, slots } = props;
	const stack = useMemo(
		() => answerStack({ answer, locale, percentPlaces, messages, timeZone, slots }),
		[answer, locale, percentPlaces, messages, timeZone, slots],
	);
	const draw = useCallback(
		(env: Env) => stackChart(stack.data, { measure: stack.measure }, env),
		[stack],
	);
	return <Opening {...props} draw={draw} rowAt={stack.rowAt} />;
}

// From stage, to stage, by count: each path opens its row; two nodes are given an outcome by name.
const TONES: Readonly<Record<string, FlowTone>> = { Kept: "good", Left: "bad" };

export function FlowTile(props: TileRendererProps) {
	const { answer, locale, percentPlaces, messages, timeZone, slots } = props;
	// Read and toned once an answer: a flow is read once a list, so a resize redoes only its layout.
	const flow = useMemo(() => {
		const read = answerFlow({ answer, locale, percentPlaces, messages, timeZone, slots });
		const nodes = read.data.nodes.map((node) => {
			const tone = TONES[node.label];
			return tone === undefined ? node : { ...node, tone };
		});
		return { ...read, data: { ...read.data, nodes } };
	}, [answer, locale, percentPlaces, messages, timeZone, slots]);
	const draw = useCallback(
		(env: Env) => flowChart(flow.data, { measure: flow.measure }, env),
		[flow],
	);
	return <Opening {...props} draw={draw} rowAt={flow.rowAt} />;
}

// Account, plan, health and MRR: a dot an account in its plan's row, sized by MRR.
export function SwarmTile(props: TileRendererProps) {
	const { answer, locale, percentPlaces, messages, timeZone, slots } = props;
	const swarm = useMemo(
		() => answerSwarm({ answer, locale, percentPlaces, messages, timeZone, slots }),
		[answer, locale, percentPlaces, messages, timeZone, slots],
	);
	const draw = useCallback(
		(env: Env) =>
			swarmChart(
				swarm.points,
				{
					measure: swarm.measure,
					...(swarm.size === undefined ? {} : { size: swarm.size }),
					unit: "accounts",
				},
				env,
			),
		[swarm],
	);
	return <Opening {...props} draw={draw} rowAt={swarm.rowAt} />;
}
```

Their words come from `env.words` with every other chart word (`ENGLISH` from
`derive-dashboards/charts` is the default; give a whole table of your own, in your language).
The five add: `other` (Other's name, and the name a host's own Other row is known by), `holds`
("Other (4)"), `otherPlus` ("Other +3"), `share`, `total` ("Total 2,690"), `belowZero` (said of a
value below zero, which has no length in a whole), the groups of the line naming what has no
mark (`noValues`, `notInShares`, `belowZeros`, `zeros`, `tooSmalls`, `noPaths`) and its one
count when no name a group fits (`notDrawn`, "5 not drawn"), the line a
chart that draws nothing writes where it would be (`noRows`, `everyMissing`, `noneAbove`,
`notWhole`, `noRoom`), the words for shares of the parts drawn (`shareOfValued`, `ofValued`
"62% of those with a value", `shareOfAbove`, `ofAbove` "75% of those above zero", `unshared`),
`tooSmall`, `unshown` ("not shown", beside the value of a part a stack of a rate leaves
out past the palette), a flow's `atLeast` ("at
least 1,300", a node that a link with no value enters or leaves), `unvalued` (said of a link, or a
swarm's point, with no value in its table, and of a part with no value in a parts bar's rows when no
share is written; also what `<Chart>`'s live region says of a value a stop's row lacks,
"Paused no value", when it is given no `noValue`), `pathless` (its listed nodes no link has),
`noSource` ("no source") and `notKnown` ("not known"), what a flow's table says where a node has
no path into it to have a share of its source, and where a share is not known,
`outcome` ("worse outcome", "after a worse outcome", beside a flow's node in an outcome's colour
in its tooltip and table), a swarm's
`dotArea` ("Dot area: MRR", its key in words), `noSize` ("no MRR", after its key's ring),
`ringNoSize` ("Ring: no MRR", the ring in words), `sizeBelow` ("MRR below zero", after its ring
when a size is below zero) and `ringSizeBelow` ("Ring: MRR below zero"), and two
groups: `flow`
(`link`, `ofAll`, `ofSource`) and `swarm` (`median`, `dashed`,
`ungrouped`, `group`, `noValue`, `unit`, `perDot`, `perDotShort`, `fewer`, `handful`). Each is optional in a
table written before them. The summaries stay English.

A time chart (`lineChart`, `areaChart`, `columnChart`, `multiplesChart`) reads a `TimeTable`:
its buckets and one list of values per series, a value for each bucket in order, `null` for a
bucket with none. `timeBuckets` makes the buckets, and given your own rows with a date field
(one row per bucket at most, the date as a `Date` or text: `2026-09-30`, or a time to the
second, `2026-09-30T23:30:00` or `2026-09-30T23:30:00Z`; a number is refused), the whole table. Each
bucket starts at midnight in `timezone` (an IANA zone, UTC when left out), and a date or time
with no offset (`2026-09-30T23:30:00`, as a `timestamp` column gives it) is read as the wall
time there, so the same rows make the same chart on any server. `timezone: "America/New_York"`
puts `2026-09-30T22:00:00-04:00` in September:

```tsx
import { lineChart, measure, renderSvg, tableMeasure, THEMES, timeBuckets } from "derive-dashboards/charts";

const rows = [
	{ month: "2026-09-01", signups: 412 },
	{ month: "2026-10-01", signups: 455 },
	{ month: "2026-11-01", signups: 160 },
];
// Twelve months back from November, the last still running, so it is drawn as "so far".
const table = timeBuckets("2025-12-01", {
	grain: "month", count: 12, running: true, rows, at: "month", series: { signups: measure("Signups") },
});
const svg = renderSvg(lineChart(table, {}, { width: 480, height: 200, measure: tableMeasure }), {
	theme: THEMES.light,
});
```

The chart functions, called on their own, check their input before they read it and refuse what
they cannot draw with a `ChartInputError` (code `CHART_INPUT`), whose `field` names the input to
fix: a list that is not a list (`rows`), a measure left out (`measure`: "Expected a measure, such
as measure("Sessions")."), a grain they do not know (`x.grain`), a `focus` key that names no
series (`focus[0]`), two series with one key (`series[1].key`), a `timeBuckets` series key no row
has (`series.signups`), a grid with more or fewer rows of values than rows (`values`), where it is
drawn named at `env` (a size that is not a number of pixels above zero, `env.width`; no text
measurer, `env.measure`: "Expected a function that measures text, such as tableMeasure."), a
number where text belongs ("Expected text. Convert a number with String() before drawing."), a
row's name that is null, as a query's NULL group is ("Expected text, not null. Give the group a
name, for example with ?? "None"."),
more or fewer values than buckets, buckets out of order, text that is no number, an
infinity, a currency that is no ISO 4217 code (`currency`, in any case) and a locale that is not
one (`locale`). `renderSvg` refuses a scene of no size the same way. Pass numbers, decimal text
as a driver sends a numeric (`"31900.50"`, drawn as its number and written with every digit by a
`measure`), or null (NaN is drawn as no value), and buckets in time order.

### Chords, looms, slopes, intervals, densities, calendars and rings

Seven more kinds, each a plain function of `derive-dashboards/charts`, `(data, options, env)`
to a scene, drawn by `renderSvg` or `<Chart>` as the others are. Six are the pictures of the
tiles above ([Parts, calendar, slope, interval, density, scatter, chord and loom
tiles](#parts-calendar-slope-interval-density-scatter-chord-and-loom-tiles)); the ring is the
one a number tile draws beside its number. Every option is checked as the other kinds' are: an
option key a function does not take is refused with a `ChartInputError`, naming the one it most
likely meant. The pictures are the gallery's own cards (`packages/charts/gallery/`), framed as the five's above are.

![A chord: five plans round a ring, a ribbon each way between two plans in its sender's colour, each plan's name with what it sent and received under it.](images/chord.svg)

![A loom: plans last year down the left, plans this year down the right, a ribbon for each pair running from one plan's colour to the other's.](images/loom.svg)

![A slope chart: regions ranked by revenue last quarter on the left and this quarter on the right, a line between each region's two places, the ones that moved in colour.](images/slope.svg)

![An interval chart: test variants, each a dot on a pale bar from its low to its high, judged against a line at no change.](images/interval.svg)

![A density chart: deal size of won and lost deals, a curve for each over a pale fill, a dashed median on each.](images/density.svg)

![A calendar: three months of signups, a block for each month, a square for each day, deeper for more.](images/calendar.svg)

| Function | Its data | Options, besides `title`, `subtitle` and `source` |
| --- | --- | --- |
| `chordChart(data, options, env)` | `{ links, nodes? }` (`ChordData`): each link `{ from, to, value }` by key, a value a number, decimal text or null; `nodes` gives things a `label`, a `slot` or `color`, and their order round the ring (left out, largest first) | `measure` (required); `slot`, the largest thing's palette place |
| `loomChart(data, options, env)` | a chord's data | `measure` (required); `fromLabel` and `toLabel`, a word over each side; `slot` |
| `slopeChart(rows, options, env)` | a dumbbell's rows: `{ label, key?, from, to, other? }` | `measure`, `fromLabel` and `toLabel` (all required); `points`, how a share's change is written ("4 pts"); `focus`, rows to name; `slot` |
| `intervalChart(rows, options, env)` | `{ label, key?, value, low, high, other? }` | `measure` and `intervalLabel` (both required); `reference`, the line, `{ value, label }`; `sort`, `"given"` (the default) or `"value"`; `slot` |
| `densityChart(points, options, env)` | a swarm's points: `{ label, key?, value, group? }` | `measure` (required); `references`, upright cut-offs, `[{ value, label }]`; `slot`, the first group's palette place |
| `calendarChart(table, options, env)` | a `TimeTable` of days with one series, as a line chart takes | `weekStart`: `0` Sunday, `1` Monday (the default) or `6` Saturday; `slot`; `best: false` leaves the busiest day's outline out |
| `progressChart(given, options, env)` | `{ value, goal }` | `measure` (required); `slot`. It has no header. |

- **chordChart**: among a few things, how much moves from each to each other, and who gains. A
  piece of the ring a thing, as long as what it sends and receives together; a ribbon for each
  direction of a pair, the same width at both ends, in its sender's colour, touching the ring
  where it leaves and stopping short where it arrives. A link from a thing to itself is not
  drawn, and the words say how much stayed. Names stand level round the ring with "12 out · 9
  in" under them. The six largest things take palette places and the rest are grey; only for
  want of room do the smallest fold into Other. Pointing at a piece or a ribbon fades the rest.
  Two links of one from and to are refused, naming both; a link back the way another came is a
  link of its own.
- **loomChart**: one step between two sets, senders down the left and receivers down the right,
  each ribbon blending from its sender's colour to its receiver's. Where any thing is on both
  sides, both sides take one order. Follow the names at each end to read a move. A ribbon joining
  the same name on both sides counts what stayed. Its height can shift as the totals change.
- **slopeChart**: the order then on the left, the order now on the right, a straight line a
  row. Places are counted over every row given; equal values share a place, and the lowest is
  first where the measure is better lower. Lines that changed place wear the chart's colour and
  the rest are grey, with no good or bad colour. A row with no value on one side says "not in"
  that side. Fewer than two rows with both values have no order to compare, and it says so.
- **intervalChart**: a dot a row on a thin pale bar from its low to its high, lying down like
  ranked bars. With a `reference`, a row is coloured only when its whole interval is clear of
  the line, and one that crosses it is grey and called not settled; where the measure says
  which way is better, a clear row is good or bad, and the axis's ends say worse and better. A
  row with an estimate and no interval draws its dot alone. It does not take `points`.
- **densityChart**: how the values of two or three groups are spread, one over the other. All
  groups share one set of even bands, and each curve is a smooth line through its group's share
  of its values in each band, over a pale fill, with its median dashed: there is no kernel and
  no bandwidth, so the curve is the numbers a pointer is told. A group of fewer than 30 values
  gets its median and no curve; past three groups the smallest are lines with no fill.
- **calendarChart**: a square a day, stronger for more, the busiest outlined, and a key under
  the header. The span chooses the arrangement: up to about three months a block for each
  month, longer a column for each week. A day of zero is the palest square, a day with no value
  an empty square with a dashed edge, and a day still running (a bucket marked `partial`) its
  true shade under a dashed edge, which the key calls "Partial day". The arrow keys move to the
  square drawn that way.
- **progressChart**: how much of a goal is reached, as a ring alone in a small box, with no
  words: the number beside it says them. Past a goal the measure says is a limit (better down)
  the arc is the bad colour. With no value or no goal, a goal of zero or less, a value below
  zero, or a measure that does not add up, it draws no ring.

```ts
import {
	calendarChart,
	chordChart,
	densityChart,
	intervalChart,
	loomChart,
	measure,
	progressChart,
	renderSvg,
	slopeChart,
	tableMeasure,
	timeBuckets,
} from "derive-dashboards/charts";

const env = { width: 560, height: 320, measure: tableMeasure };
const customers = measure("Customers");

// A chord and a loom: links by key; `nodes` only renames, colours or orders things.
const moves = {
	links: [
		{ from: "starter", to: "team", value: 310 },
		{ from: "team", to: "starter", value: 54 },
		{ from: "team", to: "business", value: 120 },
		{ from: "starter", to: "starter", value: 4200 }, // stayed: not drawn in a chord
	],
	nodes: [{ key: "starter", label: "Starter" }, { key: "team", label: "Team" }, { key: "business", label: "Business" }],
};
renderSvg(chordChart(moves, { measure: customers }, env));
renderSvg(loomChart(moves, { measure: customers, fromLabel: "Last year", toLabel: "This year" }, env));

// A slope chart: a value then and a value now a row.
renderSvg(
	slopeChart(
		[
			{ label: "North", from: 62_400, to: 51_000 },
			{ label: "South", from: 40_100, to: 63_700 },
			{ label: "East", from: 38_000, to: 39_500 },
		],
		{ measure: measure("Revenue", { currency: "USD" }), fromLabel: "Last quarter", toLabel: "This quarter" },
		env,
	),
);

// An interval chart: an estimate and its two ends a row, judged by a line.
renderSvg(
	intervalChart(
		[
			{ label: "Shorter form", value: 0.042, low: 0.011, high: 0.073 },
			{ label: "New button", value: 0.008, low: -0.02, high: 0.036 },
		],
		{
			measure: measure("Lift in conversion", { percent: true, better: "up" }),
			intervalLabel: "95% interval",
			reference: { value: 0, label: "No change" },
		},
		env,
	),
);

// A density chart: a swarm's points, each with its group.
renderSvg(
	densityChart(
		[
			{ key: "d1", label: "Deal 1", value: 8200, group: "Won" },
			{ key: "d2", label: "Deal 2", value: 5100, group: "Lost" },
			// ...thirty or more a group for a curve
		],
		{ measure: measure("Deal size", { currency: "USD" }) },
		env,
	),
);

// A calendar: a TimeTable of days, one series.
const days = timeBuckets("2026-09-01", {
	grain: "day", count: 3, rows: [{ day: "2026-09-01", n: 12 }, { day: "2026-09-02", n: 0 }, { day: "2026-09-03", n: 7 }],
	at: "day", series: { n: measure("Signups") },
});
renderSvg(calendarChart(days, { weekStart: 1 }, env));

// A ring: a value and its goal, in a small box.
renderSvg(progressChart({ value: 360, goal: 500 }, { measure: measure("Tasks closed") }, { width: 48, height: 48, measure: tableMeasure }));
```

The older kinds take new options too:

| Function | Option | What it does |
| --- | --- | --- |
| `barChart` | `goal: true` | Each row's `against` is its goal: a pale band behind a thinner bar, the gap written and judged. Where the measure says down is better the goal is a limit, its tick alone with no band. Refused with `around` and with names inside. |
| `barChart` | `names: "beside"` or `"inside"` | Where each row's name is written: beside the bars (the default), or inside each bar with the rows packed close. A bar that runs left (below zero, or around a level) keeps its name beside it. |
| `barChart` | `around: { value, label }` | The level every bar starts at; each bar carries its signed difference. A row's own `against` is refused with it. |
| `barChart`, `lineChart` | `points: (size) => string` | How a share's difference from a goal, a level or another line is written: "4 pts". |
| `lineChart` | `between: [key]` or `[key, key]` | Fills between a series and its own period before (the series' `previous` values, a value for each bucket), or between two series. |
| `lineChart` | `around: { value, label }` | Reads one series around a level, filled between line and level, good and bad sides only where the measure says which way is better. A chart that fills draws its lines straight. |
| `columnChart` | `shade: true` | One series: each column as strong as its value is far from zero, with the heatmap's key. Two series or more are refused. |
| `multiplesChart` | `shape: "line"` or `"columns"` | Each panel a line (the default) or columns standing on zero; a measure that does not add up keeps its lines. |
| `partsChart` | `names: "over"` or `"under"` | Above, under [partsChart](#partschart). |
| `swarmChart` | `curve: true` | Above, under [swarmChart](#swarmchart). |
| `scatterChart` | `fit: "line"` or `"smooth"` | A line by least squares or a smooth fit, in ink through every point, or one a group in its colour; a line needs 10 points and a smooth fit 50. |
| `scatterChart` | `corners: { topLeft?, topRight?, bottomLeft?, bottomRight? }` | Names written small and grey in the plot's corners. With exactly one `references` level on each axis, the two lines part the plot in four and the summary counts the points in each named quarter. |
| `scatterChart` | `panels: true` | Each group in a small plot of its own, on the same two axes, each with its own fit. |
| `scatterChart` | a point's `image` | A picture drawn as the point's mark over its dot: only from an address that starts `https:` or `data:image/` (`pictureAllowed`), for 80 points or fewer, and not beside a `size`. |

A scatter says its two values move together ("Revenue tends to rise with Seats") only when that
many points carry it: from eight points, with Fisher's z past 1.96. Otherwise it says "No clear
link between Seats and Revenue in these 12 points", and where some group's own link runs against
all the points' together, "The link between Seats and Revenue differs by group."

The words of the new kinds are in `env.words` with the rest: `chord`, `slope`, `interval`,
`density`, `calendar`, `progress`, `scatter` (its fits, panels and `linkByGroup`), `bars` (a
goal's band) and `line` (`periodBefore`). Each is optional in a table written before them.

A renderer that draws scenes itself (not through `renderSvg` or `<Chart>`) meets these in a
scene:

- **`Blend`**, a new member of `Fill`: `{ blend: [paint, paint], from: [x, y], to: [x, y] }`, a
  fill that runs from one colour to the other along a line, in the picture's own coordinates (a
  loom's ribbon). A switch over `Fill` needs a branch for it; `fillPaint(fill)` gives the one
  colour of any fill, a blend's first.
- **`TintFill`**, a new member of `Fill`: `{ tint: paint, strength }`, a colour mixed evenly into
  the surface (in OKLab) from 0 (the surface) to 1 (the colour): every shaded mark (a heat
  grid's cell, a treemap's, a calendar's day, a shaded column) is one, where it was a paint and
  an `opacity`. `tintCss(fill)` writes it as CSS for a page, `tintPaint(fill, paint, theme)` as a
  standalone picture paints it, and `isTint(fill)` tells it from a fade or a blend; `fillPaint`
  gives its colour. A text on such a mark carries `on`, its tint: draw it white below the
  OKLCH lightness `WORDS_TURN` (0.72) of that tint's colour and near-black above
  (`wordsOn(on, theme)` for a theme of hex colours, `TINT_WORDS_RULE` for a stylesheet).
- **`ImageNode`**, a new member of `SceneNode` (`kind: "image"`): a picture, `href`, `x`, `y`,
  `width`, `height`, and `round` to cut it to a circle. It is drawn over a mark that stands
  without it, so a picture that does not load leaves that mark. Check `pictureAllowed(href)`
  before you load one. A switch over node kinds needs a branch for it.
- **`Hover.isolate`**: the chart's stops are read alone. With one pointed at or held, every other
  mark fades back and the stop's own marks stand at full strength: those whose key is the stop's,
  or one it names in its `alone` (`HoverStop.alone`: a chord's piece names its ribbons).
- **`Hover.stride`** and **`Hover.across`**: how many stops the Up and Down keys, and the Left
  and Right keys, move (a calendar's week); left out, one.

## Export

Every tile with rows has a CSV button beside Rows. It saves the rows and columns of the tile's
answer, in the answer's order, as a file named by the tile's title. The file is made in the
browser from the answer the tile already holds: nothing more is asked of your server. Numbers
are their own digits, never as the tile formats them, so an exact amount keeps every digit and
a spreadsheet reads a number; a money column's heading carries its currency ("Revenue (USD)")
and a duration's says seconds. A percent is in percent points with its sign (42.5%). A text
that begins as a formula does (`=`, `+`, `-`, `@`) is led by an apostrophe, your words for
Other and a total included, so no cell runs as one.

`<DashboardsProvider csv={false}>` leaves the button out. For a button of your own,
`downloadCsv(title, csvOf(answer, messages))` saves the file the button saves: named by the
title, less what a file system refuses and with each run of spaces written as one, and led by
a byte order mark, without which a spreadsheet misreads any letter outside ASCII. `csvOf(answer, messages)` is the text alone,
and `exportRows(answer, messages)` the rows before they are joined. A cell that is no finite
number is written as the text it is, guarded as any text. An exact cell written with an
exponent has it written out, up to a power of four hundred; past that it is written as it is.

## Your own controls: the context

Draw your own controls above a dashboard (a region, a saved search, a currency, "view as"), and
every answer the kit draws follows them: tiles, drills, records, value lists and the builder's
preview. The kit never reads what they are. You set one JSON value, `context`, on the provider;
your server checks it and hands it to your own code.

A region picker that narrows every tile, end to end:

```tsx
// 1. Your control, your state (or your own URL).
const [region, setRegion] = useState<string>();

// 2. The provider sends it with every request.
<DashboardsProvider client={client} context={{ region }}>
	<RegionPicker value={region} onChange={setRegion} />
	<Dashboard id="ops" />
</DashboardsProvider>
```

```ts
import { defineContext, deriveDashboards } from "derive-dashboards";
import { z } from "zod";

// 3. Your server checks it (any Standard Schema: zod, valibot, arktype). A request with no
//    context gives the schema `undefined`: a default makes that the empty pick.
// 4. Your own code reads it: here, one required filter.
const dashboards = deriveDashboards({
	// ...model, viewer, access, connections
	context: defineContext({ schema: z.object({ region: z.string().optional() }).default({}) }),
	compose: {
		required: ({ context }) =>
			context.region === undefined
				? []
				: [{ on: "orders", filter: { member: "orders.region", op: "in", values: [context.region] } }],
	},
});
```

Four touch points, all typed: `defineContext` types every callback's `context`, and the
schema's input types `client.withContext`, `dashboards.api.*({ context })` and
`$Infer.Context`. A value your own query engine reads goes the same way: a `queryProvider`'s
`answer(read, { context })` reads it instead of step 4.

- **What changes when it changes.** The dashboard, its tiles, the preview, value lists, labels,
  metadata, notes, the dashboard list and history read again in place, keyed by the context's
  content (a new object with equal content changes nothing). Tiles wait for the dashboard read
  under the new context. An open drill closes without reading again, records listed in place wait
  for their tile's new answer, and a tile's CSV waits too. Nothing remounts.
- **On the server.** `context.schema` checks it after sign-in; `context.resolve(picks, { principal,
  request, origin })` (optional) turns it into what your callbacks read, once per call: load a
  saved search, check a "view as". `origin` is the dashboard the call reads for, or `{ kind: "free" }`.
  Refuse with `refuseContext("forbidden" | "invalid", message)`; the message is shown to the
  viewer as written. Every callback that runs for the call gets it: `access.can` (fourth
  argument), `access.sensitive`, `time.weekStart` (with the request), `compose.required`,
  `hosted.get`, connection and store factories, providers and custom sources, plugin endpoints
  and hooks. `viewer` is never given it (it reads the request as sent).
- **Trust.** It is what the browser sent, checked by you. It may narrow and choose; identity and
  tenant come only from `viewer`, and locks, tenant scope and row policy apply whatever it says.
- **Caching and links.** A drill drawn under one context is stale under another; a records cursor
  opens only for the context and viewer that opened it. Answers under a context are not kept in
  the answer cache unless you set `context.cacheable: true` (your context and the viewer decide
  every answer).
- **Wire.** One header (`x-dashboards-context`), at most 6 KB encoded; a value that is not plain
  JSON or is too large is refused by each request before it is sent (the dashboard still draws,
  its tiles saying why). A request carrying it never follows a redirect (a trailing slash
  included), and a cross-origin host allows the header in its CORS preflight. Outside React,
  `client.withContext(picks)` gives a client bound to it; on the server,
  `dashboards.api.*({ context })` (it wins over a request's header, `undefined` included) and
  `dashboards.handler(request, { viewer })` for a route that signed the viewer in already. An
  agent's tools take it per call: `addDashboardTools(server, dashboards, { viewer, context })`.

## A widget of your own

A widget the library does not draw is a **kind** of your own, in two halves. `defineKind` says
what it is: its options, the queries it asks and what a new one starts as. It has no React in it,
and the server checks every write with it. `kindView` says how it is drawn. The library's own
kinds are made the same way (`kitKinds`).

```ts
// kinds.ts: the server and the page both import this.
import { defineKind } from "derive-dashboards/kinds";
import { z } from "zod";

export const wardMap = defineKind("ward-map", {
	label: "Ward map",
	options: z.object({ short: z.number().int().min(0).default(2) }),
	queries: { beds: "required" },
	start: () => ({
		title: "Free beds",
		options: {},
		size: { w: 6, h: 4 },
		queries: {
			beds: {
				kind: "aggregate",
				source: "bed",
				measures: [{ id: "free", measure: "bed.free" }],
				dimensions: [{ id: "ward", member: "bed.ward" }],
			},
		},
	}),
});
```

```tsx
// views.tsx: the page alone.
import { kindView, type TileProps } from "derive-dashboards/react";

function WardMap({ data, options }: TileProps<typeof wardMap>) {
	return (
		<ul>
			{data.beds.rows.map((row) => {
				const free = row.value("free");
				return (
					<li key={row.id} data-short={typeof free === "number" && free <= options.short}>
						{row.text("ward")} <b {...row.mark("free")}>{row.text("free")}</b>
					</li>
				);
			})}
		</ul>
	);
}

const views = [kindView(wardMap, { Tile: WardMap })];

deriveDashboards({ /* model, viewer, access, connections */ kinds: [wardMap] });
<DashboardsProvider client={client} kinds={views}>{children}</DashboardsProvider>;
```

That is all of it: the widget is offered under Add widget, drills, undoes, publishes and shows in
history as any other does. A dashboard in code names kinds in `defineDashboard`'s third argument
(`{ kinds: [wardMap] }`). [Four small apps](../examples/widgets/README.md) each make one: a ward
map, a sales goal of two queries, a newsroom's text and its own rows, and a billing table.

| `defineKind(name, …)` | |
| --- | --- |
| `label` | What a person calls it. |
| `title` | `"optional"` where one may have no title. Its frame then keeps only its actions. |
| `options` | Its options, as any Standard Schema of an object (zod, valibot, arktype); a list goes under a key of it. It answers at once. `keepDateRange`, `keepFilters` and `empty` are every widget's, and never in it. |
| `queries` | The queries it asks, by name: `"required"`, or `"optional"` where it can be drawn without. `{}` asks for nothing. |
| `start({ scope, tab, context })` | What a new one is: `{ title?, options, size, queries? }`. |
| `add` | `opens`: the query `"builder"` (as it is for a kind that asks for one query), the kind's own `Editor` as a `"page"`, or `"nothing"`. `group` heads it in the panel; `offered: false` leaves it out. |
| `smallest` | The smallest it reads at, in grid units. |
| `upgrade(saved)` | Options saved in an older shape, as the schema now takes them. It is called on every read with what is stored, so it returns the current shape as it is. Nothing stored is rewritten. |

| `kindView(kind, …)` | |
| --- | --- |
| `Tile` | Draws one. |
| `Editor` | A page of its own to edit one in, given `options`, `issues`, `update`, `queries`, `setQuery` and `removeQuery`. The page around it has the title, Save and Cancel, and says what does not fit: until it does, `options` has what was typed over the last that did. |
| `useData` | For a kind that asks for no query: a hook that gives [rows of its own](#rows-of-its-own). |
| `icon` | Beside its label under Add widget. |

### What a tile is given

`data` has each query by its name. A required one is ready whenever the tile is drawn: the
library says loading and failed itself. An optional one is `{ state: "none" }`, `"loading"`,
`"failed"` or ready. Where none of them could be read the library says that too.

| Of a ready answer | |
| --- | --- |
| `rows` | Each with `value(column)` (a number, a text, a yes or no, or null), `text(column, { places? })` as the library writes it, and `mark(column?)`, which an element spreads to open what is behind it. Columns are named by the ids the widget's query gives its entries. Only the first query the kind names that was read opens records: required ones come first. On any other `mark` is undefined. |
| `columns`, `total`, `count`, `more`, `sort`, `sorted` | What there is, the row that adds the others up, and how to ask for more rows or another order. `sort` is there for [rows of its own](#rows-of-its-own); a query's are ordered by its `order`, and [`useTable`](#a-table-of-your-own) puts the rows that came in another. |
| `updating` | The rows are to the question before: the next are on their way. |
| `answer`, `query` | The whole answer with its receipt, as the library's own renderers read it, and the question as the widget stores it. |

No rows is an answer too, drawn by the tile. Two queries of one widget are asked together, under
the same viewer, filters and dates, but one may take a filter the other's source has no field for:
before you divide one by the other, compare `answer.receipt` and `query`
([Cutback](../examples/cutback/comparison.tsx) does).

Beside `data` and `options`: `widgetId`, `dashboardId`, `title`, `context` (the provider's),
`locale`, `percentPlaces`, `timeZone`, `messages`, `drill`, `link`, `slots`, `notes` and `fit`.

### Editing one where it is

A kind with no page or builder is edited in its tile. A press on it, Enter or its Edit button
enters it; Escape or a press elsewhere leaves. Its title is typed in its own heading meanwhile. `editing` is there only while the dashboard is
edited:

```tsx
function Words({ options, editing }: TileProps<typeof words>) {
	if (editing?.active !== true) return <p>{options.text}</p>;
	return (
		<textarea
			value={options.text}
			onChange={(e) => editing.update({ text: e.target.value }, { step: "text" })}
		/>
	);
}
```

`update` changes the options it names and leaves the rest, so two people who change different ones
both keep their change. What is typed is drawn at once and sent after a pause; changes that name
one `step` are one step of Undo. `{ remove: ["text"] }` takes an option out. An option that is an
object is edited entry by entry, one level down.

### Rows of its own

A kind with `queries: {}` may read its own rows, from your endpoint or a cache you have. The
library then draws its loading and failed states, keeps the last rows while the next load, and
offers the file.

```tsx
kindView(stories, {
	Tile: Stories, // OwnTileProps<typeof stories>: the rows are data.own
	useData: ({ options, request }) => {
		const { data, error, refetch } = useQuery({
			queryKey: ["stories", request.key],
			queryFn: () => fetchStories(options.desk, request.dateRange, request.sort),
		});
		if (error) return { state: "failed", error, retry: refetch };
		if (data === undefined) return { state: "loading" };
		return { state: "ready", rows: { for: request.key, columns, rows: data } };
	},
});
```

`request.key` changes when anything the rows depend on does: the options, the dashboard's filters
and dates, the viewer's picks, the provider's `context` and the order asked for. A widget with
`keepDateRange` or `keepFilters` is asked for with no dates or no filter picks but its own. Give back in `for` the key the rows answer,
so rows that arrive late are never taken for the ones asked since: they are not drawn. To show
some of your own meanwhile, give them as `{ state: "loading", before }`. A row's `open` runs when it is
pressed, a column with `sortable: true` can be ordered by (`request.sort`, of every row), and
`csv()` gives every row where a page holds only some.

### A table of your own

`useTable(data.own, { ...options, editing, locale })` turns ready rows and the options
`columnSettings` and `columnOrder` into columns in their order with their names and widths, rows
written as each column is set, and the sort. `ColumnMenu` is a heading that renames, orders, hides,
sizes and moves its column, and takes steps of your own (`MenuStep`) as children. The markup is
yours. The library's table is made of the same two, so its columns are edited the same way.

```tsx
const table = useTable(data.own, { ...options, editing, locale });
<th>{table.edit === undefined ? column.label : <ColumnMenu column={column} edit={table.edit} sorting={table} />}</th>
```

For a person's column changes to be kept, the kind's options take both:

```ts
import { type ColumnSetting, isColumnSetting } from "derive-dashboards/kinds";

const options = z.object({
	columnSettings: z.record(z.string(), z.custom<ColumnSetting>(isColumnSetting)).exactOptional(),
	columnOrder: z.array(z.string()).exactOptional(),
});
```

To draw the library's table your way and keep its builder, give `kindView(kitKinds.table, { Tile })`.

### What your app keeps about a widget

What is your app's business and not the kind's goes in the document's `ext`, under your app's key,
with each widget's part in `widgets` by its id. It is copied when the widget is duplicated, goes
when it is removed and comes back on Undo:

```ts
const { apply } = useDashboardEditor(dashboardId);
void apply([
	{ type: "ext.set", app: "billing", v: 1, edit: { in: "widgets", set: { [widgetId]: { currency: "EUR" } } } },
]);
```

### Older ways

`renderers={{ mine: Component }}` for a kind of your own, `drawsItself` and `withQueries` still
work, and say in the console, while developing, that they are the older way. A kind defined with
`defineKind` has everything they do. `renderers` stays for a chart kit and for the look of a kind
the library draws.

## Your own view

For a custom component, first decide whether the app or a saved dashboard supplies the
filters. The [Cutback example](proposals/cutback-reads.md) runs both paths with the public
client. The [design proposal](proposals/custom-analytics.md) discusses when to use each.

`<Dashboard>` is made of hooks a view of your own can use as they are:

| Hook | Gives |
| --- | --- |
| `useDashboard(id, events, editable)` | The dashboard's current document and version, what the viewer may do, its draft editor, and `refresh`. |
| `useTiles({ dashboardId, doc, tab, picks, source, onStale })` | Each tile's answer as it streams in, and which are still on their way; a tile is asked for again only when what its answer depends on changes. |
| `useBoard(props, root)` | Pass the ref of the dashboard container so the kit can prioritize visible tiles. Returns everything `<Dashboard>` shows at once: the view in the URL, the draft, the review, the panels and the tiles. |

A refusal from the server is a `DashboardsError` with the handler's `code`
(`DashboardsErrorCode`, a union of the library's codes, so a `switch` over it is checked)
and `status`:

```ts
try {
	await client.publishDraft(request);
} catch (error) {
	if (error instanceof DashboardsError && error.code === "HEAD_MOVED") reviewAgain();
}
```

## Words and look

`messages` on the provider replaces any word the components show (`ENGLISH` holds the
defaults). `theme.css` is in one cascade layer, `@layer derive-dashboards`, so any rule of yours wins
over it without `!important`. It uses logical properties (right to left works) and sizes the
drill panel by its own width (container queries), not the window's. `theme.css` is optional: every class is `dd-*` and every value a `--dd-*` variable,
light and dark.

When translating the drill, supply these entries in the provider’s `messages`. The defaults are English. The paging functions receive formatted strings, including any grouping separators your locale uses.

| Message | Where it appears |
| --- | --- |
| `drillMetricTotal(metric)` | Names the denominator when a share refers to a metric total. |
| `drillOfChart(total)`, `drillOfWhole(whole)` | After the share's percent, what the share is a share of: "of 3,654 in this chart" for a first step, "of Canceled" for a deeper one (`whole` is undefined where there is no name to say). |
| `drillMoreFields` | The menu of the fields a line of them had no room for ("More"). |
| `drillShareHead` | The head of a Breakdown's share column. |
| `drillByShort` | The word before Breakdown's fields and Over time's grains, laid out as buttons ("By"). A screen reader hears `drillBy`. |
| `drillBesideAt` | A mark's place among the marks beside it, in the drill's header: `(at, count) => "2 of 8"`. |
| `drillBesidePrevious`, `drillBesideNext` | The buttons to the mark before and the mark after ("Previous", "Next"). |
| `drillCompareGroup(group)` | Accessible name of the button that opens a group comparison. |
| `drillGroupedBy(field)` | Names the field under the selected group in the group comparison dialog. |
| `drillRecordPages` | An object with `previous` and `next` button labels and `range(first, last, loaded, total?)` for the visible records. The total can be unknown. |

The editor's tab strip and the widget builder's Options have words of their own, in the same
`messages`:

| Message | Where it appears |
| --- | --- |
| `addTab`, `newTab(n)` | The button after the tabs, and the name a new tab is given ("New tab", "New tab 2"). |
| `tabName`, `tabNameEmpty`, `tabNameTaken(title)` | The name field a tab becomes while it is renamed, and what it says of an empty name or of a name another tab has. |
| `tabOptions(title)` | The name of the menu button on each tab. |
| `renameTab`, `moveTabLeft`, `moveTabRight`, `removeTab` | The menu's items. |
| `removeTabAsk(title, tiles)`, `removeTabYes`, `lastTab` | The question before a tab and its tiles are removed, what the Remove item reads while it asks ("Yes, remove"), and why the only tab cannot be. |
| `optionNames`, `optionHelp` | A short name and a line of help for each display option the builder sets, by the option's name (`{ secondary: "Second figure" }`). Give only the ones you translate: the rest stay English. |
| `optionAutomatic`, `optionNone` | A one-entry option's first choice: the tile picks for itself, or shows nothing there. |
| `optionsCleared(names)` | Said beside the preview after a change cleared options the tile no longer takes, by their short names. |
| `kindSays` | What each chart kind is, in a line, by kind (`{ line: "A value over time." }`): its chip's title, and under its sketch before a measure is picked. Give only the ones you translate; a kind of your own with no line says nothing. |
| `kindNeeds(kind, need)` | Said over the preview while the picked kind lacks what it draws from. `need` is `time` (dates to run along), `whole` (the whole period, for a kind with no time axis), `split` (a field whose values it compares), `cross` (a second field) or `steps`. |
| `moreFields` | After the fields offered for a need: opens Group by on its search. |

### A skin of your own

`theme.css` alone is the default look: nothing else is needed. A skin is a block of `--dd-*`
variables on `:root` and, if you want cards, the `tiles` prop. No rule of yours needs to name
a `dd-*` class.

| Variables | What they change |
| --- | --- |
| `--dd-bg`, `--dd-surface`, `--dd-line` | The page behind the tiles, a tile's own ground, and every rule and border. A chart's gridlines are drawn in the line's colour at part strength, so a heavy border leaves a plot quiet. |
| `--dd-ink`, `--dd-muted` | Text, and quieter text: labels, axes, a table's header. |
| `--dd-accent`, `--dd-accent-soft` | Focus rings and links, and the tint of what is being edited (the edit bar, a changed tile's mark). Never what is chosen. |
| `--dd-primary`, `--dd-on-primary` | A view's one main action (Review and publish, Add widget, Apply) and the text on it; and the colour of what is chosen: a pressed chip's edge and its wash (`--dd-chosen`), a ticked box's fill. Ink and the tile surface when unset; set them to the colour of the host's own primary buttons. |
| `--dd-good`, `--dd-warn`, `--dd-danger` and their `-soft` tints | Better, caution and worse, wherever they are said. |
| `--dd-series-1` to `--dd-series-6`, `--dd-other` | The chart palette. The first also draws a lone series, a table's bars (each on a track that is a tint of its own colour) and heat cells. |
| `--dd-radius` | A tile's corners: 10px unless you say otherwise. A control's (a button, a chip, a field, a menu), what sits inside a control, and the smallest things' (a bar's end, a cell, a tick box) follow it (`--dd-radius-control`, `--dd-radius-small`, `--dd-radius-mark`), so `0px` squares everything and a large one rounds a tile without turning its buttons into pills. Nothing is a pill. |
| `--dd-control`, `--dd-control-small` | How tall a control is: a button, a field or a filter in a row of them (32px), and one in a row of choices or inside something else (28px). |
| `--dd-gap`, `--dd-row`, `--dd-card-shadow` | The room between cards, a grid row's height, and the shadow under a card or the sheet. |
| `--dd-pop-shadow` | The shadow under what floats over the page: the drill's window, a filter's popover (`--dd-fb-shadow` follows it), a chart's tooltip, a tile while it is dragged, the Share note and its panel, and the line that says the dashboard cannot be read again. `none` for a flat skin. |
| `--dd-fit-most` | The most a chart of rows grows to draw every row on a dashboard ([How tall a tile is](#how-tall-a-tile-is)). |
| `--dd-font`, `--dd-font-display` | Every word and number; and, when you set the second, the face of the dashboard's name, a tile's title and a number tile's large value. |
| `--dd-table-pad-x`, `--dd-table-pad-y` | A table cell's padding: how dense a table is. |
| `--dd-table-font` | A table's text size (14px): a host whose own tables are smaller sets it. |
| `--dd-table-head`, `--dd-table-head-ink`, `--dd-empty-ink` | The ground and text of a table's header row (the tile's own and `--dd-muted` when unset), in a tile and in the drill, and the ink of a cell with nothing to say. |
| `--dd-tile-pad-x` | The room at a tile's start and end (22px), so every title starts on one edge. |
| `--dd-number-ink`, `--dd-number-size`, `--dd-number-least`, `--dd-number-body`, `--dd-number-alone` | A number tile's figure: its colour (the tile's ink when unset), the most it grows to (38px), the least it shrinks to before it is written short (14px), and the height kept for it and the line under it (62px), or for a figure alone (42px), so its row does not move as answers arrive. |
| `--dd-table-compact-pad-x`, `--dd-table-compact-pad-y` | A compact table's cell padding (8px, 4px): the closer rows a tile with `display.compact` asks for. |

For the previous light theme, set `--dd-radius: 4px`, `--dd-accent: #1d5fd3` and `--dd-accent-soft: #e2ebff` on your dashboard container. The previous dark accent and tint were `#79a2fd` and `#1b2a4f`.

Each kind of thing is drawn one way, whatever part of the library it is in, so a skin changes
all of them together and none is left behind:

- **Chosen.** A pressed chip or segment has the edge of `--dd-primary` and its wash
  (`--dd-chosen`, a tenth of it), so it stands out from the chips beside it and is never taken
  for the view's one filled button. A ticked box is filled. The chosen row of a list (a date
  preset, a version in History, the dashboard that is open) has the same wash, with its words
  heavier; the row under the arrow keys has the wash alone. An open tab is in ink over a line of
  ink. The default violet accent marks focus and links. A row that opens what is behind a value (a
  table's row, a row of the drill) is tinted with the data's own colour, `--dd-series-1`.
- **Corners.** A tile's, a control's, what sits inside a control, and a bar's or a cell's: the
  four in the table above, and no others.
- **Shadows.** Only what floats casts one, and it is `--dd-pop-shadow`.
- **Words.** Three weights (400, 500, 600), nothing under 12px, and a label in the case it was
  written in: no label is set in capitals.

`packages/react/test/language.laws.test.tsx` reads every rule of the stylesheet and holds it to
these, so a part added later cannot be drawn its own way.

An editorial skin, for example: serif type, square corners, cream stock.

```css
:root {
	--dd-bg: #efe9dc;
	--dd-surface: #f8f4ea;
	--dd-ink: #1f1a14;
	--dd-muted: #6d6456;
	--dd-line: #d5ccb9;
	--dd-accent: #8c1d18;
	--dd-accent-soft: #f0d9d3;
	--dd-radius: 0px;
	--dd-font: "Iowan Old Style", Palatino, Georgia, serif;
	--dd-series-1: #8c1d18;
}
```

A dark skin starts from the library's own: put `data-theme="dark"` on `<html>` and set the
same variables over it. `data-theme="system"` follows the viewer's OS (`prefers-color-scheme`). The palette law holds only the built-in colours to their contrast
and to staying apart for every colour vision: check a palette of your own.

### One sheet, or cards

A dashboard draws its tiles as one ruled sheet: they share hairline rules, with no room
between, and `--dd-card-shadow` falls under the whole sheet. A place the layout leaves without
a tile is bare sheet. To keep each tile a card of its own, with `--dd-gap` between, say so on
the dashboard:

```tsx
<Dashboard id="revenue" tiles="cards" />
```

It is the same sheet, or the same cards, while it is edited: the page an editor arranges is the
page a reader gets, with a grip and a corner on each tile. A mark (New, Edited), a review's
highlight and a tile being dragged are drawn just inside a tile's edge on a sheet, where a card
would show them on its border.

### How tall a tile is

A dashboard sizes a tile by what it holds, read and edited alike, so no row is cut where nobody
can see it is, and a tile on its own rows is no taller than what is in it:

- **A table** draws its first 12 rows, with Other and the total still under them, and a button
  for the rest ("Show 5 more of 17 rows"). The button is where those rows would be, over Other
  and the total, which count them too: what is read down the table adds up. Once every row is
  drawn the same button folds them back ("Show the first 12 rows only"). A table by more than
  one field, or over time, has an Other and a total a group: it keeps those of the groups it
  draws, where they were (under the rows, or between its groups), and the grand total. **A list** draws its first 12 the same way; it has no Other or
  total row to keep. No row scrolls inside the tile; a table too wide for its tile still
  scrolls sideways.
- **A chart of rows lying down** (ranked bars, a funnel, a heatmap, a slope, an interval) is as tall as its rows ask,
  each at its fullest height, up to `--dd-fit-most` (560 pixels). Past that the charts kit
  (`CHARTS_RENDERERS`) closes its rows up, and then the last line counts the ones left out. The
  Recharts kit (`RECHARTS_RENDERERS`) sizes its bars by category the same way, 34 pixels a
  row; past the most it draws every row thinner and counts none, so give such a chart a top N.
- **A number** is as tall as its lines.
- **Small multiples** are as tall as a panel for every series asks, each panel a little wider
  than tall, up to `--dd-fit-most`. The tile's width says how many panels stand across: two on
  a phone, so its series are all drawn there too. Past the most, the panels grow lower, and
  only then is a series left out and named under them. Where a panel's name does not fit beside
  its value, every panel writes its name on a line of its own and the value under it.
- **A parts bar, a chord, a loom and a scatter in panels** are as tall as their bar and names,
  their ring, their two halves or their panels ask, up to `--dd-fit-most`.
- **A chart over time** (a line, columns, an area, a calendar), **a density** and **a scatter in
  one plot** have no height of their own: they keep the rows their tile was given on the grid
  (`h`).

Tiles side by side are as tall as the tallest of them, since they share the grid's rows: a
short chart beside a long table, or beside two tiles stacked, has bare room under what it
holds. Put tiles of like height side by side, and give a short chart a row of its own, where
that room would be large. Until a tile's answer comes it has the rows it was given, so the page
moves once, when it is drawn.

While editing, a tile is the size a reader sees it at, so pressing Edit moves nothing on the
page. A drag is measured against the rows as they are drawn, whatever their heights, and while
it lasts the rows keep the heights they had when it began, so the tiles that make room move no
row under the pointer; they settle to their own heights when the tile is dropped. Making a
table, a list or a chart of rows taller on the grid (`h`) does not make it taller than what it
holds: `h` sizes a chart over time, and says how many rows of the grid a tile takes beside its
neighbours.

A chart of many rows and a table of many rows hold back differently: the table draws 12 and a
button for the rest; the chart closes its rows up to `--dd-fit-most` and then counts the ones
left out under it ("Not drawn here: ..."), with no button. Known gap: a chart has no way to
draw the rest in place. Every row is in the tile's CSV; the table a screen reader is given
for the chart holds the rows it draws. Show the widget as a table to read them all on the page.

A renderer of your own is told when to size itself: `fit` in its props is true on a dashboard
that is being read. One that draws as much as it has then says so on its root element by
spreading `fitted(fit)` there (it is `data-fit="content"`, which the theme sizes a tile by, or
nothing when the tile fills its box), and its tile is as tall as it; one that does not fills
the rows its tile was given, as before.

```tsx
import { fitted, type TileRendererProps } from "derive-dashboards/react";

function MyRows({ answer, fit }: TileRendererProps) {
	return <ol {...fitted(fit)}>{/* every row */}</ol>;
}
```

A renderer that draws with `<Chart>` passes `fit` on, for a chart of rows lying down (ranked
bars, a funnel, a dumbbell, a waterfall, a heatmap, a slope, an interval) or one that says how
tall it is in its own way (a parts bar, a chord, a loom, a scatter in panels): the chart is then as tall as it asks
(`Scene.natural`, the height the kind says it wants with every row at its fullest; a heatmap
draws no more rows than its cells allow at its width, and asks for those), up to
`--dd-fit-most`, and marks its own box. A chart that fills any height (a line, columns) asks
for none; leave `fit` off it.

```tsx
import { barChart, type Env, measure } from "derive-dashboards/charts";
import { Chart } from "derive-dashboards/charts-react";
import type { TileRendererProps } from "derive-dashboards/react";

const revenue = measure("Revenue", { currency: "USD" });
const PLANS = [
	{ label: "Pro", value: 30 },
	{ label: "Team", value: 12 },
	{ label: "Starter", value: 5 },
];
// A stable function: the chart is laid out again only when its size or `draw` changes.
const draw = (env: Env) => barChart(PLANS, { measure: revenue }, env);

function MyBars({ fit }: TileRendererProps) {
	return <Chart draw={draw} fit={fit === true} />;
}
```

### When the dashboard cannot be loaded

The page says "This dashboard could not be loaded." and then what the person looking at it can
do about it:

- **The handler refused** (a 403, a 400): why, in the handler's own words and with its code,
  "Only admins can see this dashboard. (FORBIDDEN)". Those words are written for a viewer.
- **Something in front of the handler turned the viewer away** (a 401 or a 403 with no handler
  behind it, which is what a session that ended while the page was open looks like): "Your
  session may have ended. Sign in again, then reload." (`messages.dashboardSignedOut`). Most
  sign-in layers do not answer 401: they redirect to a sign-in page. The client asks without
  following redirects and follows one once to see whose answer is behind it, so a redirect to a
  sign-in page on the same origin or on another (Okta, Auth0, a cloud's access proxy) is read
  the same way, and says the same. So is the handler's own 401, which is its answer when your
  `viewer` finds no one signed in. The handler's own answer behind a redirect that keeps the
  method (a 307 or 308, or any redirect of a GET, as a trailing slash may be) is read as usual,
  and asked for where the redirect led from then on, so it costs one request a call. A 301, 302 or 303 in
  front of a POST turns it into a GET, which the handler refuses; the page says it is not set
  up, and the console names the redirect and how to fix it (`baseURL`, or a 307 or 308). A web
  page (HTML or XHTML) answered with an error status (a proxy's 503 page) keeps its status and
  its retry advice, also where a redirect led to it. A dashboard already on screen keeps what it last loaded and says
  "Your session may have ended. Showing what was last loaded; sign in again, then reload to
  update it." (`messages.dashboardSignedOutShown`), also when only its tiles were turned away
  (a pick after the session ended); it does not ask again on a timer.
- **Nothing is mounted where the page asks** (a 404, or any other refusal, with no handler
  behind it): "This page is not set up to load it. The browser's console says why."
  (`messages.dashboardSetup`), and no "Try again", which could never pass. A web page answered
  with success that no redirect led to reads this way too: most often it is the app's own
  page, which a single-page app sends for every path nothing is mounted at, and signing in
  again would only bring it back. So does a 413: something in front of the handler refused the
  body as too large, most often a body parser's limit, which the console says.
- **Anything that may pass on another try**: a "Try again" button, and whether waiting helps.
  A 408, 425, 429 or 503 says "The server is busy. Try again in a moment."
  (`messages.dashboardBusy`); any other failure of a server's own (a 500, a 502) says
  "Something went wrong on the server." (`messages.dashboardServerFailed`); the network, of
  which nothing is known, has the button alone.

When no handler answered, the client's own account of it (`NO_HANDLER`: where to mount the
handler, which header to expose, or that a sign-in layer answered in its place) is for whoever
set the page up, so it is written to the browser's console and never shown on the page. That
holds wherever a request can fail, not only while a dashboard loads: making a dashboard,
restoring a version, saving or reviewing a draft, previewing a tile, the tiles' own answers,
a drill. There the page says the same viewer's words: to sign in again, that the server is
busy or failed, or, where the request never arrived, "Can't reach the server. Try again."
(`messages.serverUnreachable`). A tile whose answer found the viewer signed out says "Your
session may have ended. Sign in again, then reload." with its "Try again"; one that still shows
its answer to the filters picked before has its number and chart dimmed and says "Showing the last result.
Sign in again to update it." (`messages.tileNotUpdated`), and no longer says
which filters did not reach it, until the viewer comes back to the page and it is asked for
again. A tile whose answer to a new pick did not arrive, or that the server failed, is marked
the same way and says "Showing the last result. Trying again."
(`messages.tileNotUpdatedYet`) until its own answer is in, and the dashboard says once how many
tiles are so (`messages.tilesNotUpdatedYet(tiles)`), with "Try again" beside it. Where no tile is
up to date, that one line is the only one seen, and each tile's note is for a screen reader. The
dates a dashboard says are only ever those of tiles that are up to date: after a new range that did
not arrive, each tile says the dates it does show. It never shows the answer to the
filters before as the answer to these.

A dashboard opened again under the same provider shows the answers it last drew at once, marked
busy, while its tiles ask again. The provider keeps them for one viewer and one client
(`viewerKey`, `client`), each under the whole question it answers, and never keeps a refusal. It
forgets them all when a request is turned away. Keep the provider above your pages for this to
reach from one page to the next. A filter's list of values that found the viewer signed out says "Sign in again to load
the values." with no Retry. To send a signed-out viewer to your sign-in page yourself, give
the client `onSignedOut`:

```ts
const client = createDashboardsClient({ onSignedOut: () => location.assign("/sign-in") });
```

It is called once when a request finds the viewer signed out (every case above that says "Your
session may have ended": the handler's own 401, or a sign-in layer turning the viewer away in
front of it), and not again until a request has been answered; never for the handler's own
403, a page that is not set up, a request that never arrived, or a stopped one. A `fetch` of
your own never sees a sign-in layer's redirect as a 401: the client asks with
`redirect: "manual"`.

### Where dashboards live in a host app

Give Analytics a route in the existing app. For example, `/analytics` can open your
built-in report, and `/analytics/:id` can open a customer's saved dashboard. Put
`DashboardList` behind a visible “Dashboards” switcher on that page. It lists the
dashboards the viewer can access and includes the create action when permitted.

Render both routes with the same `DashboardsProvider`, `Dashboard`, tile renderers and
stylesheets. Configure the MCP server's `linkFor` to return the same dashboard URL.
When a customer creates and publishes a dashboard through MCP, the link opens it inside
your app with the same card surfaces, typography, spacing and chart palette. Set those
defaults once in host CSS. A dashboard author can choose the measures, charts and layout
without having to make any styling decisions.

### With Tailwind (or shadcn/ui)

Tailwind 4 puts its reset in `@layer base`. Cascade layers rank in the order they are first
named, so if `theme.css` loads first its layer sits *below* the reset and tiles lose their
padding and colours. Name the order once, at the top of your own stylesheet:

```css
@layer theme, base, derive-dashboards, components, utilities;
```

Then point the `--dd-*` variables at your design tokens, so tiles follow your light and dark
themes (shadcn's names shown):

```css
:root {
	--dd-bg: var(--background);
	--dd-surface: var(--card);
	--dd-ink: var(--foreground);
	--dd-muted: var(--muted-foreground);
	--dd-line: var(--border);
	--dd-accent: var(--primary);
	--dd-accent-soft: var(--accent);
	--dd-danger: var(--destructive);
	--dd-radius: var(--radius);
	--dd-card-shadow: var(--shadow-sm, none);
	--dd-font: var(--font-sans, system-ui), sans-serif;
}
```

This mapping uses the built-in chart palette in both themes. To supply a brand palette, set `--dd-series-1` through `--dd-series-6` together and check their contrast on your card background in each theme. A heat grid, a treemap, a calendar and a table's heat cells shade from a faint tint of their colour to the colour itself, mixed evenly into `--dd-surface`, and write the words on each cell white or near-black, whichever reads better on the colour the cell has (white below an OKLCH lightness of 0.72). This needs no setting and follows any palette; it relies on CSS relative colours, and where a browser lacks them the words keep `--dd-ink`. Include `charts-react/chart.css` for the charts' words. Mid-tone cells read about equally well in either colour, so white is chosen on some that WCAG 2's ratio puts under 4.5:1 although white reads better there by APCA.
