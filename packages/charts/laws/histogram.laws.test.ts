import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
	type Env,
	measure,
	renderSvg,
	type Scene,
	type TextNode,
	tableMeasure,
} from "../src/index";
import { histogramChart } from "../src/kinds/histogram";
import { binsOf } from "../src/kinds/histogram-bins";
import { allBounds, numbersIn, sizes } from "./scene";

/**
 * A histogram, whatever the values and the room: every mark is inside the picture, every number
 * is a number, the same values draw the same picture, every finite value is counted in exactly
 * one bin, no two references' names overlap, a bar is coloured exactly when its bin overlaps the
 * highlighted range and the summary gives the share in those bins, and no two bins read alike.
 */
const values = fc.array(
	fc.oneof(
		{ weight: 6, arbitrary: fc.double({ min: -1e6, max: 1e6, noNaN: true }) },
		{ weight: 3, arbitrary: fc.integer({ min: 0, max: 2000 }) },
		{ weight: 1, arbitrary: fc.double({ min: -1e12, max: 1e12, noNaN: true }) },
		{
			weight: 1,
			arbitrary: fc
				.tuple(fc.boolean(), fc.double({ min: 1e-6, max: 1e-3, noNaN: true }))
				.map(([below, size]) => (below ? -size : size)),
		},
		{
			weight: 1,
			arbitrary: fc.constantFrom(Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 7),
		},
	),
	{ maxLength: 400 },
);

/** Any size, from a thumbnail to a wall. */
const envs: fc.Arbitrary<Env> = fc
	.record({
		width: fc.integer({ min: 120, max: 1600 }),
		height: fc.integer({ min: 80, max: 900 }),
	})
	.map((size) => ({ ...size, measure: tableMeasure, locale: "en-US" }));

const references = fc.array(
	fc.record({ value: fc.integer({ min: -1000, max: 3000 }), label: fc.string({ maxLength: 20 }) }),
	{ maxLength: 4 },
);

const looks = fc.record({
	references,
	bins: fc.option(fc.integer({ min: 1, max: 200 }), { nil: undefined }),
	highlight: fc.option(
		fc.tuple(fc.integer({ min: -100, max: 2000 }), fc.integer({ min: -100, max: 2000 })),
		{
			nil: undefined,
		},
	),
});

type Look = {
	references: { value: number; label: string }[];
	bins: number | undefined;
	highlight: [number, number] | undefined;
};

const HEADER = {
	title: "A title long enough that a narrow chart must cut it short",
	subtitle: "And what it shows",
};
const ms = measure("Response time");

const draw = (given: readonly number[], env: Env, look: Look) =>
	histogramChart(
		given,
		{
			...HEADER,
			measure: ms,
			references: look.references,
			...(look.bins === undefined ? {} : { bins: look.bins }),
			...(look.highlight === undefined ? {} : { highlight: look.highlight }),
		},
		env,
	);

const finite = (given: readonly number[]) => given.filter((v) => Number.isFinite(v));

/** The references' names, as texts. */
const names = (scene: Scene) =>
	scene.nodes.filter((n): n is TextNode => n.kind === "text" && n.part === "reference");

/** Whether no two of the names' boxes overlap. */
function namesApart(scene: Scene): boolean {
	const boxes = allBounds({ ...scene, nodes: names(scene) }, tableMeasure);
	return boxes.every((a, i) =>
		boxes
			.slice(i + 1)
			.every(
				(b) => a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top,
			),
	);
}

/** A measure that writes numbers as they are, so a bin's title reads back as its two edges. */
const raw = { label: "Value", tick: String, text: String };

/** Each bin's edges and count, read back from the stops' titles and items. */
const binsIn = (scene: Scene) =>
	(scene.hover?.stops ?? []).map((stop) => {
		const [from = "", to = ""] = stop.title.split("–");
		const count = Number((stop.items[0]?.value ?? "0").replaceAll(",", ""));
		return { from: Number(from), to: Number(to), count };
	});

/**
 * Whether a bin overlaps a range, stated here apart from the chart: they share more than an edge,
 * or the range is a single value inside the bin (the last bin holds its upper edge).
 */
function overlapsRange(
	bin: { from: number; to: number },
	range: readonly [number, number],
	last: boolean,
) {
	const low = range[0] <= range[1] ? range[0] : range[1];
	const high = range[0] <= range[1] ? range[1] : range[0];
	if (low === high) return bin.from <= low && (low < bin.to || (last && low === bin.to));
	return bin.from < high && bin.to > low;
}

/** The bars drawn in colour, by their bins' places, and the bins that should be. */
function colouring(scene: Scene, range: readonly [number, number]) {
	const bins = binsIn(scene);
	const bars = scene.nodes.flatMap((n) => (n.kind === "rect" && n.part === "bar" ? [n] : []));
	const got = bars.filter((b) => b.fill === "--dd-series-1").map((b) => b.key);
	const want = bins.flatMap((b, i) =>
		b.count > 0 && overlapsRange(b, range, i === bins.length - 1) ? [`bin-${String(i)}`] : [],
	);
	return { got, want };
}

/** What the summary should say of a range: the share in the bins it overlaps, and their edges. */
function rangeWords(scene: Scene, range: readonly [number, number]): string {
	const bins = binsIn(scene);
	const taken = bins.filter((b, i) => overlapsRange(b, range, i === bins.length - 1));
	const total = bins.reduce((sum, b) => sum + b.count, 0);
	const first = taken[0];
	const last = taken.at(-1);
	if (first === undefined || last === undefined) return "No values fall between";
	const share = taken.reduce((sum, b) => sum + b.count, 0) / total;
	const percent = new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 1 });
	return `${percent.format(share)} of values fall between ${String(first.from)} and ${String(last.to)}.`;
}

/** Texts of a part that read the same as another of the part. */
const repeats = (texts: readonly string[]) => texts.filter((t, i) => texts.indexOf(t) !== i);

describe("a histogram", () => {
	it("draws every mark inside the picture", () => {
		fc.assert(
			fc.property(values, envs, looks, (given, env, look) => {
				const scene = draw(given, env, look);
				for (const box of allBounds(scene, env.measure)) {
					expect(box.left).toBeGreaterThanOrEqual(-0.5);
					expect(box.top).toBeGreaterThanOrEqual(-0.5);
					expect(box.right).toBeLessThanOrEqual(env.width + 0.5);
					expect(box.bottom).toBeLessThanOrEqual(env.height + 0.5);
				}
				expect(sizes(scene).filter((n) => n < 0)).toEqual([]);
			}),
		);
	});

	it("holds no number that is not a number, in the scene or in its SVG", () => {
		fc.assert(
			fc.property(values, envs, looks, (given, env, look) => {
				const scene = draw(given, env, look);
				expect(numbersIn(scene).every((n) => Number.isFinite(n))).toBe(true);
				expect(renderSvg(scene)).not.toMatch(/NaN|undefined|Infinity/u);
			}),
		);
	});

	it("draws the same picture from the same values, and says what it shows", () => {
		fc.assert(
			fc.property(values, envs, looks, (given, env, look) => {
				const scene = draw(given, env, look);
				expect(JSON.stringify(draw(given, env, look))).toBe(JSON.stringify(scene));
				expect(scene.summary.length).toBeGreaterThan(0);
			}),
		);
	});

	it("counts every finite value in exactly one bin", () => {
		fc.assert(
			fc.property(values, fc.integer({ min: 6, max: 1000 }), (given, width) => {
				const bins = binsOf(finite(given), { width });
				expect(bins.reduce((sum, b) => sum + b.count, 0)).toBe(finite(given).length);
				expect(bins.length).toBeLessThanOrEqual(Math.max(1, Math.floor(width / 6)));
			}),
		);
	});

	it("never lets two references' names overlap", () => {
		fc.assert(
			fc.property(values, envs, looks, (given, env, look) => {
				expect(namesApart(draw(given, env, look))).toBe(true);
			}),
		);
	});

	it("colours exactly the bars whose bins overlap the range, and says their share", () => {
		fc.assert(
			fc.property(
				fc.array(fc.integer({ min: 0, max: 2000 }), { minLength: 1, maxLength: 300 }),
				fc.tuple(fc.integer({ min: -100, max: 2100 }), fc.integer({ min: -100, max: 2100 })),
				envs,
				(given, highlight, env) => {
					const scene = histogramChart(given, { measure: raw, highlight }, env);
					const { got, want } = colouring(scene, highlight);
					expect(got).toEqual(want);
					expect(scene.summary).toContain(rangeWords(scene, highlight));
				},
			),
		);
	});

	it("names no two bins alike, under the bars or in a pointer's title", () => {
		fc.assert(
			fc.property(
				fc.array(fc.integer({ min: 0, max: 1000 }), { minLength: 1, maxLength: 300 }),
				fc.integer({ min: 0, max: 1_000_000 }),
				envs,
				(tenths, base, env) => {
					const given = tenths.map((t) => base + t / 10);
					const scene = histogramChart(given, { measure: measure("Value") }, env);
					const ticks = scene.nodes.flatMap((n) =>
						n.kind === "text" && n.part === "tick" && n.baseline === "hanging" ? [n.text] : [],
					);
					expect(repeats(ticks)).toEqual([]);
					expect(repeats((scene.hover?.stops ?? []).map((s) => s.title))).toEqual([]);
				},
			),
		);
	});
});
