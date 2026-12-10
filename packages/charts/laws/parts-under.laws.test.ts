import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
	ChartInputError,
	keyOf,
	MUTED,
	measure as measureOf,
	type PartRow,
	type PartsOptions,
	partsChart,
	type Scene,
	type TextMeasurer,
	tableMeasure,
} from "../src/index";
import { contentBox } from "../src/layout/frame";
import { MARK } from "../src/theme";

import {
	colors,
	envs,
	headers,
	keyedApart,
	measures,
	names,
	placeSlots,
	rowsOf,
	settled,
	sometimes,
	twinless,
	values,
} from "./arbitraries";
import { leadersCrossing, leadersThroughText } from "./parts-leaders";
import { namedOf, paintedOf, segmentsOf } from "./parts-reads";
import { type Bounds, of, stopsOf, textBounds } from "./scene";
import { type Drawn, sceneLaws } from "./scene-laws";
import { owedPaints } from "./scene-paints";
import { paintsOff, unnamedColours } from "./scene-reads";

/**
 * A parts chart with its names under its bar keeps every law of a chart, for any parts, and the
 * laws of a parts chart that hang on where its names are: every segment is named, each part is
 * written with the share it is written with over the bar (which a parts chart's own law holds to
 * the data), a pointer finds each segment where the bar now stands, and every leader runs from
 * its own segment's lower edge to just over its own label's name, crossing no other leader and
 * no text. Two laws of its own:
 *
 * - in either arrangement, a leader that turns across (its label had to move away from its
 *   segment) wears its own part's colour at the context weight, and one that runs straight is
 *   the grey hairline; the colour owed is worked out from the parts given, by the laws' own
 *   palette rule;
 * - under and over name the same parts for the same data and width: given the height each asks
 *   for there, each writes the name of every part given that is not folded into Other, beside
 *   the bar or in a row, and the two write the same names.
 */

/** Where a parts chart's names are. */
type Names = NonNullable<PartsOptions["names"]>;

const part = fc
	.record({
		label: names,
		value: values,
		other: sometimes(fc.constant(true), 8),
		slot: fc.option(placeSlots, { nil: undefined, freq: 3 }),
		color: colors,
	})
	.map(
		({ label, value, other, slot, color }): PartRow<number | null> => ({
			label,
			value,
			...(other === undefined ? {} : { other }),
			...(slot === undefined ? {} : { slot }),
			...(color === undefined ? {} : { color }),
		}),
	);

/** A few parts named apart, each with a value above zero: what a whole most often is. */
const plain = fc
	.array(fc.integer({ min: 1, max: 90_000 }), { minLength: 2, maxLength: 8 })
	.map((counts) => counts.map((value, i) => ({ label: `Part ${String(i)}`, value })));

/** Parts as a host might send them, or a few plain ones. */
const partLists: fc.Arbitrary<PartRow<number | null>[]> = fc.oneof(
	{ weight: 3, arbitrary: twinless(rowsOf(part)) },
	{ weight: 2, arbitrary: plain },
);

/** Fewer parts, each its own key or none: a failing case of labels and leaders shrinks in seconds. */
const fewParts: fc.Arbitrary<PartRow<number | null>[]> = fc.oneof(
	{
		weight: 3,
		arbitrary: fc
			.array(fc.tuple(part, fc.boolean()), { maxLength: 36 })
			.map((list) =>
				keyedApart(list.map(([one, own], i) => (own ? { ...one, key: `#${String(i)}` } : one))),
			),
	},
	{ weight: 2, arbitrary: plain },
);

const givenOf = (parts: fc.Arbitrary<PartRow<number | null>[]>) =>
	fc.record({
		parts,
		env: envs,
		header: headers,
		measure: measures,
		sort: fc.constantFrom(undefined, "given" as const, "value" as const),
	});

const charts = givenOf(partLists);
const labelled = givenOf(fewParts);
const sides = fc.constantFrom<Names>("over", "under");

type Given = typeof charts extends fc.Arbitrary<infer T> ? T : never;

const chart = ({ parts, env, header, measure, sort }: Given, side: Names): Scene =>
	partsChart(
		parts,
		{ ...header, measure, names: side, ...(sort === undefined ? {} : { sort }) },
		env,
	);

/** A point of a leader. */
type Point = { x: number; y: number };

/** Each leader as drawn: its points in order, and its path. */
const leadersOf = (scene: Scene) =>
	of(scene, "leader", "path").map((path) => ({
		path,
		points: [...path.d.matchAll(/[ML](-?[\d.]+),(-?[\d.]+)/gu)].map(
			(m): Point => ({ x: Number(m[1]), y: Number(m[2]) }),
		),
	}));

/** How far a point is, down the picture, from the nearer of the bar's two long edges. */
const offBar = (scene: Scene, point: Point) =>
	Math.min(Math.abs(point.y - scene.plot.y), Math.abs(point.y - scene.plot.y - scene.plot.height));

/** A leader's two ends: the one on the bar's edge, and the one at its label. */
function endsOf(scene: Scene, points: readonly Point[]): { bar: Point; label: Point } | undefined {
	const [first, last] = [points[0], points.at(-1)];
	if (first === undefined || last === undefined) return undefined;
	return offBar(scene, first) < offBar(scene, last)
		? { bar: first, label: last }
		: { bar: last, label: first };
}

/** The place, among the segments left to right, of the one a point across the bar is on. */
const segmentAt = (scene: Scene, x: number) =>
	segmentsOf(scene).findIndex((s) => x >= s.x - 0.1 && x <= s.x + s.width + 0.1);

/**
 * Every leader not drawn as its shape owes. One whose two ends are not one above the other turns
 * across: its label had to move away from its segment, and it owes the colour of the part its
 * segment stands for (by the laws' palette rule, from the parts given) at the context weight.
 * One that runs straight owes the muted grey at a hair's weight.
 */
function leadersOffColour(scene: Scene, parts: readonly PartRow[]): string[] {
	const owed = owedPaints(paintedOf(scene, parts));
	return leadersOf(scene).flatMap(({ path, points }) => {
		const ends = endsOf(scene, points);
		if (ends === undefined) return ["an empty leader"];
		const turns = Math.abs(ends.bar.x - ends.label.x) > 0.05;
		const paint = turns ? owed[segmentAt(scene, ends.bar.x)] : MUTED;
		const weight = turns ? MARK.context : MARK.hair;
		return path.stroke === paint && path.strokeWidth === weight
			? []
			: [
					`a leader that ${turns ? "turns" : "runs straight"} is ${String(path.stroke)} at ${String(path.strokeWidth)}, owes ${String(paint)} at ${String(weight)}`,
				];
	});
}

/** The narrowest a name is taken to be where a leader meets it: a tick's own room. */
const LEAST_NAME = 8;

/** The labels under the bar: each one's key, and the box of its name, at least `LEAST_NAME` wide about its middle. */
function namesUnder(
	scene: Scene,
	measure: TextMeasurer,
): { key: string | undefined; box: Bounds }[] {
	return of(scene, "name", "text")
		.filter((t) => t.anchor === "middle")
		.map((t) => {
			const box = textBounds(t, measure);
			const half = Math.max(box.right - box.left, LEAST_NAME) / 2;
			return { key: t.key, box: { ...box, left: t.x - half, right: t.x + half } };
		});
}

/**
 * Every leader of a chart with its names under the bar that does not run from the lower edge of
 * a segment to just over the name of that segment's own label.
 */
function leadersAstrayUnder(scene: Scene, measure: TextMeasurer): string[] {
	const segments = segmentsOf(scene);
	const labels = namesUnder(scene, measure);
	return leadersOf(scene).flatMap(({ points }) => {
		const ends = endsOf(scene, points);
		if (ends === undefined) return ["an empty leader"];
		const { bar, label } = ends;
		const key = labels.find(
			({ box }) =>
				label.x >= box.left - 0.5 &&
				label.x <= box.right + 0.5 &&
				label.y <= box.top &&
				label.y >= box.top - 4,
		)?.key;
		// Parts that share a key are told apart by nothing a leader carries: any of them is its own.
		const on = segments.some(
			(own) =>
				key !== undefined &&
				own.key === key &&
				bar.x >= own.x - 0.1 &&
				bar.x <= own.x + own.width + 0.1 &&
				Math.abs(bar.y - own.y - own.height) <= 0.1,
		);
		return on
			? []
			: [`a leader to ${String(key)} leaves the bar at ${String(bar.x)},${String(bar.y)}`];
	});
}

/** The whole name every name on screen was written from, in order of the names: a cut name's too. */
const namesWritten = (scene: Scene) =>
	of(scene, "name", "text")
		.map((t) => t.full ?? t.text)
		.toSorted();

/** A part given that has a length: a finite value above zero. */
const valued = (one: PartRow) =>
	typeof one.value === "number" && Number.isFinite(one.value) && one.value > 0;

/**
 * Every part given whose name is nowhere on screen: a part with a segment of its own, by its key,
 * beside the bar or in a row; a part with no length, by its name in a row. A part folded into
 * Other is named by Other, and a host's own Other is Other's segment.
 */
function unnamedParts(scene: Scene, parts: readonly PartRow[]): string[] {
	const texts = of(scene, "name", "text");
	const keyed = new Set(texts.flatMap((t) => (t.key === undefined ? [] : [t.key])));
	const rows = new Set(texts.flatMap((t) => (t.key === undefined ? [t.full ?? t.text] : [])));
	return [
		...namedOf(scene, parts).filter((p) => !keyed.has(keyOf(p))),
		...parts.filter((p) => !valued(p) && !rows.has(p.label)),
	].map((p) => keyOf(p));
}

/** The share each part is written with, by its key: the first word of its numbers, beside the bar or in its row. */
const sharesWritten = (scene: Scene) =>
	new Map(
		of(scene, "share", "text").flatMap((t) =>
			t.key === undefined ? [] : [[t.key, t.text.split(" ")[0] ?? ""] as const],
		),
	);

/**
 * Every part two pictures of one chart both write a share for, where the two shares differ. The
 * shares written with the names over are held to the data by a parts chart's own law, so one
 * written with the names under owes the same.
 */
function sharesApart(under: Scene, over: Scene): string[] {
	const owed = sharesWritten(over);
	return [...sharesWritten(under)].flatMap(([key, share]) => {
		const other = owed.get(key);
		return other === undefined || other === share
			? []
			: [`${key} reads ${share}, and ${other} with its names over`];
	});
}

/** The bar as drawn, where it stands down the picture aside: each segment's key, place, length and colour. */
const barOf = (scene: Scene) =>
	segmentsOf(scene).map(({ key, x, width, fill }) => ({ key, x, width, fill }));

/** What a pointer is told at each stop. */
const toldAt = (scene: Scene) =>
	stopsOf(scene).map((stop) => ({
		key: stop.key,
		title: stop.title,
		items: stop.items.map(({ key, label, value, aside }) => ({ key, label, value, aside })),
	}));

/**
 * The same chart drawn with its names on a side, at the height it asks for at its width; nothing
 * when it asks for none (no room across, nothing to draw).
 */
function atItsHeight(given: Given, side: Names): Scene | undefined {
	const asked = chart({ ...given, env: { ...given.env, sizing: true } }, side).natural;
	return asked === undefined
		? undefined
		: chart({ ...given, env: { ...given.env, height: asked } }, side);
}

describe("a parts chart with its names under the bar", () => {
	sceneLaws(
		charts.map(
			(given): Drawn => ({
				env: given.env,
				contentHeight: contentBox(given.env, given.header).height,
				some: given.measure.additive !== false && given.parts.length > 0,
				draw: () => chart(given, "under"),
				settled: () =>
					chart(
						{ ...given, parts: given.parts.map((p) => ({ ...p, value: settled(p.value) })) },
						"under",
					),
			}),
		),
	);

	it("draws no segment it does not name, under the bar or in a row, and writes for each part the share it writes with its names over", () => {
		fc.assert(
			fc.property(charts, (given) => {
				const scene = chart(given, "under");
				expect(unnamedColours(scene, "name")).toEqual([]);
				expect(sharesApart(scene, chart(given, "over"))).toEqual([]);
			}),
		);
	});

	it("gives a pointer one stop for each segment, in the bar's order, on the segment where the bar now stands", () => {
		fc.assert(
			fc.property(charts, (given) => {
				const scene = chart(given, "under");
				expect(stopsOf(scene).map((s) => s.key)).toEqual(segmentsOf(scene).map((s) => s.key));
				expect(stopsOf(scene).map((s) => s.mark)).toEqual(
					segmentsOf(scene).map(({ x, y, width, height }) => ({ x, y, width, height })),
				);
			}),
		);
	});

	it("ties every label to its own segment by a leader from the bar's lower edge to just over its name, which crosses no other leader and no text", () => {
		fc.assert(
			fc.property(labelled, (given) => {
				const scene = chart(given, "under");
				expect(leadersAstrayUnder(scene, given.env.measure)).toEqual([]);
				expect(leadersCrossing(scene)).toEqual([]);
				expect(leadersThroughText(scene, given.env.measure)).toEqual([]);
			}),
		);
	});

	it("refuses any names but over and under, at its field", () => {
		fc.assert(
			fc.property(
				fc.anything().filter((one) => one !== undefined && one !== "over" && one !== "under"),
				(side) => {
					const call = () =>
						partsChart(
							[{ label: "A", value: 1 }],
							// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the law's point: an option the types forbid
							{ measure: measureOf("Value"), names: side } as never,
							{ width: 480, height: 240, measure: tableMeasure },
						);
					expect(call).toThrow(ChartInputError);
					expect(call).toThrow(expect.objectContaining({ field: "names" }));
				},
			),
		);
	});
});

describe("a parts chart's leaders, with its names over the bar or under it", () => {
	it("draws a leader that turns across to a label that had to move in its own part's colour, at the context weight, and one that runs straight as a grey hairline", () => {
		fc.assert(
			fc.property(labelled, sides, (given, side) => {
				const scene = chart(given, side);
				expect(leadersOffColour(scene, given.parts)).toEqual([]);
				// A leader in its part's colour carries its part's key, so the palette rule holds it too.
				expect(paintsOff(scene, paintedOf(scene, given.parts))).toEqual([]);
			}),
		);
	});
});

describe("a parts chart with its names under the bar and the same chart with them over it", () => {
	it("name the same parts for the same data and width: at the height each asks for, every part given that is not folded, and the same names", () => {
		fc.assert(
			fc.property(charts, (given) => {
				const over = atItsHeight(given, "over");
				const under = atItsHeight(given, "under");
				expect(under === undefined).toBe(over === undefined);
				if (over === undefined || under === undefined) return;
				expect(unnamedParts(under, given.parts)).toEqual([]);
				expect(unnamedParts(over, given.parts)).toEqual([]);
				expect(namesWritten(under)).toEqual(namesWritten(over));
			}),
		);
	});

	it("draw the same bar and say the same: the same segments, stops, summary and parts left out", () => {
		fc.assert(
			fc.property(charts, (given) => {
				const over = atItsHeight(given, "over");
				const under = atItsHeight(given, "under");
				if (over === undefined || under === undefined) return;
				expect(barOf(under)).toEqual(barOf(over));
				expect(toldAt(under)).toEqual(toldAt(over));
				expect(under.summary).toBe(over.summary);
				expect(under.left).toEqual(over.left);
				expect(under.hover?.unseen).toEqual(over.hover?.unseen);
			}),
		);
	});
});
