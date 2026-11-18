import { attrs } from "./markup";
import type { Box, Fade, Paint } from "./types";

// What a picture's marks refer to by id: the fades some fills run down, and the boxes some
// groups are cut to. Each distinct one is written once and named, however many marks use it.

/** The distinct values some nodes hold, each with an id. */
export function ids(values: readonly unknown[], prefix: string): Map<string, string> {
	const keys = [...new Set(values.map((value) => JSON.stringify(value)))];
	return new Map(keys.map((key, i) => [key, `${prefix}${String(i)}`]));
}

/** The fades and clip boxes the picture refers to. */
export function defs(
	fades: ReadonlyMap<string, string>,
	clips: ReadonlyMap<string, string>,
	paint: (p: Paint) => string,
): string {
	const stop = (color: string, at: number, opacity: number) =>
		`<stop${attrs({ offset: at, "stop-color": color, "stop-opacity": opacity })}/>`;
	const gradients = [...fades].map(([key, id]) => {
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the key is a Fade's own JSON
		const fade = JSON.parse(key) as Fade;
		const color = paint(fade.fade);
		return `<linearGradient${attrs({ id, x1: 0, y1: 0, x2: 0, y2: 1 })}>${stop(color, 0, fade.from)}${stop(color, 1, fade.to)}</linearGradient>`;
	});
	const boxes = [...clips].map(([key, id]) => {
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the key is a Box's own JSON
		const box = JSON.parse(key) as Box;
		return `<clipPath${attrs({ id })}><rect${attrs({ ...box })}/></clipPath>`;
	});
	const all = [...gradients, ...boxes];
	return all.length === 0 ? "" : `<defs>${all.join("")}</defs>`;
}
