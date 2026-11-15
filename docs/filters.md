# Filters

Every dashboard gets a filter bar from its controls. The built-in bar needs nothing. For a
Linear-style bar (one chip per filter, F to add one, typed suggestions, date presets and ranges,
number ranges, Undo), install the shadcn one.

## Add the shadcn filter bar

In an app that already has shadcn/ui (Tailwind v4) and a dashboard running (see the
[quick start](quick-start.md)), it is two changes.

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

**No shadcn yet?** Follow shadcn's [Vite](https://ui.shadcn.com/docs/installation/vite) or
[Next.js](https://ui.shadcn.com/docs/installation/next) setup first: it installs Tailwind v4,
adds the `@/` alias to your bundler and `tsconfig`, and runs `npx shadcn@latest init`. Then do
the two changes above.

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

The item's source is `registry/filter-bar/filter-bar.tsx`. `pnpm build` writes it into the
package (`dist/registry/filter-bar.json`); `pnpm registry:build` writes a hostable copy to
`registry/dist/`. The Acme sample installs it with the shadcn CLI
(`examples/acme/web/components/filter-bar.tsx`), and a test keeps the two the same.
