# Filters

Every dashboard gets a filter bar from its controls, with nothing to install or wire. Declare
controls on the dashboard; the bar reads the rest from your model.

```ts
controls: [
	{ id: "range", label: "Created", kind: "date_range", presets: [{ last: 30, unit: "day", includeCurrent: true }] },
	{ id: "status", label: "Status", kind: "filter", member: "task.status", ops: ["equals", "in", "notEquals", "notIn"], values: "lookup", multi: true },
	{ id: "assignee", label: "Assignee", kind: "filter", member: "task.assignee.name", ops: ["equals", "in", "notEquals", "notIn", "set", "notSet"], values: "lookup", multi: true },
	{ id: "hours", label: "Hours", kind: "filter", member: "task.hoursLogged", ops: ["between", "gte", "lt"] },
],
```

```tsx
import "derive-dashboards/react/theme.css";
import { createDashboardsClient, Dashboard, DashboardsProvider } from "derive-dashboards/react";

const client = createDashboardsClient();

export function Dashboards() {
	return (
		<DashboardsProvider client={client}>
			<Dashboard id="default:overview" />
		</DashboardsProvider>
	);
}
```

That dashboard has the full bar, in its header. With no filter on it but the dates and Filter,
it ends the title's row, a rule between it and Share and Edit. Once it shows a filter of its
own (one the dashboard pins, or one a viewer adds) it has a row to itself under the title, from
the left, and the buttons stay beside the title: setting a filter or clearing it then moves
nothing on the page. Whatever has no room beside the title starts the next line from the left. It needs React 18.2 or later (18 or 19) and React DOM, and no UI kit; it is a client
component (render it from a `"use client"` file in Next.js).

## How it behaves

**One chip per filter.** A set filter reads as a sentence, `Status · is any of · Review +1 · ×`:
the field opens its picker, the operator flips between "is" and "is not", the values open the
picker, × removes it. An unset filter is a quiet dashed chip, "Status"; click it to pick. The bar
only offers what the control's `ops` allow: no "is not" without `notEquals`/`notIn`, one value at
a time without `in`, no "is not None" without `set`.

**One filter, several sources.** A filter narrows the tiles whose source has its field
(`member`), and each other tile says "Not filtered by Plan" under its title. Where several
sources each carry the same field (a plan on sessions, on invoices and on saves), name them all
on the one control, and it reaches the tiles of each:

```ts
{ id: "plan", label: "Plan", kind: "filter", member: "session.plan", also: ["invoice.plan", "save.plan"],
	ops: ["equals", "in"], values: "lookup", multi: true },
```

A tile is narrowed through the first of `member` and `also` that its source can read, so their
order is the precedence; a tile whose source reads none of them reports the pick dropped. The
control's label, type and listed values are `member`'s, so put first the source that has every
value. Each name must be a field of the model, on a source no other name of the control is on,
and hold the same type of value as `member` (a text field read through a join, a bucket's labels
and a text expression all hold text, so they mix with a text field). With `defineDashboard`, an
`also` field of another type does not compile. A dashboard in code that gets one wrong stops the
server (`DOCUMENT_INVALID`), and an edit that adds one is refused (`EDIT_REFUSED`), each naming
the field with the issue `CONTROL_FIELD` and, for a typo, the field it most likely meant.

**Lots of filters.** The first four filters the dashboard declares stay on the bar (`pinned`); the
rest wait in the **Filter** menu, which shows how many it holds (`+3`). A filter set from the menu
joins the bar and stays for the visit, even after it is cleared, so chips never jump while someone
works. When the bar is full it wraps, and the last chip and Filter stay together.

A filter with nothing set is its name and a small arrow, in ink: it opens. Every control in the
header is one height (32 pixels): the dates, a filter, Filter, Reset, Share and Edit.

**The Filter menu.** Press **F** anywhere (or click Filter). Type to find a field, or a field and
a value at once: `stat rev` suggests Status is Review, `assignee not ada` suggests Assignee is
not Ada, `last 90` suggests the date preset. Before anything is typed the menu lists the
filters and not the dates, which have their own control beside it. Enter picks; **Shift+F** removes the last filter.

**Values.** A searchable list with checkboxes for a multi-value filter; a one-value list closes
once you pick. A control's own `values` are searched by what they show (`formatValue` included);
`"lookup"` values are searched on the server, which matches stored values. A field the model
shows by a name (below) is searched by that name. If they cannot be read,
the list says so with Retry. A control whose `ops` include `notSet` offers **None**: rows where the
field is empty ("is not None", with `set`: rows where it has a value). None stands alone; picking a
value replaces it.

**Ids, shown by name.** Filter and group by an id, never a name, so two rows that share a name
never merge. Give the id's dimension `shownAs`: another string dimension of the same source.

```ts
dimensions: {
	project: { kind: "string", column: "project_name", collation: "ci" },
	projectId: { kind: "string", column: "project_id", collation: "binary", shownAs: "project" },
}
```

Rows group and filter by `projectId`; an answer's column carries `labels` (each id's name, read
under the viewer's own access) and is headed by `project`'s label, the built-in renderers show
the names, and a filter on `projectId` lists them in name order, searches and shows them while
its picks stay ids. A query that reads `projectId` reads `project` too, so a viewer who may not
read the names (or for whom they are sensitive) is refused it. Records pages (`/query/records`,
`/dashboards/records`) carry the raw ids without labels: ask for the name field as a column.
`shownAs` takes no `values` list of its own (`SHOWN_AS_VALUES`): its values come from the data.

Names kept in a table of their own (plans, segments, projects) are named one join away:
`shownAs: "plan.name"` names `name` on the source the `plan` join reaches, which must reach one
row (`many_to_one` or `one_to_one`). Answers, value lists and a drill's path read the names
through the join, under the viewer's tenant on both sides of it; a tile that does not show the
names never reads the other table, so a name costs nothing on a count. Only a source's own
dimension can be named this way: a dimension reached through a join is one join away already.

```ts
sources: {
	session: {
		// ...
		joins: { plan: { to: "plan", on: [["org_id", "org_id"], ["plan_id", "price_id"]], relationship: "many_to_one" } },
		dimensions: {
			planId: { kind: "string", column: "plan_id", collation: "binary", shownAs: "plan.name" },
		},
	},
	plan: {
		sql: "SELECT org_id, price_id, MIN(nickname) AS name FROM prices GROUP BY org_id, price_id",
		key: ["org_id", "price_id"],
		// ...tenant, policy
		dimensions: { name: { kind: "string", column: "name", collation: "binary" } },
	},
},
```

**Dates.** Presets beside a two-month calendar. "Dashboard default" leaves every widget its own
range. The control says the dates the dashboard is showing: with nothing picked, the dates most
of its tiles cover ("Aug 23 to Nov 20") in place of "Dashboard default", which it says only when
the tiles share none (quieter than a pick to the eye, and "showing Aug 23 to Nov 20" to a screen
reader, `messages.filterBar.datesShowing`, so they are not taken for one); beside a preset, the dates it came to ("Last 30 days", then "Oct 22 to Nov
20" in quieter type). Those are the dates of the answers the tiles have now: after a pick of
other dates the control says it is waiting where the dates will be ("…" to the eye, "loading
dates" to a screen reader, `messages.filterBar.datesLoading`) until most of the tiles have
answered alike, never the dates of the pick before and never the first tile's alone; a
filter's pick, which changes no dates, leaves them as they are. Dates counted back from now
are named before the dates, in ink, as a pick of the same kind reads ("Previous 13 weeks", then
"Aug 17 to Nov 15"): the words are what the widget the dates are read from asks for, or the
dashboard's own range where it has one, so a reader knows the dates move with today. Dates say
what they are, so the control's own name ("Period") is not written before them, only said to a
screen reader, and a small arrow after them says they open. On a phone the
control is the first pill of the filter row, set or not, and says the same there and in the
sheet of every filter. "Most" is more than half of the tiles that read their data, the tiles
that read every date among them: a dashboard of one tile says that tile's dates, and one where
most tiles read every date (lifetime figures) says "All time", once, in the same place. A tile
that covers other dates says its own under its title, and wherever the dashboard says a range
of dates, or dates are picked, a tile that reads every date whatever is picked says "All time"
(`messages.tileAllTime`). Calendar picks travel as plain days (`2026-10-01`) and the server reads them in the
dashboard's time zone, which the picker names ("Days in America/New York"); "today" is today
there too, so a range never shifts by a day. A day after today cannot be picked, unless the bar
is given `futureDays` for a dashboard of scheduled work (see the options below).

**Numbers.** Quick picks from the field's `buckets` and a min and max, checked before they apply:
finite numbers only, and only the boxes the control's `ops` give (a minimum for `gte`/`gt`, a
maximum for `lt`/`lte`, both for `between`, one value for `equals` alone, and for a pick that is
already "= 4"). An edited bound keeps the comparison it had where the control allows it ("> 2"
changed to 3 stays strict, "= 4" stays exact); a pick applied unchanged comes back as itself.

**Undo.** Removing a filter, or clearing all, shows "Status filter removed · Undo" for a few
seconds. **Reset** appears once anything differs from how the dashboard opened. Its title says
whose the picks are ("Only you see these filters", `messages.filterBar.yourView`), and while they
are still a link's it is written beside it ("From a link · Reset").

**The Filter button** says Filter and no more. How many filters wait in its menu, and the key
that opens it, are in its name for a screen reader and its title for a pointer ("Filter, 5 more
filters (F)").

**On a phone** (640px wide or less) the bar is one row: the filters in use, and **Filters · 3**,
which opens a sheet of every filter. A filter's picker opens inside the sheet, never on top of it.

**Keyboard and screen readers.** Every part is a real button or a labelled field. Lists follow
ARIA's combobox pattern (arrows move and keep the row in view, Enter picks, Backspace on an empty
search goes back; typing with an IME is left alone). The operator is an ARIA menu (arrows, Home,
End). Escape closes a panel and focus returns to the chip. The phone sheet is modal: the page
behind is inert and Tab stays inside. With several dashboards on a page, F belongs to the first.

## What it reads from the model

| The model says | The bar shows |
| --- | --- |
| a string field with `values: [...]` | those values, in that order |
| `tones: { done: "positive" }` | a coloured dot beside each value |
| a number field with `buckets: [2, 8]` | quick picks: under 2, 2 to 8, 8 or more |
| `format: { unit: "h" }` | the unit on the chip and in the picker |
| a `date_range` control's `presets` | the presets, plus a calendar for any range |

The server checks every pick against its control and the viewer's policy, so the bar can never
widen what a viewer reads.

## Make it look like your app

The bar is plain HTML with `dd-fb-*` classes. Every rule of `theme.css` sits in one cascade
layer, `derive-dashboards`, so **any CSS of yours that is not in a layer wins** over the theme's,
whatever its weight. There is no `!important` and no global reset. (Panels place themselves with
inline `top` and `left`; those are the only styles you do not set.)

Panels, the phone sheet and the Undo line render at the end of `<body>`, outside your tree, so
set variables on `:root` or `.dd-fb` (as below), not on a wrapper of your own; a value set on
one dashboard's container does not reach its panels. The built-in filter bar also carries the
two [motion scale variables](react.md#set-drill-motion) from the toolbar or opener into its portals.

Change the variables to match your brand:

```css
:root {
	--dd-accent: #7c3aed; /* focus rings, today, links */
	--dd-ink: #0f172a; /* text, the chosen day, the primary button */
	--dd-muted: #64748b;
	--dd-line: #e2e8f0;
	--dd-surface: #ffffff; /* chips and panels */
	--dd-radius: 12px;
	--dd-font: "Inter", system-ui, sans-serif;
}
.dd-fb {
	--dd-fb-height: 32px; /* chip height */
	--dd-fb-radius: 999px; /* pill chips */
	--dd-fb-font: 14px;
	--dd-fb-gap: 8px;
	--dd-fb-pop-width: 320px;
	--dd-fb-hover: #f1f5f9;
	--dd-fb-shadow: 0 12px 32px -12px rgb(15 23 42 / 0.25);
}
```

Or restyle any part with a class:

| Class | Part |
| --- | --- |
| `.dd-fb-bar` | the row of chips |
| `.dd-fb-chip`, `.dd-fb-seg` | a set filter, and each of its segments (`.dd-fb-field`, `.dd-fb-op`, `.dd-fb-value`, `.dd-fb-remove`) |
| `.dd-fb-unset` | an unset filter |
| `.dd-fb-add` | the Filter button |
| `.dd-fb-pop` | every panel (`[data-side="top"]` when it opened upward) |
| `.dd-fb-option` | a row in a list (`[data-active]` while the keyboard is on it) |
| `.dd-fb-dot` | a value's tone dot (`[data-tone="positive" \| "warning" \| "negative"]`) |
| `.dd-fb-preset`, `.dd-fb-day`, `.dd-fb-primary` | presets, calendar days, Apply |
| `.dd-fb-pill`, `.dd-fb-sheet` | the phone row's pills and the sheet |
| `.dd-fb-toast` | the Undo line |

**Light and dark.** Dashboards are light unless you say otherwise. An app whose dark mode is
`class="dark"` on `<html>` (next-themes, shadcn, Tailwind's class strategy) gets dark dashboards
with it, nothing to add. Otherwise set `data-theme` on `<html>`: `"dark"` forces dark,
`"system"` follows the viewer's OS, and `"light"` keeps them light even under `class="dark"`. To follow your app's own theme, set it
where that theme changes (it is on `<html>` because panels render at the end of `<body>`):

```tsx
useEffect(() => {
	document.documentElement.dataset.theme = mode; // "light" | "dark"
}, [mode]);
```

**CSS that is itself in layers** (Tailwind v4, some resets) loses to a layer declared after it.
Name the order once, at the top of your own stylesheet, so the theme sits above Tailwind's reset
and below your utilities: `@layer theme, base, derive-dashboards, components, utilities;`
(`derive-dashboards add filter-bar` and `doctor` say so when it is missing).

**A reset outside any layer** (Tailwind 3's preflight, a bare `button { ... }` or `* { ... }`
rule) beats every layer, so it strips the theme's padding and borders: the filter bar's chips run
together and cards lose their edges. Import the same theme without its layer instead,
`import "derive-dashboards/react/theme-unlayered.css"`; its `dd-*` class rules then outrank the
reset's element rules, and your own rules on `dd-*` classes win when they come later.

## Options

`FilterBar` takes options beside its props. Pass them on the dashboard, with nothing to wrap:

```tsx
<Dashboard id="default:acme" filterBar={{ shortcuts: false, pinned: 6 }} />
```

`filterBar={false}` is for a page with filters and dates of its own: no bar, and no "Filters and
dates" in the edit bar's menu.

Or, for every dashboard at once and for options that are components, wrap the bar and give it
to the provider:

```tsx
import { FilterBar, type FilterBarProps } from "derive-dashboards/react";
import { Clock3, UserRound } from "lucide-react";

function MyFilterBar(props: FilterBarProps) {
	return (
		<FilterBar
			{...props}
			pinned={3}
			icons={{ assignee: UserRound, hours: Clock3 }}
			renderMark={(control, value) =>
				control.id === "assignee" && value !== null ? <Avatar name={String(value)} /> : undefined
			}
			formatValue={(control, value) =>
				control.id === "assignee" && value === null ? "Unassigned" : undefined
			}
		/>
	);
}

<DashboardsProvider client={client} components={{ FilterBar: MyFilterBar }}>
```

- `pinned`: how many filters, in the dashboard's order, show as chips before the rest wait in the
  menu. Default 4. `0` keeps every unset filter in the menu; `Infinity` shows them all.
- `shortcuts`: whether the bar takes its two keys, F to open the Filter menu and Shift+F to
  remove the last filter. On by default; pass `false` on a page with keys of its own, and the
  Filter button shows no key.
- `futureDays`: whether a day after today can be picked in the date control's calendar. Off by
  default: days to come are dimmed, the arrow keys stop at today, and there is no month to turn
  to past this one. Today is the dashboard's, in the zone its days are read in. Pass `true` for a
  dashboard of what is planned (renewals, bookings).
- `icons`: an icon per control id: any component taking `className`, such as one from
  lucide-react. None by default.
- `renderMark`: what sits before a value, such as an avatar. Return `undefined` to keep the
  tone dot.
- `formatValue`: a value as words. Return `undefined` to keep the default ("None" for null, "Empty text" for an empty string,
  Yes or No for booleans, otherwise the value as stored, its case unchanged).

## Words

Every word the bar shows is in `messages`. Date presets use `messages.range`, Reset uses
`messages.reset`, and the bar's own words are `messages.filterBar` (any of `ENGLISH_FILTERS`):
operators, None, Yes and No, number quick picks, Undo lines, errors, the count on the Filter
button (`moreFilters`), what a list of values says when it could not be read (`valuesFailed`,
and `valuesSignedOut` where the viewer is signed out, with no Retry) or has none (`noValues`),
and the menu's `grammar` (the typed words for "not" and for dates). Dates and calendar names follow the provider's `locale`.

```tsx
<DashboardsProvider
	client={client}
	messages={{
		reset: "Zurücksetzen",
		range: (r) => (r.last === 1 ? `Dieser ${r.unit}` : `Letzte ${r.last} Tage`),
		filterBar: {
			filter: "Filter",
			filters: (n) => (n === 0 ? "Filter" : `Filter · ${n}`),
			widgetDates: "Zeitraum des Widgets",
			isWord: "ist",
			isNotWord: "ist nicht",
			none: "Keine",
			grammar: { not: ["nicht"], skip: ["ist"], dates: ["datum", "wann"] },
		},
	}}
>
```

The menu's typed suggestions match the words you give, so `letzte 7` finds "Letzte 7 Tage" and
`status nicht offen` finds Status ist nicht Offen.

## Own the code (shadcn/ui)

To change the bar's markup, not only its look, copy a version built from shadcn's parts
(Button, Popover, Command, Calendar) into your app:

```bash
npx derive-dashboards add filter-bar
```

It needs a shadcn/ui app (a `components.json`) on Base UI or Radix; it reads which from
`components.json` and says so, refuses a React Aria app with the alternatives, and elsewhere says the
built-in bar is already there. It writes `components/filter-bar.tsx`, which is your code from then on, and prints the
one line to add: `components={{ FilterBar: DashboardFilterBar }}`. It takes options of its own
(`icons`, `renderMark`, `formatValue`) and `futureDays`, which `<Dashboard filterBar>` reaches it
with as it does the built-in bar; its calendar reads today in the dashboard's zone. It
makes picks through the same `filterRules`, so the operators, None, numbers and suggestions behave
alike. Its look is shadcn's (Button, Popover, Command, Calendar), its words are English in the
file (edit them there; `messages.filterBar` is for the built-in bar), and its overlays are
Radix's.
After upgrading `derive-dashboards`, `add filter-bar --overwrite` replaces it (commit first, then
put your changes back from the diff).

## A filter of your own UI, for each source

An app whose own UI builds a filter (a query builder, a saved view, a search) sends it as the
pick of a `filters` control. The built-in bar draws no chip for it, and Reset, Undo and "From a
link" leave it as the app set it: they act on the bar's own controls only.

```ts
// The document's controls
controls: [{ id: "where", label: "Filters", kind: "filters" }],

// The pick: a filter for each source, ANDed into each tile of that source
picks: { where: { bySource: { orders: { member: "orders.status", op: "in", values: ["paid"] } } } },
```

It holds values only, at most 20 sources, 200 conditions and 12 levels deep; each field it reads
is asked of the host's `can` as a free question is. A widget with `display.keepFilters` ("Lock
filters" in the builder) takes no filter pick, from the bar or from this.

## Your own bar

`components.FilterBar` takes any component with `FilterBarProps` (`controls`, `picks`,
`onChange`, `timezone`, and `span`: the dates most tiles cover, as text, for your date control
to say (a range, or "All time", `messages.tileAllTime`, when most tiles read every date: words
to show, never dates to parse); undefined when the tiles share none, and null while their answers to another tab or to
other dates are still on their way, when it should say neither), and `period`: those dates in
words when they are counted back from now ("Previous 13 weeks"), to say before them while
nothing is picked. A bar that says `span` tells
the dashboard so with `useSaysDates()`, and the dashboard then leaves the dates out under its
tabs; a bar that does not keeps that line, so the dates are always said somewhere, and once:

```tsx
import { type FilterBarProps, useSaysDates } from "derive-dashboards/react";

function MyBar({ controls, picks, onChange, span }: FilterBarProps) {
	useSaysDates();
	/* a date control that reads `span` */
}
```

The built-in bar calls it, so a bar that only wraps the built-in one to pass options need not;
the shadcn copy calls it too. It is mounted where the built-in bar is: in the header, in
`.dd-header-controls`, at the end of the title's row beside Share and Edit, as wide as its
content. A bar of yours that wants a line of its own takes one with a rule of yours:

```css
.dd-header-controls {
	flex: 1 1 100%;
	justify-content: space-between;
}
```
 What the built-in bar uses is exported:

- `useControlValues(control, { search, limit })`: a control's values, searched on the server,
  with `failed` and `retry`, and `signedOut` where the read found the viewer signed out, when
  asking again cannot pass. A successful lookup is reused for three minutes for the same dashboard, field, draft mode, search and limit. Pass the signed-in user's ID as `<DashboardsProvider viewerKey={user.id}>` when a provider can switch viewers. The list covers all dates, and typing starts a separate, narrower search.
- `useFilterFields(controls)`: each control's field from the model: type, tones, buckets, unit.
- `filterRules`: the bar's rules apart from its look, all aware of each control's `ops`:
  `toggled`, `flipped`, `canFlip`, `nonePick`, `numberDraft`, `numberSides`, `daysPick`,
  `todayIn`, `suggest`, `matchingFields`, `removedOf` and the rest. Every pick they make uses
  an operator the control lists (a test enumerates every set of operators). Build your own look
  on them and its picks follow the same rules, as the shadcn copy's do.
- `Popover`: the bar's panel (portal, flips up, closes on Escape and outside presses, returns
  focus).

## If something is off

- **"This dashboard could not be loaded"** shows the handler's reason under it. "Requests from
  http://localhost:3000 are not trusted" means the page's origin differs from the handler's: add
  it to `trustedOrigins` in `deriveDashboards({ ... })`, or proxy `/api/dashboards` from the same
  origin.
- **The bar looks unstyled**: import `derive-dashboards/react/theme.css` once.
- **Your global CSS changes the bar** (`button { ... }`): that is the layer working as meant.
  Scope the rule (`.my-app button`), or put it in a layer of its own.
- **Next.js App Router**: render the provider from a client component (`"use client"`) and keep
  the page a server component.
