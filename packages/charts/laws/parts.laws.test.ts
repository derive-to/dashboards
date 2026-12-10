import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
	keyOf,
	measure as measureOf,
	nearestStop,
	type PartRow,
	partsChart,
	renderSvg,
	type Scene,
} from "../src/index";

import { contentBox } from "../src/layout/frame";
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
import { sized } from "./every-kind-cases";
import { leadersAstray, leadersCrossing, leadersThroughText } from "./parts-leaders";
import {
	crowded,
	missingSaid,
	namedOf,
	orderDrawn,
	orderOwed,
	paintedOf,
	segmentsOf,
	segmentsOffData,
	sharesOff,
	unaccounted,
	unfilled,
	unread,
} from "./parts-reads";
import { closed, leftKeys, stopsOf } from "./scene";
import { type Drawn, sceneLaws } from "./scene-laws";
import { linesUnderCut, paintsOff, unnamedColours } from "./scene-reads";
import { otherGiven } from "./whole-reads";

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

/** Plain parts named "Part 0", "Part 1" and so on, one for each value. */
const plainParts = (counts: readonly number[]) =>
	counts.map((value, i) => ({ label: `Part ${String(i)}`, value }));

/** A few parts named apart, each with a value above zero: what a whole most often is. */
const plain = fc
	.array(fc.integer({ min: 1, max: 90_000 }), { minLength: 2, maxLength: 8 })
	.map((counts) => plainParts(counts));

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

/** What the fixed cases share, unless they say otherwise: no header, dollars, the order given. */
const BASE = { header: {}, measure: measureOf("Value", { currency: "USD" }), sort: undefined };

/**
 * Charts whose leaders once met, found among many thousands of generated ones: two leaders that
 * turn the same way, one starting where the other drops, a float apart, were not kept apart.
 */
const LEADERS_MET: Given[] = [
	{ ...BASE, parts: plainParts([1, 50, 1421]), env: sized(120, 108) },
	{ ...BASE, parts: plainParts([135, 135, 1, 135, 1152, 1]), env: sized(202, 108), sort: "value" },
	{
		...BASE,
		parts: plainParts([1, 8074, 1, 30059, 27640, 34714, 89988]),
		env: sized(216, 108),
		sort: "value",
	},
	{ ...BASE, parts: plainParts([1, 223, 3228, 370, 5916, 1, 518]), env: sized(184, 108) },
];

/** Five parts under a title in a picture 160 by 100: room for the bar and one line under it. */
const FIVE_TITLED: Given = {
	...BASE,
	parts: plainParts([1240, 590, 410, 280, 170]),
	env: sized(160, 100),
	header: { title: "A title" },
};

/** Two large parts and one of a hundred-thousandth of them, too thin to point at and alone. */
const LONE_THIN: Given = { ...BASE, parts: plainParts([100_000, 50_000, 1]), env: sized(560, 200) };

/** Three parts by value, two of them tied and given out of their keys' order: ties go by key. */
const TIED: Given = {
	...BASE,
	parts: [
		{ label: "Setup", value: 3 },
		{ label: "Billing", value: 3 },
		{ label: "Docs", value: 1 },
	],
	env: sized(560, 200),
	sort: "value",
};

/**
 * Parts keyed apart, their values few so that many tie, some missing, below zero or zero, and
 * more of them than the palette, so the smallest fold into Other; and the same parts in another
 * order. Sorted by value, the segments, what Other holds and the parts with no segment each go
 * by value and ties by key, never by the order the parts came in.
 */
const shuffled = fc
	.record({
		values: fc.array(fc.constantFrom<number | null>(null, -2, -1, 0, 0.5, 1, 3, 5, 8, 40), {
			minLength: 1,
			maxLength: 16,
		}),
		env: envs,
		measure: measures.filter((one) => one.additive !== false),
	})
	.chain((given) => {
		// Keys run the other way from the names, so neither order is the other's.
		const parts = given.values.map((value, i) => ({
			key: `k${String(given.values.length - i)}`,
			label: `Part ${String(i)}`,
			value,
		}));
		return fc
			.shuffledSubarray(parts, { minLength: parts.length, maxLength: parts.length })
			.map((again) => ({ ...given, header: {}, sort: "value" as const, parts, again }));
	});

/**
 * The parts the order law once failed on: ties among the parts drawn, those folded into Other
 * and those with no segment, given in two orders.
 */
const ORDERED = [5, 5, 5, 3, 3, 8, 8, 1, 1, 1, 0.5, 0.5, null, -2, 0, -2, null, 0].map(
	(value, i) => ({ key: `k${String(i)}`, label: `Name ${String(i)}`, value }),
);
const TIES_EVERYWHERE: typeof shuffled extends fc.Arbitrary<infer T> ? T : never = {
	...BASE,
	values: [],
	env: sized(560, 200),
	sort: "value",
	parts: ORDERED,
	again: ORDERED.toReversed(),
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
				contentHeight: contentBox(given.env, given.header).height,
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
							left.includes(keyOf(p)) &&
							typeof p.value === "number" &&
							p.value > 0 &&
							!otherGiven(p),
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
							...BASE,
							parts: [
								{ label: "", value: 2, key: "k0" },
								{ label: "", value: 5e-324, key: "k1" },
							],
							env: sized(120, 108),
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
			{ examples: [[LONE_THIN]] },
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

	it("sorted by value, draws the same picture and says the same whatever order its parts come in: ties, what Other holds and the parts with no segment too", () => {
		fc.assert(
			fc.property(shuffled, (given) => {
				const first = chart(given);
				const again = chart({ ...given, parts: given.again });
				expect(renderSvg(again)).toBe(renderSvg(first));
				expect(again.summary).toBe(first.summary);
				expect(stopsOf(again)).toEqual(stopsOf(first));
				expect(again.hover?.unseen).toEqual(first.hover?.unseen);
			}),
			{ examples: [[TIES_EVERYWHERE]] },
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
