import type { HoverItem, Scene } from "@derive-to/dashboards-charts";
import {
	type Drawn,
	formatCell,
	type Series,
	type TileRendererProps,
} from "@derive-to/dashboards-react";

// A chart is laid out from numbers, but an answer's exact values are text: a decimal of twenty
// digits is not a float. What a reader is told of a value (the tooltip, the data table) is the
// answer's own cell, formatted in its column, wherever a row stands behind it.

/** The way back from a scene's hover stops to the answer: a stop's point, an item's series. */
export type Behind = {
	pointAt: (stop: number) => number | undefined;
	seriesOf: (itemKey: string) => Series | undefined;
};

/** The answer's own cell behind a point of a series, formatted; undefined when no row stands behind it. */
function cellText(
	props: TileRendererProps,
	drawn: Drawn,
	at: { point: number | undefined; series: Series | undefined },
): string | undefined {
	const { answer } = props;
	if (at.point === undefined || at.series === undefined) return undefined;
	const row = drawn.rowAt(at.point, at.series.key);
	const cell =
		row === undefined ? undefined : answer.rows[row]?.[answer.columns.indexOf(at.series.column)];
	return cell === undefined ? undefined : formatCell(cell, at.series.column, props);
}

/** Every hover item of a scene, changed by a function of the item and its stop's place. */
function eachItem(scene: Scene, change: (item: HoverItem, stop: number) => HoverItem): Scene {
	const { hover } = scene;
	if (hover === undefined) return scene;
	const stops = hover.stops.map((stop, i) => ({
		...stop,
		items: stop.items.map((item) => change(item, i)),
	}));
	return { ...scene, hover: { ...hover, stops } };
}

/** A scene whose hover values are the answer's own cells, so an exact value reads exactly. */
export function exactly(props: TileRendererProps, drawn: Drawn, behind: Behind) {
	return (scene: Scene): Scene =>
		eachItem(scene, (item, stop) => {
			const series = behind.seriesOf(item.key);
			const value = cellText(props, drawn, { point: behind.pointAt(stop), series });
			return value === undefined ? item : { ...item, value };
		});
}

/** A scene whose hover items are named alike: the one series drawn of several. */
export const named = (label: string) => (scene: Scene) =>
	eachItem(scene, (item) => ({ ...item, label }));
