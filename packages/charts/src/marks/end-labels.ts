import { dodge } from "../layout/dodge";
import type { Box, Paint, SceneNode } from "../scene/types";
import { fitText, type TextMeasurer } from "../text/measure";
import { INK, MUTED, TYPE } from "../theme";

// A series is named where its line ends, with its last value: the reader's eye is already
// there, and a legend would send it away and back. Labels that would overlap are moved apart
// as little as it takes, and a thin leader ties a moved label to its line.

export type EndLabel = {
	key: string;
	/** The series' name; left out when the chart has one series and its title names it. */
	name?: string;
	/** Its last value, as text. */
	value: string;
	color: Paint;
	/** Where its line ends. */
	y: number;
};

const NAME = { size: TYPE.label, weight: 500 };
const VALUE = { size: TYPE.label };
const LINE = 15;
/** From the plot's edge to the label, and between a name and its value. */
const LEAD = 10;
const BETWEEN = 5;
/** The least room a name is worth cutting to: two letters and an ellipsis. */
const LEAST_NAME = 22;

const widthOf = (label: EndLabel, measure: TextMeasurer) =>
	(label.name === undefined ? 0 : measure(label.name, NAME) + BETWEEN) +
	measure(label.value, VALUE);

/**
 * The right margin the labels need, never more than `most`: a longer name is cut to fit.
 * Nothing when there are no labels.
 */
export function endRoom(
	labels: readonly EndLabel[],
	at: { measure: TextMeasurer; most: number },
): number {
	if (labels.length === 0) return 0;
	const widest = Math.max(...labels.map((label) => widthOf(label, at.measure)));
	return Math.min(at.most, Math.ceil(LEAD + widest));
}

/** The labels beside the plot's right edge, spread so none overlap. */
export function endLabels(
	labels: readonly EndLabel[],
	at: { plot: Box; room: number; measure: TextMeasurer },
): SceneNode[] {
	const { plot, measure } = at;
	const edge = plot.x + plot.width;
	const centres = dodge(
		labels.map((label) => ({ at: label.y, size: LINE })),
		{ min: plot.y - LINE / 2, max: plot.y + plot.height + LINE / 2, gap: 1 },
	);
	return labels.flatMap((label, i): SceneNode[] => {
		const y = centres[i] ?? label.y;
		const x = edge + LEAD;
		const valueWidth = measure(label.value, VALUE);
		// A value is never cut: a label whose value has no room is left out. A name is cut to
		// the room left, and left out when that is too little to say anything.
		if (LEAD + valueWidth > at.room + 0.5) return [];
		const nameRoom = at.room - LEAD - BETWEEN - valueWidth;
		const name =
			label.name === undefined || nameRoom < LEAST_NAME
				? undefined
				: fitText(label.name, nameRoom, NAME, measure);
		const runs =
			name === undefined
				? [{ text: label.value, fill: MUTED }]
				: [
						{ text: name, fill: INK, weight: 500 },
						{ text: ` ${label.value}`, fill: MUTED },
					];
		return [
			...leader({ from: edge + 5, to: x - 3, y: label.y, moved: y, color: label.color }),
			{
				kind: "text",
				part: "end-label",
				key: label.key,
				x,
				y,
				text: runs.map((run) => run.text).join(""),
				runs,
				size: TYPE.label,
				fill: INK,
				baseline: "middle",
				halo: true,
			},
		];
	});
}

/** A thin line from where the series ends to its label, when the label was moved off it. */
function leader(at: {
	from: number;
	to: number;
	y: number;
	moved: number;
	color: Paint;
}): SceneNode[] {
	if (Math.abs(at.moved - at.y) < 3) return [];
	return [
		{
			kind: "path",
			part: "leader",
			d: `M${String(at.from)},${String(at.y)}L${String(at.to)},${String(at.moved)}`,
			stroke: at.color,
			strokeWidth: 1,
			opacity: 0.55,
		},
	];
}
