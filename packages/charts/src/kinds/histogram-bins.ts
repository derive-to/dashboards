import { bin, extent, thresholdFreedmanDiaconis, thresholdSturges } from "d3-array";
import { scaleLinear } from "d3-scale";
import type { SceneNode } from "../scene/types";
import type { TextMeasurer } from "../text/measure";
import { MUTED, TYPE } from "../theme";

// How a histogram cuts its values into bins, and which bin edges its axis names. The edges are
// round numbers, so a bin reads as "400 to 450", never "397.2 to 448.9". How many bins comes from
// the data's own spread, held to what the width has room for: a bar is never a sliver.

export type Bin = { from: number; to: number; count: number };

/** A bar is at least this wide; labels are this far apart at least. */
const THINNEST = 6;
const LABEL_GAP = 10;
const TICK = { size: TYPE.tick };

/** About how many bins the data asks for: Freedman–Diaconis, or Sturges when the middle half is flat. */
function wanted(values: readonly number[], low: number, high: number): number {
	const spread = thresholdFreedmanDiaconis(values, low, high);
	return Number.isFinite(spread) && spread > 1 ? spread : thresholdSturges(values);
}

/** The values' ends, opened around a single value (or values all but equal) so it has a bin of its own. */
function endsOf(values: readonly number[]): [number, number] {
	// Not `Math.min(...values)`: a long list would not fit on the stack.
	const [low = 0, high = 0] = extent(values);
	// A spread too fine for a scale to divide (a few units in the last place) reads as one value.
	const finest = Math.max(1e-300, Number.EPSILON * 1e3 * Math.max(Math.abs(low), Math.abs(high)));
	if (high - low > finest) return [low, high];
	const half = Math.max(0.5, Math.abs(low) * 0.05);
	return [low - half, high + half];
}

/**
 * The values in bins on round edges: as many as asked for (or the data asks for), and no more
 * than the width has room for. A round step can give nearly twice the bins asked for, so fewer
 * are asked for until what comes back fits.
 */
export function binsOf(values: readonly number[], at: { bins?: number; width: number }): Bin[] {
	if (values.length === 0) return [];
	const [low, high] = endsOf(values);
	const most = Math.max(1, Math.floor(at.width / THINNEST));
	const asked =
		at.bins !== undefined && Number.isFinite(at.bins) ? at.bins : wanted(values, low, high);
	for (let ask = Math.max(1, Math.min(most, Math.round(asked))); ask >= 1; ask--) {
		const scale = scaleLinear().domain([low, high]).nice(ask);
		const [from = low, to = high] = scale.domain();
		const thresholds = scale.ticks(ask).filter((t) => t > from && t < to);
		const bins = bin()
			.domain([Math.min(from, low), Math.max(to, high)])
			.thresholds(thresholds)([...values])
			.map((b) => ({ from: b.x0 ?? from, to: b.x1 ?? to, count: b.length }));
		if (bins.length <= most) return bins;
	}
	// No round step is coarse enough: one bin holds every value.
	return [{ from: low, to: high, count: values.length }];
}

/** The bins' edges, each once, in order. */
export const edgesOf = (bins: readonly Bin[]): number[] =>
	bins.length === 0 ? [] : [bins[0]?.from ?? 0, ...bins.map((b) => b.to)];

type EdgeRoom = {
	x: (value: number) => number;
	text: (value: number) => string;
	/** The pixels labels may use, and the line they sit on. */
	min: number;
	max: number;
	y: number;
	measure: TextMeasurer;
};

/** A label's middle, moved so the whole label stays inside the room. */
function held(center: number, width: number, room: EdgeRoom): number {
	return Math.min(Math.max(center, room.min + width / 2), room.max - width / 2);
}

/** Every `step`th edge's label, with its place and width. */
function labelled(edges: readonly number[], step: number, room: EdgeRoom) {
	return edges
		.filter((_e, i) => i % step === 0)
		.map((edge) => {
			const text = room.text(edge);
			const width = room.measure(text, TICK);
			return { text, width, x: held(room.x(edge), width, room) };
		});
}

/** The edges' labels under the bars: every one, else every 2nd, 5th, 10th..., the first set that does not touch. */
export function edgeLabels(edges: readonly number[], room: EdgeRoom): SceneNode[] {
	const steps = [1, 2, 5, 10, 20, 50, 100, 200, 500].filter((s) => s < Math.max(2, edges.length));
	const apart = (list: ReturnType<typeof labelled>) =>
		list.every((l, i) => {
			const before = list[i - 1];
			return before === undefined || l.x - before.x >= (l.width + before.width) / 2 + LABEL_GAP;
		});
	const chosen =
		steps.map((s) => labelled(edges, s, room)).find((list) => apart(list)) ??
		labelled(edges, edges.length, room);
	return chosen
		.filter((l) => l.width <= room.max - room.min)
		.map((l) => ({
			kind: "text",
			part: "tick",
			x: l.x,
			y: room.y,
			text: l.text,
			size: TYPE.tick,
			fill: MUTED,
			anchor: "middle",
			baseline: "hanging",
		}));
}
