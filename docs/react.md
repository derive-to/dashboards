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
| `view`, `onViewChange` | The tab and filters, when you keep them (in your URL, say). |
| `linkFor` | The link Share copies for a view; by default this page's address with the view. |
| `linkDropped` | What `decodeView` could not read from a link, so the page says it was left out. |
| `onPublish`, `onRemoved`, `onCopied` | A publish happened; an unpublished dashboard was discarded; a version was copied into a new dashboard (its id). |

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
`VersionBar`, `Panel`, `ChangeList`, `FilterBar`, `Tile`, `WidgetBuilder`.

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
defaults). `theme.css` is optional: every class is `dd-*` and every value a `--dd-*` variable,
light and dark.
