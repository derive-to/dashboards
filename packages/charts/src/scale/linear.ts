import { tickIncrement, ticks } from "d3-array";

// The continuous scale the charts need, as numbers only: a linear span made nice and its ticks.
// D3's own `scaleLinear` interpolates any value (colours, strings, dates), and so brings
// d3-interpolate and d3-color into every chart with a value axis. This follows D3's steps
// exactly, on numbers, with D3's own `tickIncrement` and `ticks`; `laws/linear.laws.test.ts`
// checks it against `d3-scale` on generated spans. A dot's area is sized in `scale/sized.ts`.

/** How many times D3 rounds a span's ends before it settles. */
const ROUNDS = 10;

/**
 * A span's ends rounded out to the step its ticks would take, as D3's `scaleLinear().nice(count)`
 * rounds them: again until the step stops changing. A reversed span keeps its direction.
 */
export function niceSpan(low: number, high: number, count: number): [number, number] {
	const reversed = high < low;
	let start = reversed ? high : low;
	let stop = reversed ? low : high;
	let before: number | undefined;
	for (let round = 0; round < ROUNDS; round++) {
		const step = tickIncrement(start, stop, count);
		if (step === before) return reversed ? [stop, start] : [start, stop];
		if (step > 0) {
			start = Math.floor(start / step) * step;
			stop = Math.ceil(stop / step) * step;
		} else if (step < 0) {
			start = Math.ceil(start * step) / step;
			stop = Math.floor(stop * step) / step;
		} else break;
		before = step;
	}
	return [low, high];
}

/** The round numbers between a span's ends, as D3's `scaleLinear().ticks(count)` names them. */
export const spanTicks = (from: number, to: number, count: number) => ticks(from, to, count);
