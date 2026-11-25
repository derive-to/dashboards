import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { percentText } from "../src/data/format";
import {
	type Env,
	flowChart,
	measure,
	partsChart,
	type Scene,
	stackChart,
	tableMeasure,
	treemapChart,
} from "../src/index";
import { roomyEnvs } from "./arbitraries";
import { stopsOf } from "./scene";

/**
 * A part's share of a whole is one number whichever kind writes it: the parts chart, the
 * treemap, a stack of one row and a flow from one start all write, for the same values, the
 * share a reader works out by hand (the part over what the parts above zero add up to), or
 * none at all when those add up to nothing. Values come whole and, now and then, so large that
 * their sum is past what a number holds, and the share must not change. And a whole with a
 * part that has no value never writes a share as if it were of the total: the parts chart, the
 * treemap and the stack say it is of the parts with a value, at every stop and in the summary.
 */

/** Values for some parts: everyday, zero, below zero, missing. */
const valueLists = fc.array(
	fc.option(
		fc.oneof(
			{ weight: 4, arbitrary: fc.integer({ min: 1, max: 90_000 }) },
			{ weight: 1, arbitrary: fc.constant(0) },
			{ weight: 1, arbitrary: fc.integer({ min: -500, max: -1 }) },
		),
		{ nil: null, freq: 5 },
	),
	{ minLength: 1, maxLength: 7 },
);

/** How much every value is scaled by: not at all, or so much that their sum is past a number. */
const scales = fc.constantFrom(1, 1e303);

const visits = measure("Visits");

/** The share a reader works out of each part, by key: the unscaled values, added up exactly. */
function byHand(values: readonly (number | null)[]): Map<string, string | undefined> {
	const whole = values.reduce<number>((sum, v) => sum + Math.max(0, v ?? 0), 0);
	const percent = percentText("en-US");
	return new Map(
		values.map((v, i) => [
			`k${String(i)}`,
			v === null || v < 0 || whole === 0 ? undefined : percent(v / whole),
		]),
	);
}

/** Each kind's chart of the same values, scaled. */
function charts(values: readonly (number | null)[], scale: number, env: Env) {
	const scaled = values.map((v) => (v === null ? null : v * scale));
	const rows = scaled.map((value, i) => ({ key: `k${String(i)}`, label: `P${String(i)}`, value }));
	const parts = rows.map(({ key, label }) => ({ key, label }));
	return {
		parts: partsChart(rows, { measure: visits }, env),
		treemap: treemapChart(rows, { measure: visits }, env),
		stack: stackChart(
			{ rows: [{ key: "row", label: "Row" }], parts, values: [scaled] },
			{ measure: visits },
			env,
		),
		flow: flowChart(
			{ links: rows.map((row) => ({ from: "start", to: row.key, value: row.value })) },
			{ measure: visits },
			env,
		),
	};
}

/** The share a stop of its own writes for each part (a parts chart's, a treemap's, a flow's nodes'). */
const ownStops = (scene: Scene) =>
	stopsOf(scene).map((stop) => ({
		key: stop.key,
		share: stop.items.find((item) => item.key === "share")?.value,
	}));

/** What a stack writes after a share in a row with a part that has no value. */
const OF_VALUED = " of those with a value";

/** The share a stack's row writes beside each part's value, none for a value below zero. */
const stackItems = (scene: Scene, below: string) =>
	stopsOf(scene).flatMap((stop) =>
		stop.items
			.filter((item) => item.aside !== below)
			.map((item) => ({ key: item.key, share: item.aside?.replace(OF_VALUED, "") })),
	);

/** The label a share at a stop of its own is written under when a part of its whole has no value. */
const SHARE_OF_VALUED = "Share of those with a value";

/**
 * Every share a chart of a whole writes, with a part that has no value, that does not say it
 * is of the parts with a value: a stop's share not so labelled, a stack's share with no word
 * after it, and a summary that writes a share and does not say what is left out of them.
 */
function unqualified(drawn: Record<"parts" | "treemap" | "stack", Scene>): string[] {
	const stops = (["parts", "treemap"] as const).flatMap((kind) =>
		stopsOf(drawn[kind]).flatMap((stop) =>
			stop.items
				.filter((item) => item.key === "share" && item.label !== SHARE_OF_VALUED)
				.map((item) => `${kind} ${stop.key}: ${item.label} ${item.value}`),
		),
	);
	const stack = stopsOf(drawn.stack).flatMap((stop) =>
		stop.items
			.filter((item) => item.aside?.endsWith("%") === true)
			.map((item) => `stack ${item.key}: ${String(item.aside)}`),
	);
	const said = Object.entries(drawn)
		.filter(
			([, scene]) => /\d%/u.test(scene.summary) && !scene.summary.includes("not in the shares"),
		)
		.map(([kind, scene]) => `${kind} summary: ${scene.summary}`);
	return [...stops, ...stack, ...said];
}

/** The share a stack's summary writes for each part: "Parts: P0, 75%; P1, 25%". */
function stackSaid(scene: Scene): { key: string; share: string | undefined }[] {
	const line = /Parts: (?<list>.*?)\.(?: |$)/u.exec(scene.summary)?.groups?.list ?? "";
	return line
		.split("; ")
		.filter((one) => one !== "")
		.map((one) => {
			const [label = "", share] = one.split(", ");
			return { key: `k${label.slice(1)}`, share };
		});
}

/** Every share a chart writes that is not the one worked out by hand, or that is written where there is none. */
const unlike = (
	kind: string,
	written: readonly { key: string; share: string | undefined }[],
	hand: ReadonlyMap<string, string | undefined>,
) =>
	written
		.filter((one) => hand.has(one.key) && hand.get(one.key) !== one.share)
		.map((one) => `${kind} ${one.key}: ${String(one.share)}, by hand ${String(hand.get(one.key))}`);

describe("a share of a whole", () => {
	it("is never written unqualified where a part of the whole has no value: it is of the parts with one", () => {
		fc.assert(
			fc.property(
				valueLists.filter((values) => values.includes(null)),
				scales,
				roomyEnvs,
				(values, scale, env) => {
					const { parts, treemap, stack } = charts(values, scale, env);
					expect(unqualified({ parts, treemap, stack })).toEqual([]);
				},
			),
		);
	});

	it("is the share worked out by hand in every kind that writes it, and none where the parts add up to nothing", () => {
		fc.assert(
			fc.property(valueLists, scales, roomyEnvs, (values, scale, env) => {
				const hand = byHand(values);
				const drawn = charts(values, scale, env);
				expect([
					...unlike("parts", ownStops(drawn.parts), hand),
					...unlike("treemap", ownStops(drawn.treemap), hand),
					...unlike("flow", ownStops(drawn.flow), hand),
					...unlike("stack", stackItems(drawn.stack, "below zero, not drawn"), hand),
					...unlike("stack summary", stackSaid(drawn.stack), hand),
				]).toEqual([]);
			}),
			// 9 of 24 is 0.375, written 38%: a share worked out other than as a reader does is a
			// hair under, and written 37%.
			{
				examples: [
					[[9, 15], 1, { width: 640, height: 320, measure: tableMeasure, locale: "en-US" }],
					// 62,130 of 165,680 is 0.375 too, with values so large their sum is past a number.
					[
						[58209, 62130, 45341],
						1e303,
						{ width: 240, height: 240, measure: tableMeasure, locale: "en-US" },
					],
				],
			},
		);
	});
});
