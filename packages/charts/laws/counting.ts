import { type Measure, measure, type Scene } from "../src/index";

// How many values a chart writes, for the laws that a chart writes for what it draws, not for
// all it was given: a measure that counts every value it writes, and what a chart writes to draw
// and then to read every stop.

/** A measure that counts how many values it has written. */
export function counting(own: Measure = measure("Visits")): {
	measure: Measure;
	written: () => number;
} {
	let written = 0;
	const text = (value: number) => {
		written += 1;
		return own.text(value);
	};
	return { measure: { ...own, text }, written: () => written };
}

/**
 * The values a chart writes, drawn in a measure that counts them: to draw it (`built`), then to
 * read every item of every stop (`read`), and how many items there are.
 */
export function writesOf(draw: (measure: Measure) => Scene, own?: Measure) {
	const { measure: of, written } = counting(own);
	const scene = draw(of);
	const built = written();
	const items = (scene.hover?.stops ?? []).reduce((n, stop) => n + stop.items.length, 0);
	return { built, read: written() - built, items };
}
