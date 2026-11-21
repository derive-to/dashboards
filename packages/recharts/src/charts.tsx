import type { LibraryWidgetKind } from "@derive-to/dashboards-core";
import type { TileRenderer } from "@derive-to/dashboards-react";
import { BarTile } from "./bar";
import { LineTile } from "./line";

export { BarTile, LineTile };

/** Register with `<DashboardsProvider renderers={RECHARTS_RENDERERS}>`. */
export const RECHARTS_RENDERERS = { line: LineTile, bar: BarTile } satisfies Partial<
	Record<LibraryWidgetKind, TileRenderer>
>;
