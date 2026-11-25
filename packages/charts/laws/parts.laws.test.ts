import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
	keyOf,
	measure as measureOf,
	nearestStop,
	type PartRow,
	partsChart,
	type Scene,
	tableMeasure,
} from "../src/index";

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
	twinless,
	values,
} from "./arbitraries";
import { leadersAstray, leadersCrossing, leadersThroughText } from "./parts-leaders";
import {
	crowded,
	leftKeys,
	missingSaid,
	namedOf,
	orderDrawn,
	orderOwed,
	otherGiven,
	paintedOf,
	segmentsOf,
	segmentsOffData,
	sharesOff,
	unaccounted,
	unfilled,
	unread,
} from "./parts-reads";
import { closed, stopsOf } from "./scene";
import { type Drawn, sceneLaws } from "./scene-laws";
import { linesUnderCut, paintsOff, unnamedColours } from "./scene-reads";

/**
 * A parts chart keeps every law of a chart, for any parts: none, one, more than the palette,
 * values missing, not finite, zero or below zero, two with one label, a host's own Others and
 * colours, in any measure (one that does not add up among them), in either order. Its own laws:
 * its segments' lengths are in proportion to what they stand for and fill the bar less the
 * gaps; they keep their order and never overlap; every part given is a segment, folded into
 * Other, or named as not drawn; only the smallest parts fold, and no two named parts share a
 * colour; each label's share is its part's share of the parts drawn; every leader runs from its
 * label to its own segment, crosses no other and no text; a pointer finds every segment; the
 * reader's table carries every part given; and the summary names the parts with no value.
 */
const part = fc
	.record({
		label: names,
		value: values,
		other: fc.option(fc.constant(true), { nil: undefined, freq: 8 }),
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

const charts = fc.record({
	parts: partLists,
	env: envs,
	header: headers,
	measure: measures,
	sort: fc.constantFrom(undefined, "given" as const, "value" as const),
});

type Given = typeof charts extends fc.Arbitrary<infer T> ? T : never;

const chart = ({ parts, env, header, measure, sort }: Given): Scene =>
	partsChart(parts, { ...header, measure, ...(sort === undefined ? {} : { sort }) }, env);

/** Whether the data has a part to draw: a finite value above zero, in a measure that adds up. */
const someOf = (given: Given) => given.measure.additive !== false && given.parts.length > 0;

/** A parts chart of parts each named apart, so a segment's key is one part's. */
const apart = charts.map((given) => ({
	...given,
	parts: given.parts.map((p, i) => ({ ...p, key: `k${String(i)}` })),
}));

/**
 * Charts for the laws of labels and leaders, kept small enough that a failing case shrinks in
 * seconds: up to 36 parts (past the palette's six, so Other still folds), each its own key or
 * none, rather than a list of up to 120 and a 200-long list of which have keys, every one of
 * which a shrink tries to drop.
 */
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

const labelled: fc.Arbitrary<Given> = fc.record({
	parts: fewParts,
	env: envs,
	header: headers,
	measure: measures,
	sort: fc.constantFrom(undefined, "given" as const, "value" as const),
});

const dollars = measureOf("Value", { currency: "USD" });

/** Plain parts named "Part 0", "Part 1" and so on, one for each value. */
const plainParts = (counts: readonly number[]) =>
	counts.map((value, i) => ({ label: `Part ${String(i)}`, value }));

/** A box of a width and a height, measured as every law measures. */
const boxOf = (width: number, height: number) => ({
	width,
	height,
	measure: tableMeasure,
	locale: "en-US",
});

/**
 * Charts whose leaders once met, found among many thousands of generated ones: two leaders that
 * turn the same way, one starting where the other drops, a float apart, were not kept apart.
 */
const LEADERS_MET: Given[] = [
	{
		parts: plainParts([1, 50, 1421]),
		env: boxOf(120, 108),
		header: {},
		measure: dollars,
		sort: undefined,
	},
	{
		parts: plainParts([135, 135, 1, 135, 1152, 1]),
		env: boxOf(202, 108),
		header: {},
		measure: dollars,
		sort: "value",
	},
	{
		parts: plainParts([1, 8074, 1, 30059, 27640, 34714, 89988]),
		env: boxOf(216, 108),
		header: {},
		measure: dollars,
		sort: "value",
	},
	{
		parts: plainParts([1, 223, 3228, 370, 5916, 1, 518]),
		env: boxOf(184, 108),
		header: {},
		measure: dollars,
		sort: undefined,
	},
];

/** Five parts under a title in a picture 160 by 100: room for the bar and one line under it. */
const FIVE_TITLED: Given = {
	parts: plainParts([1240, 590, 410, 280, 170]),
	env: boxOf(160, 100),
	header: { title: "A title" },
	measure: dollars,
	sort: undefined,
};

/** Two large parts and one of a hundred-thousandth of them, too thin to point at and alone. */
const LONE_THIN: Given = {
	parts: plainParts([100_000, 50_000, 1]),
	env: boxOf(560, 200),
	header: {},
	measure: dollars,
	sort: undefined,
};

/** Three parts by value, two of them tied and given out of their keys' order: ties go by key. */
const TIED: Given = {
	parts: [
		{ label: "Setup", value: 3 },
		{ label: "Billing", value: 3 },
		{ label: "Docs", value: 1 },
	],
	env: boxOf(560, 200),
	header: {},
	measure: dollars,
	sort: "value",
};

/** The least width a pointer can find a segment in: a band at least this wide is a segment's own. */
const FINDABLE = 4;

/**
 * Every segment whose stop's band does not hold it whole and `FINDABLE` wide round its middle
 * (cut only at the bar's ends), inside the bar; and every segment a pointer does not find at its
 * middle, and everywhere in its band that is no other stop's.
 */
function unfound(scene: Scene): string[] {
	const { hover, plot } = scene;
	if (hover === undefined) return [];
	const near = 1e-6 * Math.max(1, plot.width);
	const bands = hover.stops.flatMap((stop) => (stop.band === undefined ? [] : [stop.band]));
	const shared = (x: number) => bands.filter((b) => x > b.x - near && x < b.x + b.width + near);
	const y = plot.y + plot.height / 2;
	return segmentsOf(scene).flatMap((segment) => {
		const band = hover.stops.find((stop) => stop.key === segment.key)?.band;
		if (band === undefined) return [`${String(segment.key)}: no band`];
		const end = segment.x + segment.width;
		const holds = band.x <= segment.x + near && band.x + band.width >= end - near;
		const middle = (segment.x + end) / 2;
		const reach = Math.max(segment.width, FINDABLE) / 2;
		const wide =
			band.x <= Math.max(plot.x, middle - reach) + near &&
			band.x + band.width >= Math.min(plot.x + plot.width, middle + reach) - near;
		const inside = band.x >= plot.x - near && band.x + band.width <= plot.x + plot.width + near;
		const found = [0.1, 0.3, 0.5, 0.7, 0.9]
			.map((at) => band.x + at * band.width)
			.filter((x) => shared(x).length === 1)
			.concat([middle])
			.every((x) => nearestStop(hover, x, y)?.key === segment.key);
		const fine = holds && wide && inside && found;
		return fine ? [] : [`${String(segment.key)}: ${JSON.stringify(band)}`];
	});
}

describe("a parts chart", () => {
	sceneLaws(
		charts.map(
			(given): Drawn => ({
				env: given.env,
				some: someOf(given),
				draw: () => chart(given),
				settled: () =>
					chart({ ...given, parts: given.parts.map((p) => ({ ...p, value: settled(p.value) })) }),
			}),
		),
	);

	it("writes the line naming what it does not draw whole, a count of the rest only after a name", () => {
		fc.assert(
			fc.property(charts, (given) => {
				expect(linesUnderCut(chart(given))).toEqual([]);
			}),
		);
	});

	it("draws each segment as long as its share of the bar, the segments and their gaps filling it", () => {
		fc.assert(
			fc.property(apart, (given) => {
				const scene = chart(given);
				expect(segmentsOffData(scene, given.parts)).toEqual([]);
				expect(unfilled(scene)).toBeLessThan(1e-6);
			}),
		);
	});

	it("keeps its segments in order, ties by key, each a gap of the surface after the one before", () => {
		fc.assert(
			fc.property(apart, (given) => {
				const scene = chart(given);
				expect(crowded(scene)).toEqual([]);
				expect(orderDrawn(scene, given)).toEqual(orderOwed(scene, given));
			}),
			{ examples: [[TIED]] },
		);
	});

	it("draws every part given as a segment, folds it into Other, or names it as not drawn", () => {
		fc.assert(
			fc.property(charts, (given) => {
				expect(unaccounted(chart(given), given.parts)).toEqual([]);
			}),
		);
	});

	it("folds only parts no larger than every part named, and names no more parts than the palette has colours", () => {
		fc.assert(
			fc.property(apart, (given) => {
				const scene = chart(given);
				const named = namedOf(scene, given.parts).map((p) => Number(p.value));
				const left = leftKeys(scene);
				const folded = given.parts
					.filter(
						(p) =>
							left.has(keyOf(p)) && typeof p.value === "number" && p.value > 0 && !otherGiven(p),
					)
					.map((p) => Number(p.value));
				expect(Math.max(0, ...folded)).toBeLessThanOrEqual(
					Math.min(Number.POSITIVE_INFINITY, ...named),
				);
				expect(named.length).toBeLessThanOrEqual(6);
			}),
		);
	});

	it("paints each segment, and what a pointer finds on it, in the colour the palette rule owes it", () => {
		fc.assert(
			fc.property(apart, (given) => {
				const scene = chart(given);
				expect(paintsOff(scene, paintedOf(scene, given.parts))).toEqual([]);
			}),
		);
	});

	it("writes over each segment its share of the parts drawn", () => {
		fc.assert(
			fc.property(apart, (given) => {
				const scene = chart(given);
				expect(sharesOff(scene, given)).toEqual([]);
			}),
			// Found by a fresh seed: a part of 5e-324 beside one of 2 has a share above zero.
			{
				examples: [
					[
						{
							parts: [
								{ label: "", value: 2, key: "k0" },
								{ label: "", value: 5e-324, key: "k1" },
							],
							env: boxOf(120, 108),
							header: {},
							measure: dollars,
							sort: undefined,
						},
					],
				],
			},
		);
	});

	it("ties every moved label to its own segment by a leader that crosses no other leader and no text", () => {
		fc.assert(
			fc.property(labelled, (given) => {
				const scene = chart(given);
				expect(leadersAstray(scene, given.env.measure)).toEqual([]);
				expect(leadersCrossing(scene)).toEqual([]);
				expect(leadersThroughText(scene, given.env.measure)).toEqual([]);
			}),
			{ examples: LEADERS_MET.map((given): [Given] => [given]) },
		);
	});

	it("gives a pointer one stop for each segment, in the bar's order, with its value and its share", () => {
		fc.assert(
			fc.property(charts, (given) => {
				const scene = chart(given);
				expect(stopsOf(scene).map((s) => s.key)).toEqual(segmentsOf(scene).map((s) => s.key));
				expect(stopsOf(scene).map((s) => s.items.map((i) => i.key).join())).toEqual(
					stopsOf(scene).map(() => "value,share"),
				);
			}),
		);
	});

	it("lets a pointer find every segment in a band of its own at least four pixels wide round its middle, however thin: a lone part too thin to point at keeps its segment", () => {
		fc.assert(
			fc.property(charts, (given) => {
				expect(unfound(chart(given))).toEqual([]);
			}),
			{ examples: [[{ ...LONE_THIN, env: boxOf(560, 200) }]] },
		);
	});

	it("draws no segment it does not name, over the bar or in a row under it, at any size: with no room to name them all, it is too small to draw", () => {
		fc.assert(
			fc.property(charts, (given) => {
				expect(unnamedColours(chart(given), "name")).toEqual([]);
			}),
			{ examples: [[FIVE_TITLED]] },
		);
	});

	it("names in its summary the parts given with no value, the first few in the order given and the rest counted, and that the shares leave them out", () => {
		fc.assert(
			fc.property(charts, (given) => {
				const said = missingSaid(given);
				const { summary } = chart(given);
				// The names are the summary's last sentence, closed as every sentence is.
				expect(summary.endsWith(said === undefined ? "" : closed(said))).toBe(true);
				expect(summary.includes("No value")).toBe(said !== undefined);
			}),
		);
	});

	it("carries in its reader's table every part given, once: as a segment, held by Other, or with why it has none", () => {
		fc.assert(
			fc.property(charts, (given) => {
				expect(unread(chart(given), given.parts)).toEqual([]);
			}),
		);
	});
});
