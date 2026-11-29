import type { LibraryWidgetKind } from "@derive-to/dashboards-core";
import type { TileRenderer } from "@derive-to/dashboards-react";
import { AreaTile } from "./kinds/area";
import { BarTile } from "./kinds/bar";
import { FunnelTile } from "./kinds/funnel";
import { HeatmapTile } from "./kinds/heatmap";
import { LineTile } from "./kinds/line";
import { MultiplesTile } from "./kinds/multiples";
import { NumberTile } from "./kinds/number";
import { PartsTile } from "./kinds/parts";

/**
 * The tiles drawn by the charts package: `<DashboardsProvider renderers={CHARTS_RENDERERS}>`.
 * A host that draws only some kinds imports those tiles by name instead, and bundles only them.
 */
export const CHARTS_RENDERERS = {
	line: LineTile,
	bar: BarTile,
	area: AreaTile,
	multiples: MultiplesTile,
	heatmap: HeatmapTile,
	funnel: FunnelTile,
	number: NumberTile,
	parts: PartsTile,
} satisfies Partial<Record<LibraryWidgetKind, TileRenderer>>;
