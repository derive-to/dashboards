import { textAt } from "../data/format";
import { pairKey } from "../data/rows";
import type { Env, Series } from "../data/types";
import type { TextNode } from "../scene/types";
import { TEXT } from "../theme";
import type { ColumnOptions } from "./columns";
import type { ColumnAt } from "./columns-marks";

const GAP = 8;
const ROOM = TEXT.value.size + 9;
const annotated = (options: ColumnOptions) =>
	options.shade === true ||
	(options.references?.length ?? 0) > 0 ||
	(options.events?.length ?? 0) > 0;

// Keep a single row clear for short series. A key, annotation or second series
// already needs that attention. A combined column cannot state an individual value.
export function labelRoom(series: readonly Series[], options: ColumnOptions, env: Env): number {
	if (options.valueLabels !== "auto" || series.length !== 1 || env.height < 120) return 0;
	if (annotated(options)) return 0;
	const count = series[0]?.values.length ?? 0;
	// Reject only the impossible case up front. The final bands are measured below.
	return count * GAP < env.width ? ROOM : 0;
}

export function columnLabels(at: ColumnAt, room: number, env: Env): TextNode[] {
	const series = at.given[0];
	if (room === 0 || series === undefined || at.stands.length !== series.values.length) return [];
	const labels: TextNode[] = [];
	const { plot, place, time } = at.frame;
	for (const [i, stand] of at.stands.entries()) {
		const text = textAt(series, i);
		const value = series.values[i];
		if (typeof value !== "number" || text === undefined) continue;
		const width = env.measure(text, TEXT.value);
		// Every label must fit its own time band, even at the very edges.
		if (width + GAP > time.band) return [];
		// At the lower limit place the label just inside the negative bar with its halo.
		const end = place(value);
		const outside = value < 0 && end + room <= plot.y + plot.height;
		const y = end + (outside ? 1 : -1) * (room - 8);
		labels.push({
			kind: "text",
			part: "value",
			key: pairKey(series.key, stand.label),
			x: stand.center,
			y,
			text,
			anchor: "middle",
			baseline: "middle",
			halo: true,
			...TEXT.value,
		});
	}
	return labels;
}
