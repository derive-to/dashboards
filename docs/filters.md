# Filters

Every dashboard gets a filter bar from its controls. For a Linear-style bar (one chip per
filter, F to add one, typed suggestions, date presets and ranges, number ranges, None, Undo),
run one command in your app:

```bash
npx derive-dashboards add filter-bar
```

Run it in your app's folder (where its `package.json` is, or pass `--cwd <folder>`). It checks
the app has React 19 and `derive-dashboards`, picks the right kind of bar, and prints what is
left: once your dashboard renders, that is one provider prop (and, for the prebuilt bar, one CSS
import).

| Your app | What `add` does | The line to add |
| --- | --- | --- |
| Has shadcn/ui (a `components.json`) | adds the shadcn item: `components/filter-bar.tsx`, your code, your tokens | `components={{ FilterBar: DashboardFilterBar }}` |
| Anything else: plain CSS, CSS modules, MUI, Chakra, styled-components, Tailwind without shadcn | installs the prebuilt bar's packages with your package manager | `components={{ FilterBar }}` plus one CSS import |

Both are the same bar. It is a client component (`"use client"`) and needs React 19; it has been
built and run in Next.js 15 (App Router, with shadcn), plain Vite with hostile global CSS, and
Vite with Material UI.

## The prebuilt bar (any React app)

```tsx
import "derive-dashboards/react/theme.css";
import "derive-dashboards/filter-bar/filter-bar.css";
import { FilterBar } from "derive-dashboards/filter-bar";
import { createDashboardsClient, Dashboard, DashboardsProvider } from "derive-dashboards/react";

const client = createDashboardsClient(); // talks to your handler at /api/dashboards

export function Dashboards() {
	return (
		<DashboardsProvider client={client} components={{ FilterBar }}>
			<Dashboard id="default:overview" />
		</DashboardsProvider>
	);
}
```

Its stylesheet is scoped: every rule applies only inside the bar and its popovers (the `dd-fb`
class), with no global resets and no cascade layers, so it does not restyle your app. Its rules
carry a class's weight, so your app's element rules (`button { ... }`, `input { ... }`,
`* { box-sizing: ... }`) and single-class rules do not reach into it either. Rules of yours with
more weight, an id, or `!important` still can. Colors come from the theme's `--dd-*` variables: set
`--dd-accent`, `--dd-ink`, `--dd-line`, `--dd-radius` and the rest to match your brand.

### Next.js App Router

The provider and the bar run in the browser, so render them from a client component and keep
the page itself a server component:

```tsx
// app/dashboards/dashboards.tsx
"use client";
import "derive-dashboards/react/theme.css";
import "derive-dashboards/filter-bar/filter-bar.css";
import { FilterBar } from "derive-dashboards/filter-bar";
import { createDashboardsClient, Dashboard, DashboardsProvider } from "derive-dashboards/react";

const client = createDashboardsClient();

export function Dashboards({ id }: { id: string }) {
	return (
		<DashboardsProvider client={client} components={{ FilterBar }}>
			<Dashboard id={id} />
		</DashboardsProvider>
	);
}
```

```tsx
// app/dashboards/page.tsx
import { Dashboards } from "./dashboards";

export default function Page() {
	return <Dashboards id="default:overview" />;
}
```

### Light, dark and your app's theme

Dashboards are light unless you say otherwise, so they read on any light page. Set
`data-theme` on `<html>`: `"dark"` forces dark, `"system"` follows the viewer's OS. To follow
your app's own theme (next-themes, MUI, a toggle), set it where that theme changes:

```tsx
useEffect(() => {
	document.documentElement.dataset.theme = mode; // "light" | "dark"
}, [mode]);
```

It is on `<html>` because the bar's popovers render at the end of `<body>`, outside your tree.
Brand colors are the theme's `--dd-*` variables (`--dd-accent`, `--dd-ink`, `--dd-line`,
`--dd-radius`, ...).

### If something is off

- **"This dashboard could not be loaded"** shows the handler's reason under it. "Requests from
  http://localhost:3000 are not trusted" means the page's origin differs from the handler's: add
  it to `trustedOrigins` in `deriveDashboards({ ... })`, or proxy `/api/dashboards` from the same
  origin.
- **The bar looks unstyled**: import `derive-dashboards/filter-bar/filter-bar.css` once, after
  `derive-dashboards/react/theme.css`.
- **Bundle size** (measured in a fresh Vite app, gzipped, React included): a dashboard with the
  built-in bar is about 121 kB of JavaScript and 6 kB of CSS; the prebuilt bar adds about 72 kB of
  JavaScript (mostly Radix, cmdk and the calendar) and 7 kB of CSS. The shadcn bar costs about the
  same, shared with any shadcn parts your app already has. Load your dashboards route lazily
  (`React.lazy`, `next/dynamic`) so other pages never pay for it.

### Upgrading

The prebuilt bar updates with the package. The shadcn bar is your code, so `add` never replaces
it on its own (it says so if one is there). To update it after upgrading `derive-dashboards`:

```bash
git commit -am "before filter bar update"
npx derive-dashboards add filter-bar --overwrite
git diff components/filter-bar.tsx   # put back your own changes
```

## The shadcn bar

In an app that already has shadcn/ui (Tailwind v4) and a dashboard running (see the
[quick start](quick-start.md)), `add` does step 1 for you; by hand it is two changes.

**1. Install the item.** It ships inside the package, so it needs no hosted URL and always
matches your installed version:

```bash
npx shadcn@latest add ./node_modules/derive-dashboards/dist/registry/filter-bar.json
```

That copies `components/filter-bar.tsx` into your app, with the shadcn parts it uses (Button,
Popover, Command, Calendar). It is your code now: change it as you like.

**2. Give it to the provider.**

```tsx
import "derive-dashboards/react/theme.css";
import { createDashboardsClient, Dashboard, DashboardsProvider } from "derive-dashboards/react";
import { DashboardFilterBar } from "@/components/filter-bar";

const client = createDashboardsClient(); // talks to your handler at /api/dashboards

export function Dashboards() {
	return (
		<DashboardsProvider client={client} components={{ FilterBar: DashboardFilterBar }}>
			<Dashboard id="default:overview" />
		</DashboardsProvider>
	);
}
```

**No shadcn?** Use the prebuilt bar above. Or, to own the bar's code, follow shadcn's
[Vite](https://ui.shadcn.com/docs/installation/vite) or
[Next.js](https://ui.shadcn.com/docs/installation/next) setup first, then run `add` again.

That is all. The bar reads what it needs from your model through `/meta`:

| The model says | The bar shows |
| --- | --- |
| a string field with `values: [...]` | those values, in that order |
| `tones: { done: "positive" }` | a coloured dot beside each value |
| a number field with `buckets: [2, 8]` | quick picks: under 2, 2 to 8, 8 or more |
| `format: { unit: "h" }` | the unit on the chip and in the picker |
| a `date_range` control's `presets` | the presets, plus a calendar for any range |

Calendar picks travel as plain days (`2026-10-01`) and the server reads them in the dashboard's
time zone, so a range never shifts by a day. Ranges from a link with times and offsets read as
instants.

## Options

Both bars take the same options. With the prebuilt one, import `DashboardFilterBar` from
`derive-dashboards/filter-bar` instead.

```tsx
import type { FilterBarProps } from "derive-dashboards/react";
import { Clock3, UserRound } from "lucide-react";
import { DashboardFilterBar } from "@/components/filter-bar";

export function MyFilterBar(props: FilterBarProps) {
	return (
		<DashboardFilterBar
			{...props}
			icons={{ assignee: UserRound, hours: Clock3 }}
			renderMark={(control, value) =>
				// Avatar is your own component; return undefined to keep the default tone dot.
				control.id === "assignee" && value !== null ? <Avatar name={String(value)} /> : undefined
			}
			formatValue={(control, value) =>
				control.id === "assignee" && value === null ? "Unassigned" : undefined
			}
		/>
	);
}
```

- `icons`: an icon per control id. By default one per field type.
- `renderMark`: what sits before a value. Return `undefined` to keep the tone dot.
- `formatValue`: a value as words; return `undefined` to keep the default (yes or no for
  booleans, "None" for empty, a capital first letter otherwise).

A control whose `ops` include `set` and `notSet` offers **None** ("Unassigned" above): it
filters rows where the field is empty, and "is not None" rows where it has a value. None stands
alone; picking a value replaces it. Calendar days are read in the dashboard's time zone (the
host's default when the dashboard sets none), and the picker names it: "Days in America/New York".

## Your own bar

`components.FilterBar` takes any component with `FilterBarProps` (`controls`, `picks`,
`onChange`). Two hooks give it what the shadcn bar uses:

- `useControlValues(control, { search, limit })`: a control's values, searched on the server.
- `useFilterFields(controls)`: each control's field from the model: type, tones, buckets, unit.

The server checks every pick against its control, so a bar can never widen what a viewer reads.

## In this repo

The bar's one source is `registry/filter-bar/filter-bar.tsx`. `pnpm build` writes it into the
package as the shadcn item (`dist/registry/filter-bar.json`) and compiles it, with its own copies
of the shadcn parts and a scoped stylesheet, as `derive-dashboards/filter-bar`
(`packages/filter-bar`; `node scripts/sync-filter-bar.mjs --check` fails if the copy drifts).
`pnpm registry:build` writes a hostable copy of the item to `registry/dist/`. The Acme sample installs it with the shadcn CLI
(`examples/acme/web/components/filter-bar.tsx`), and a test keeps the two the same.
