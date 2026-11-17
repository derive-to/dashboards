import type { Paint, SceneNode } from "../scene/types";
import { fitText, type TextMeasurer } from "../text/measure";
import { INK, TYPE } from "../theme";

// A legend is the fallback, for when a series cannot be named on its own marks: stacked
// segments, or lines in a chart too narrow for labels at their ends. It sits above the plot,
// left-aligned, and wraps.

export type LegendItem = { key: string; label: string; color: Paint };

const FONT = { size: TYPE.label };
const SWATCH = 8;
const LINE = 18;
const BETWEEN = 16;
/** Room under the legend before the plot. */
const UNDER = 8;

export type Legend = { nodes: SceneNode[]; height: number };

/** The legend's items in rows from `x`, `y`, wrapped to `width`. */
export function legend(
	items: readonly LegendItem[],
	at: { x: number; y: number; width: number; measure: TextMeasurer },
): Legend {
	let left = 0;
	let row = 0;
	const nodes = items.flatMap((item): SceneNode[] => {
		// A name wider than the whole legend is cut, so it never runs off the picture.
		const label = fitText(item.label, at.width - SWATCH - 6, FONT, at.measure);
		const width = SWATCH + 6 + at.measure(label, FONT);
		if (left > 0 && left + width > at.width) {
			left = 0;
			row += 1;
		}
		const x = at.x + left;
		const y = at.y + row * LINE;
		left += width + BETWEEN;
		return [
			{
				kind: "rect",
				part: "legend",
				key: item.key,
				x,
				y: y + (LINE - SWATCH) / 2,
				width: SWATCH,
				height: SWATCH,
				radius: 2,
				fill: item.color,
			},
			{
				kind: "text",
				part: "legend",
				x: x + SWATCH + 6,
				y: y + LINE / 2,
				text: label,
				size: TYPE.label,
				fill: INK,
				baseline: "middle",
			},
		];
	});
	return { nodes, height: items.length === 0 ? 0 : (row + 1) * LINE + UNDER };
}
