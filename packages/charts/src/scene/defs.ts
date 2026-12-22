import { attrs } from "./markup";
import { SURFACE } from "./paint";
import type { Blend, Box, Fade, Paint, Stripe } from "./types";

// What a picture's marks refer to by id: the fades some fills run down, and the boxes some
// groups are cut to. Each distinct one is written once and named, however many marks use it.

/** The distinct values some nodes hold, each with an id. */
export function ids(values: readonly unknown[], prefix: string): Map<string, string> {
	const keys = [...new Set(values.map((value) => JSON.stringify(value)))];
	return new Map(keys.map((key, i) => [key, `${prefix}${String(i)}`]));
}

const stop = (color: string, at: number, opacity: number) =>
	`<stop${attrs({ offset: at, "stop-color": color, "stop-opacity": opacity })}/>`;

/** A blend as a gradient along its own line, in the picture's coordinates (not the mark's box). */
function blendDef(fill: Blend, id: string, paint: (p: Paint) => string): string {
	const [[x1, y1], [x2, y2]] = [fill.from, fill.to];
	const line = attrs({ id, gradientUnits: "userSpaceOnUse", x1, y1, x2, y2 });
	return `<linearGradient${line}>${stop(paint(fill.blend[0]), 0, 1)}${stop(paint(fill.blend[1]), 1, 1)}</linearGradient>`;
}

/** One tile in user space keeps the pitch constant for both short and tall columns. */
function stripeDef(fill: Stripe, id: string, paint: (p: Paint) => string): string {
	const tile = attrs({
		id,
		patternUnits: "userSpaceOnUse",
		width: 6,
		height: 6,
		patternTransform: "rotate(45)",
	});
	const base = attrs({ width: 6, height: 6, fill: paint(SURFACE) });
	const ink = attrs({ width: 6, height: 6, fill: paint(fill.stripe) });
	return `<pattern${tile}><rect${base}/><rect${ink} opacity="0.5"/><rect${attrs({ width: 3, height: 6, fill: paint(fill.stripe) })}/></pattern>`;
}

/** The fades, blends and clip boxes the picture refers to. */
export function defs(
	fades: ReadonlyMap<string, string>,
	clips: ReadonlyMap<string, string>,
	paint: (p: Paint) => string,
): string {
	const gradients = [...fades].map(([key, id]) => {
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the key is the fill's own JSON
		const fill = JSON.parse(key) as Fade | Blend | Stripe;
		if ("stripe" in fill) return stripeDef(fill, id, paint);
		if ("blend" in fill) return blendDef(fill, id, paint);
		const color = paint(fill.fade);
		return `<linearGradient${attrs({ id, x1: 0, y1: 0, x2: 0, y2: 1 })}>${stop(color, 0, fill.from)}${stop(color, 1, fill.to)}</linearGradient>`;
	});
	const boxes = [...clips].map(([key, id]) => {
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the key is a Box's own JSON
		const box = JSON.parse(key) as Box;
		return `<clipPath${attrs({ id })}><rect${attrs({ ...box })}/></clipPath>`;
	});
	const all = [...gradients, ...boxes];
	return all.length === 0 ? "" : `<defs>${all.join("")}</defs>`;
}
