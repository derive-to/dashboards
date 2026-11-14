# React

`derive-dashboards/react` draws dashboards and the editing around them. Everything it draws
sits on hooks you can use on their own, and every hook sits on the endpoints, so you can
replace any layer: keep `<Dashboard>`, draw your own edit bar, or skip React entirely.

## The whole thing

```tsx
import "derive-dashboards/react/theme.css";
import { createDashboardsClient, Dashboard, DashboardsProvider } from "derive-dashboards/react";

const client = createDashboardsClient<typeof dashboards>();

<DashboardsProvider client={client} viewerKey={user.id} authorName={(a) => names[a.id]}>
	<Dashboard id="default:overview" onPublish={(p) => log(p)} />
</DashboardsProvider>;
```

`<Dashboard>` gives editors Edit, the edit bar (change count, Undo and Redo, Discard, Review
and publish), the review panel, History with in-place preview and Restore, and Share. Its
props:

| Prop | What it does |
| --- | --- |
| `id` | The dashboard: `default:<key>` for one defined in code, else its own id. |
| `editable` | `false` shows it read-only, whatever the viewer may do. |
| `view`, `onViewChange` | The tab, filters and drill, when you keep them (in your URL, say). `onViewChange(view, { history })` says `push` for a step Back should undo. |
| `linkFor` | The link Share copies for a view; by default this page's address with the view. |
| `linkDropped` | What `decodeView` could not read from a link, so the page says it was left out. |
| `onPublish`, `onRemoved`, `onCopied` | A publish happened; an unpublished dashboard was discarded; a version was copied into a new dashboard (its id). |
| `drill`, `onDrill`, `itemLinks`, `itemHref`, `onItem`, `renderItem` | Drill-in, below. |

## Keep the view in your URL

A link carries the tab and the filters, never who is looking: the person who opens it sees
what their own access allows.

```tsx
import { encodeView, type ViewState } from "derive-dashboards/core";
import { decodeView } from "derive-dashboards/core/schema";

const read = decodeView(new URLSearchParams(location.search)); // { view, dropped }
const [view, setView] = useState<ViewState>(read.view);

<Dashboard
	id={id}
	view={view}
	linkDropped={read.dropped}
	onViewChange={(next) => {
		setView(next);
		history.replaceState(null, "", `?${new URLSearchParams([["d", id], ...encodeView(next)])}`);
	}}
/>;
```

Parameters go under `dd.` (`VIEW_PREFIX`) beside your own. `decodeView` checks each value's
shape; `<Dashboard>` then keeps only the tab and the filters the dashboard has and takes, and
names the rest.

## Drill-in

A click on a bar, a point, a table row or a number opens what is behind it: broken down by
another field, over time, or as the list of items, each item one click from its page in your
app. It works with no setup, and every part can be replaced. Each level is the one below it
plus defaults.

### 1. As is

Drill-in is off on the server in this release, while its last fixes land: pass `drill: true`
to `deriveDashboards` to turn it on. With it off, answers carry nothing to drill, the drill
endpoints refuse (`DRILL_DENIED`), and a tile shows no drill and no Rows.

```tsx
<Dashboard id="sales" />                                    // drill is on when the server has drill: true
<Dashboard
	id="sales"
	itemLinks={{ order: "/orders/{id}" }}                     // rows become links, by source
	itemHref={(item) => `/orders/${item.id}`}                 // or decide each link yourself
	onItem={(item, { event }) => openPreview(item)}           // plain left click; Cmd-click still opens the link
	onViewChange={(view, { history }) =>
		history === "push" ? router.push(urlOf(view)) : router.replace(urlOf(view))}
/>
<Dashboard id="sales" drill={false} />                       // off
```

The drill opens in the side panel review and history use, and is a full page with Back on a
phone. It is part of the view (`view.drill`), so Share copies it and Back walks up a step when
you push on `history: "push"`. The library never writes history itself. Rows on a tile opens its
drill on Items. `<DashboardsProvider link={Link}>` makes every link the library draws use your
router's link component.

The panel loads the first time a drill opens, so a dashboard no one drills never loads it. In
the panel, a Breakdown of a field with many values has a search box; a ratio's Items have an
"Only <numerator>" filter and a badge on each row in the numerator; a formula's Explanation opens
each measure it reads; and on a tile with a comparison, the Breakdown shows now, before and the
change. A number tile with a comparison shows the value before, and a click on it drills the
period before.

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

A drill's state (`DrillState`) is plain JSON with its own origin, so it opens anywhere: in your
drawer, on a page of your own, from a link. A renderer of your own gets `drill` in its props
when drilling is on; spread `drill.props(row, entry)` on a mark (it gives `onClick`,
`onKeyDown`, `role`, `tabIndex` and an `aria-label`, or undefined for a mark that does not
drill). `entry` names the line (`m1`) when the answer has more than one.

```tsx
function MyBars({ answer, drill }: TileRendererProps) {
	return answer.rows.map((row, i) => <rect key={i} {...drill?.props(row)} />);
}
```

`toSeries(answer).rowAt(point, seriesKey)` (from `derive-dashboards/recharts`) maps any chart
kit's point back to its row, and `drill.open(row, entry)` opens it from that kit's own event.

### 3. Headless

```tsx
const d = useDrill({ state, onStateChange: (next, history) => setDrill(next) });
// d.summary (value, clicked value, item count, share, what it can show), d.path (breadcrumbs),
// d.view, d.setView(view), d.open(selection), d.back(), d.goTo(step), d.close(),
// d.shown (the view's answer), d.items { items, more(), hasMore, loadingMore }, d.status, d.retry(),
// d.openEntry(entry) (a formula's measure, as its own drill)
```

No markup or styles of ours. Items are `{ source, id, key?, values }`: `id` is stable and opaque;
`key` is the source's key, for links, unless the model hides it (`records.key: "hide"`).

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

| `useReview(id, edit)` | |
| --- | --- |
| `open()`, `close()`, `preview` | What publishing would do now: `changes`, and over a newer version `since` (what others published), `refused` (what no longer applies), `overlaps` (the caller's changes to a part of a widget the newer version also changed) and `publishedBy`. |
| `drop(...commandIds)`, `putBack(widgetId)` | Drop changes that no longer apply or overlap, or put a removed widget back. |
| `publish()` | Publish exactly what the preview showed. If someone published in between, the preview refreshes in place and `moved` says so. |

The pieces `<Dashboard>` uses are exported too: `EditBar`, `ReviewPanel`, `HistoryPanel`,
`VersionBar`, `Panel`, `ChangeList`, `FilterBar`, `Tile`, `WidgetBuilder`, `DrillPanel`.

## Lists

A `list` widget draws each row of its answer as a line: an avatar, a title, a subtitle and one
number, each line a link into your app. It is for the short to-do lists on a dashboard ("not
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
value the number. `href` replaces each `{entry}` with that row's value; a row without one drills
like a table row. Links go through `<DashboardsProvider link>`. Any widget's `display.empty`
replaces "No data" when its answer has no rows, and a line or bar chart's `display.colors`
(`{ Failed: "var(--red)" }`) colors a series by its label. `DashboardList` lists `default:` dashboards (the
ones your server registers in code) under "Built in", above the ones made in the app.

## Your own view

`<Dashboard>` is made of hooks a view of your own can use as they are:

| Hook | Gives |
| --- | --- |
| `useDashboard(id, events, editable)` | The dashboard's current document and version, what the viewer may do, its draft editor, and `refresh`. |
| `useTiles({ dashboardId, doc, tab, picks, source, onStale })` | Each tile's answer as it streams in, and which are still on their way; a tile is asked for again only when what its answer depends on changes. |
| `useBoard(props)` | Everything `<Dashboard>` shows at once: the view in the URL, the draft, the review, the panels and the tiles. |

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
