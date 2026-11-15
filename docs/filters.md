# Filters

Every dashboard gets a filter bar from its controls. The built-in bar needs nothing. For a
Linear-style bar (one chip per filter, F to add one, typed suggestions, date presets and ranges,
number ranges, Undo), install the shadcn one.

## Add the shadcn filter bar (three steps)

Your app needs shadcn/ui with Tailwind v4. If it has none yet, run `npx shadcn@latest init` first.

```bash
npx shadcn@latest add ./node_modules/derive-dashboards/dist/registry/filter-bar.json
```

The item ships inside the package, so this works offline and always matches your installed
version. That copies `components/filter-bar.tsx` into your app, with the shadcn parts it uses (Button,
Popover, Command, Calendar). It is your code now: change it as you like.

```tsx
import { DashboardFilterBar } from "@/components/filter-bar";

<DashboardsProvider client={client} components={{ FilterBar: DashboardFilterBar }}>
	<Dashboard id="default:overview" />
</DashboardsProvider>;
```

That is all. The bar reads what it needs from your model through `/meta`:

| The model says | The bar shows |
| --- | --- |
| a string field with `values: [...]` | those values, in that order |
| `tones: { done: "positive" }` | a coloured dot beside each value |
| a number field with `buckets: [2, 8]` | quick picks: under 2, 2 to 8, 8 or more |
| `format: { unit: "h" }` | the unit on the chip and in the picker |
| a `date_range` control's `presets` | the presets, plus a calendar for any range |

Calendar picks travel as plain days (`2026-10-01`) and the server reads them in the dashboard's
time zone, so a range never shifts by a day.

## Options

```tsx
function MyFilterBar(props: FilterBarProps) {
	return (
		<DashboardFilterBar
			{...props}
			icons={{ assignee: UserRound, hours: Clock3 }}
			renderMark={(control, value) =>
				control.id === "assignee" ? <Avatar name={String(value)} /> : undefined
			}
			formatValue={(control, value) => labels[String(value)] ?? String(value)}
		/>
	);
}
```

- `icons`: an icon per control id. By default one per field type.
- `renderMark`: what sits before a value. Return `undefined` to keep the tone dot.
- `formatValue`: a value as words. By default yes or no for booleans, and a capital first letter.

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
