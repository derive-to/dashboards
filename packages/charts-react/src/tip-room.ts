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
 * A tooltip as drawn: how tall it is with all it holds (a tooltip held to its box's height says
 * the rest by how far it scrolls), how many values it holds, how far one value's line is under
 * the one before, and whether it has a line counting the values left out.
 */
function drawn(tip: HTMLElement) {
	const labels = [...tip.querySelectorAll<HTMLElement>(".dd-c-tip-label")];
	const [first] = labels;
	const last = labels.at(-1);
	const apart = first === undefined || last === undefined ? 0 : last.offsetTop - first.offsetTop;
	return {
		height: Math.max(tip.offsetHeight, tip.scrollHeight + tip.offsetHeight - tip.clientHeight),
		values: labels.length,
		pitch: labels.length < 2 ? 0 : apart / (labels.length - 1),
		counting: tip.querySelector(".dd-c-tip-more") !== null,
	};
}

/**
 * How many values a tooltip drawn taller than its box has room for: fewer than it holds by the
 * lines it is over, and by one more for the line that counts the values left out, when it has
 * none yet. Never fewer than one. Undefined for a tooltip that fits, or one with no second
 * value to give up.
 */
export function roomFor(tip: HTMLElement, height: number): number | undefined {
	const { height: tall, values, pitch, counting } = drawn(tip);
	const over = tall - height;
	if (over <= 0 || values < 2 || pitch <= 0) return undefined;
	return Math.max(1, values - Math.ceil(over / pitch) - (counting ? 0 : 1));
}

/**
 * Whether a box is too short for a tooltip of even one value: what the tooltip would still be
 * over by with every value but one given up, and the line that counts them added. The small
 * chart beside a headline number is such a box. No giving up of values helps there, so the
 * tooltip stands outside the box (`tipOutside`) with all of them.
 */
export function tooShort(tip: HTMLElement, height: number): boolean {
	const { height: tall, values, pitch, counting } = drawn(tip);
	const given = Math.max(0, values - 1) * pitch;
	const count = values > 1 && !counting ? pitch : 0;
	return tall - given + count > height;
}
