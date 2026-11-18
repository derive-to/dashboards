import type { Env } from "../data/types";
import { wordsOf } from "../data/words";
import type { SceneNode } from "../scene/types";
import { fitText } from "../text/measure";
import { TEXT } from "../theme";

// When a chart has no room for everything it was given, it says so: one small grey line, "and 6
// more", where the next row, panel or legend entry would have gone. Every kind says it this way.

/** The line that says how many things there was no room for, its middle at `y`; nothing for none. */
export function moreLine(
	left: number,
	at: { x?: number; y: number; width: number; env: Env },
): SceneNode[] {
	if (left <= 0) return [];
	return [
		{
			kind: "text",
			part: "more",
			x: at.x ?? 0,
			y: at.y,
			text: fitText(wordsOf(at.env).more(left), at.width, TEXT.tick, at.env.measure),
			...TEXT.tick,
			baseline: "middle",
		},
	];
}
