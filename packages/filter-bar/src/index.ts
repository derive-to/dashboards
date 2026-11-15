/**
 * The Linear-style filter bar, prebuilt for any React app: no Tailwind, no shadcn. Import its
 * stylesheet once, next to the theme, and give it to the provider:
 *
 *   import "derive-dashboards/react/theme.css";
 *   import "derive-dashboards/filter-bar/filter-bar.css";
 *   import { FilterBar } from "derive-dashboards/filter-bar";
 *   <DashboardsProvider client={client} components={{ FilterBar }}>
 *
 * It is the shadcn registry item compiled with its own copies of the shadcn parts. Its styles
 * apply only inside the bar and its popovers, and it reads the theme's `--dd-*` variables.
 */
export {
	DashboardFilterBar,
	DashboardFilterBar as FilterBar,
	type DashboardFilterBarOptions,
} from "./filter-bar";
