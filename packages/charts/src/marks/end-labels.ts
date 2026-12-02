import { dodge, roomFor } from "../layout/dodge";
import { pathRound } from "../scene/markup";
import type { Box, Paint, SceneNode } from "../scene/types";
import { fitOrNone, type TextMeasurer, wholeOf } from "../text/measure";
import { LINE, MARK, TEXT } from "../theme";
import { END_REACH } from "./series-line";

// A series is named where its line ends, with its last value: the reader's eye is already
// there, and a legend would send it away and back. Labels that would overlap are moved apart
// as little as it takes, and a thin leader ties a moved label to its line.

export type EndLabel = {
	key: string;
	/** The series' name; left out when the chart has one series, which its header names. */
	name?: string;
	/** Its last value, as text. */
	value: string;
	color: Paint;
	/** The height its line ends at. */
	y: number;
	/**
	 * How far across its line ends, when that is short of the plot's right edge: a line of one
	 * point, or one whose last value is before the last period. A leader then ties the label to
	 * where the line stops, so its value is not read as the value at the edge.
	 */
	x?: number;
};

/** The height of one label of the two stacked at a line's end. */
const LABEL_LINE = LINE.pair;
/** Room kept between two labels moved apart: a pixel, since each label's line already has air around its text. */
const APART = 1;

/** How many labels fit beside a plot this tall, one to a line. */
export const endLines = (height: number) =>
	roomFor(LABEL_LINE, { min: -LABEL_LINE / 2, max: height + LABEL_LINE / 2, gap: APART });
/** How a label's value is set: a run of the label's own text, at its size, in the value's weight. */
const VALUE_RUN = { size: TEXT.name.size, weight: TEXT.value.weight };
/** The air between the edge of the dot at a line's end and the label beside it. */
const AIR = 5.5;
/** From the plot's edge to the label: the reach of the dot at a line's end, and the air after it. */
const LEAD = END_REACH + AIR;
/** The space between a name and its value: about a word space. */
const BETWEEN = 5;
/** A leader starts just clear of the dot at the line's end and stops clear of the label's text. */
const CLEAR = { dot: END_REACH + 0.5, text: 3 };
/** A label moved less than this still reads as beside its line, and needs no leader. */
const MOVED = 3;
/** The least room a name is worth cutting to: two letters and an ellipsis. */
const LEAST_NAME = 22;

const widthOf = (label: EndLabel, measure: TextMeasurer) =>
	(label.name === undefined ? 0 : measure(label.name, TEXT.name) + BETWEEN) +
	measure(label.value, VALUE_RUN);

/**
 * The right margin the labels need, never more than `most`: a longer name is cut to fit.
 * Nothing when there are no labels.
 */
export function endRoom(
	labels: readonly EndLabel[],
	at: { measure: TextMeasurer; most: number },
): number {
	if (labels.length === 0) return 0;
	const widest = labels.reduce((most, label) => Math.max(most, widthOf(label, at.measure)), 0);
	return Math.min(at.most, Math.ceil(LEAD + widest));
}

/** A label's runs: the name plain and its value carrying the weight, as beside every other mark. */
function runsOf(name: string | undefined, value: string) {
	const strong = { fill: TEXT.value.fill, weight: TEXT.value.weight };
	return name === undefined
		? [{ text: value, ...strong }]
		: [
				{ text: name, fill: TEXT.name.fill },
				{ text: ` ${value}`, ...strong },
			];
}

/**
 * The labels beside the plot's right edge, spread so none overlap. A label whose line ends
 * short of the edge (its `x`) is tied to where the line stops by a leader.
 */
export function endLabels(
	labels: readonly EndLabel[],
	at: { plot: Box; room: number; measure: TextMeasurer },
): SceneNode[] {
	const { plot, measure } = at;
	const edge = plot.x + plot.width;
	const centres = dodge(
		labels.map((label) => ({ at: label.y, size: LABEL_LINE })),
		{ min: plot.y - LABEL_LINE / 2, max: plot.y + plot.height + LABEL_LINE / 2, gap: APART },
	);
	return labels.flatMap((label, i): SceneNode[] => {
		const y = centres[i] ?? label.y;
		const x = edge + LEAD;
		const valueWidth = measure(label.value, VALUE_RUN);
		// A value is never cut: a label whose value has no room is left out. A name is cut to
		// the room left, and left out when that is too little to say anything.
		if (LEAD + valueWidth > at.room + 0.5) return [];
		const { runs, shown, whole } = wordsIn(label, at.room - LEAD - BETWEEN - valueWidth, measure);
		const ends = Math.min(edge, label.x ?? edge);
		return [
			...leader({
				from: ends + CLEAR.dot,
				to: x - CLEAR.text,
				y: label.y,
				moved: y,
				apart: edge - ends,
				color: label.color,
			}),
			{
				kind: "text",
				part: "end-label",
				key: label.key,
				x,
				y,
				text: shown,
				...wholeOf(shown, whole),
				runs,
				...TEXT.name,
				baseline: "middle",
				halo: true,
			},
		];
	});
}

/**
 * A label's words for the room its name has: its runs, the text they make, and the whole text,
 * the name uncut. The name is cut to the room, and left out when that is too little to say anything.
 */
function wordsIn(
	label: { name?: string | undefined; value: string },
	room: number,
	measure: TextMeasurer,
) {
	const name =
		label.name === undefined
			? undefined
			: fitOrNone(label.name, { width: room, least: LEAST_NAME, font: TEXT.name, measure });
	const runs = runsOf(name, label.value);
	const text = (of: readonly { text: string }[]) => of.map((run) => run.text).join("");
	return { runs, shown: text(runs), whole: text(runsOf(label.name, label.value)) };
}

/**
 * A thin dotted line from where the series ends to its label, when the label is off it: moved up
 * or down to clear another, or `apart` from marks that end short of the plot's edge. Dotted and
 * faint, so a series that ends early never reads as running flat to the edge.
 */
function leader(at: {
	from: number;
	to: number;
	y: number;
	moved: number;
	apart: number;
	color: Paint;
}): SceneNode[] {
	if (Math.abs(at.moved - at.y) < MOVED && at.apart < MOVED) return [];
	return [
		{
			kind: "path",
			part: "leader",
			d: `M${pathRound(at.from)},${pathRound(at.y)}L${pathRound(at.to)},${pathRound(at.moved)}`,
			stroke: at.color,
			strokeWidth: 1,
			dash: "1 3",
			opacity: MARK.faint,
		},
	];
}
