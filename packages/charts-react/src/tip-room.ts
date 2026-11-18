// How many of a stop's values a tooltip holds. A tooltip stays inside the chart's box, and a
// stop of many series in a short tile has more values than the box has lines. Such a tooltip
// holds the values it has room for, the chosen one among them, and says how many it leaves
// out; as the pointer or the keyboard chooses another value, the run it holds moves with it,
// so every value can still be read. Plain functions over the tooltip as drawn, used only by
// the overlay that draws it.

/**
 * The run of a stop's `count` values a tooltip with room for `rows` of them holds: the chosen
 * one in its middle, as far as the ends allow.
 */
export function heldOf(count: number, rows: number, chosen = 0): { from: number; to: number } {
	const size = Math.min(count, rows);
	const from = Math.max(0, Math.min(chosen - Math.floor(size / 2), count - size));
	return { from, to: from + size };
}

/**
 * How many values a tooltip drawn taller than its box has room for: fewer than it holds by the
 * lines it is over, and by one more for the line that counts the values left out, when it has
 * none yet. Never fewer than one. Undefined for a tooltip that fits, or one with no second
 * value to give up.
 */
export function roomFor(tip: HTMLElement, height: number): number | undefined {
	const labels = [...tip.querySelectorAll<HTMLElement>(".dd-c-tip-label")];
	const [first] = labels;
	const last = labels.at(-1);
	const over =
		Math.max(tip.offsetHeight, tip.scrollHeight + tip.offsetHeight - tip.clientHeight) - height;
	if (over <= 0 || first === undefined || last === undefined || labels.length < 2) return undefined;
	// How far one value's line is under the one before, as drawn.
	const pitch = (last.offsetTop - first.offsetTop) / (labels.length - 1);
	if (pitch <= 0) return undefined;
	const counting = tip.querySelector(".dd-c-tip-more") === null ? 1 : 0;
	return Math.max(1, labels.length - Math.ceil(over / pitch) - counting);
}
