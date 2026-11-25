import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
	type Env,
	flowChart,
	funnelChart,
	measure,
	partsChart,
	type Scene,
	stackChart,
	treemapChart,
	type ValueIn,
} from "../src/index";
import { roomyEnvs } from "./arbitraries";
import { sized } from "./every-kind-cases";
import { fromOneStart, oneRow } from "./every-kind-wholes";
import { stopsOf } from "./scene";

/**
 * A part's share of a whole is one number whichever kind writes it: the parts chart, the
 * treemap, a stack of one row, a flow from one start, and a funnel from the whole to the part
 * (its rate, its share of the first step, and its overall) all write, for the same values, the
 * share a reader works out by hand from the digits they read (the part over what the parts above
 * zero add up to, in exact decimals, rounded once), or none at all when those add up to nothing.
 * Values come in whole cents, as money does: as numbers, as a driver's decimal text, and now and
 * then so large that their sum is past what a number holds, and the share must not change. And
 * a whole with a part that has no value, or one below zero, never writes a share as if it were
 * of the total: the parts chart, the treemap and the stack say it is of the parts with a value,
 * or of those above zero, at every stop and in the summary, and a flow writes none of a start a
 * link with no value leaves, since it is known only to be at least what its links with a value
 * add up to.
 */

/** Values for some parts, in whole cents: everyday, zero, below zero, missing. */
const centLists = fc.array(
	fc.option(
		fc.oneof(
			{ weight: 4, arbitrary: fc.integer({ min: 1, max: 9_000_000 }) },
			{ weight: 1, arbitrary: fc.constant(0) },
			{ weight: 1, arbitrary: fc.integer({ min: -50_000, max: -1 }) },
		),
		{ nil: null, freq: 5 },
	),
	{ minLength: 1, maxLength: 7 },
);

/**
 * How the values are given: as numbers, as decimal text, or a hundred trillion trillion times as
 * large (as numbers and as text), so their sum is past what a number holds. A number is the one
 * nearest its cents, so it is written back as them, and a reader reads them.
 */
const FORMS = {
	number: (cents: number) => Number(`${String(cents)}e-2`),
	text: (cents: number) => {
		const size = String(Math.abs(cents)).padStart(3, "0");
		return `${cents < 0 ? "-" : ""}${size.slice(0, -2)}.${size.slice(-2)}`;
	},
	huge: (cents: number) => Number(`${String(cents)}e301`),
	hugeText: (cents: number) => `${String(cents)}e301`,
};

type Form = keyof typeof FORMS;

const forms = fc.constantFrom<Form>("number", "text", "huge", "hugeText");

const visits = measure("Visits");

/** How many places a share is worked out to by hand: far past any a share is written to. */
const PLACES = 40;

/**
 * A share as exact decimal text, to `PLACES` places: a last 1 is kept when there is more, so
 * the text is never taken for a tie it is not.
 */
function exactShare(part: bigint, whole: bigint): string {
	const scaled = part * 10n ** BigInt(PLACES);
	const digits = (scaled / whole).toString().padStart(PLACES + 1, "0");
	const more = scaled % whole === 0n ? "" : "1";
	return `${digits.slice(0, -PLACES)}.${digits.slice(-PLACES)}${more}`;
}

/**
 * How a share is written from its exact digits: as under a hundredth of a percent, or over all
 * but that; else by the percent writer, rounded once, unless that reads as the whole for a part
 * that is not, when it is written to as many places as tell it apart.
 */
const percentOf = measure("", { percent: true, locale: "en-US" });
const placesOf = (places: number) =>
	new Intl.NumberFormat("en-US", {
		style: "percent",
		minimumFractionDigits: places,
		maximumFractionDigits: places,
		roundingMode: "halfExpand",
	});
function shareText(part: bigint, whole: bigint): string | undefined {
	if (part > 0n && part * 10_000n < whole) return "<0.01%";
	if (part < whole && part * 10_000n > whole * 9999n) return ">99.99%";
	const exact = exactShare(part, whole) as `${number}`;
	const written = percentOf.exact?.(exact);
	if (part === whole || written !== "100%") return written;
	return [1, 2]
		.map((places) => placesOf(places).format(exact))
		.find((one) => !one.startsWith("100"));
}

/** The share a reader works out of each part, by key: the cents added up and divided exactly. */
function byHand(cents: readonly (number | null)[]): Map<string, string | undefined> {
	const whole = cents.reduce<bigint>((sum, c) => sum + BigInt(Math.max(0, c ?? 0)), 0n);
	return new Map(
		cents.map((c, i) => [
			`k${String(i)}`,
			c === null || c < 0 || whole === 0n ? undefined : shareText(BigInt(c), whole),
		]),
	);
}

/**
 * The share a flow from one start writes of each end: the one worked out by hand, but none at
 * all when a link has no value, as the start is then only known to be at least its other links.
 */
const flowByHand = (
	cents: readonly (number | null)[],
	hand: ReadonlyMap<string, string | undefined>,
) => (cents.includes(null) ? new Map([...hand.keys()].map((key) => [key, undefined])) : hand);

/** Each kind's chart of the same values, a part a value, "P0" keyed "k0" on. */
function chartsOf(given: readonly ValueIn[], env: Env) {
	const rows = given.map((value, i) => ({ key: `k${String(i)}`, label: `P${String(i)}`, value }));
	return {
		parts: partsChart(rows, { measure: visits }, env),
		treemap: treemapChart(rows, { measure: visits }, env),
		stack: stackChart(oneRow(rows), { measure: visits }, env),
		flow: flowChart(fromOneStart(rows), { measure: visits }, env),
	};
}

/** Each kind's chart of the same values, given in one form. */
function charts(cents: readonly (number | null)[], form: Form, env: Env) {
	const given = cents.map((c) => (c === null ? null : FORMS[form](c)));
	return chartsOf(given, env);
}

/** A funnel's overall rate, from its summary: "Overall: All to P0, 38% continue". */
const OVERALL = /Overall: [^,]*, (?<share>\S+) continue/u;

/** A funnel's last step's share of the first step, and of the step before, from its tooltip. */
const ASIDE = /^(?<first>\S+) of the first step, (?<before>\S+) of the step before$/u;

/**
 * The shares a funnel writes of one part: a funnel from the whole (what the parts above zero add
 * up to, in the same form), the whole again, then the part, so the part's rate, its share of the
 * first step and the overall rate are each its share. None when the whole is past what a number
 * holds, which no step can be.
 */
function funnelShares(cents: readonly (number | null)[], form: Form, env: Env) {
	const whole = FORMS[form](cents.reduce<number>((sum, c) => sum + Math.max(0, c ?? 0), 0));
	if (!Number.isFinite(Number(whole))) return [];
	return cents.flatMap((c, i) => {
		const key = `k${String(i)}`;
		const steps = [
			{ key: "all", label: "All", value: whole },
			{ key: "again", label: "Again", value: whole },
			{ key, label: `P${String(i)}`, value: c === null ? null : FORMS[form](c) },
		];
		const scene = funnelChart(steps, { measure: visits }, env);
		const aside = stopsOf(scene).find((stop) => stop.key === key)?.items[0]?.aside ?? "";
		const shares = ASIDE.exec(aside)?.groups;
		return [OVERALL.exec(scene.summary)?.groups?.share, shares?.first, shares?.before].map(
			(share) => ({ key, share }),
		);
	});
}

/** The share a stop of its own writes for each part (a parts chart's, a treemap's, a flow's nodes'). */
const ownStops = (scene: Scene) =>
	stopsOf(scene).map((stop) => ({
		key: stop.key,
		share: stop.items.find((item) => item.key === "share")?.value,
	}));

/** What a stack writes after a share in a row with a part that has no value, or one below zero. */
const OF_SOME = / of those (?:with a value|above zero)$/u;

/** The share a stack's row writes beside each part's value, none for a value below zero. */
const stackItems = (scene: Scene, below: string) =>
	stopsOf(scene).flatMap((stop) =>
		stop.items
			.filter((item) => item.aside !== below)
			.map((item) => ({ key: item.key, share: item.aside?.replace(OF_SOME, "") })),
	);

/**
 * What a share is said to be of, by the parts of its whole that are not in it: a part below
 * zero makes it of those above zero; else one with no value, of those with one.
 */
const qualifiedOf = (cents: readonly (number | null)[]) =>
	cents.some((c) => c !== null && c < 0)
		? { label: "Share of those above zero", after: " of those above zero" }
		: { label: "Share of those with a value", after: " of those with a value" };

/**
 * Every share a chart of a whole writes, with a part that has no value or is below zero, that
 * does not say what it is of: a stop's share not labelled as of the parts with a value or above
 * zero (above zero whenever one is below it), a stack's share with no such words after it, and a
 * summary that writes a share and does not say what is left out of them.
 */
function unqualified(
	drawn: Record<"parts" | "treemap" | "stack", Scene>,
	cents: readonly (number | null)[],
): string[] {
	const owed = qualifiedOf(cents);
	const stops = (["parts", "treemap"] as const).flatMap((kind) =>
		stopsOf(drawn[kind]).flatMap((stop) =>
			stop.items
				.filter((item) => item.key === "share" && item.label !== owed.label)
				.map((item) => `${kind} ${stop.key}: ${item.label} ${item.value}`),
		),
	);
	const stack = stopsOf(drawn.stack).flatMap((stop) =>
		stop.items
			.filter((item) => item.aside?.includes("%") === true && !item.aside.endsWith(owed.after))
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

/**
 * Values for some parts as numbers, some far under the rest: the least a float holds, a part
 * under 2^-53 of the whole, a whole past 2^53 beside a part of one, and any size between.
 */
const farApart = fc.array(
	fc.oneof(
		fc.constantFrom(0, 5e-324, 1e-21, 1e-17, 1, 1e17),
		fc.double({ min: 0, max: 1e300, noNaN: true }),
	),
	{ minLength: 2, maxLength: 5 },
);

/**
 * Every share a chart writes as the whole ("100%") for a part that has another part beside it
 * above zero: the parts chart, the treemap, a stack of one row and a flow from one start.
 */
function wholeBesideMore(values: readonly number[], env: Env): string[] {
	const keys = values.map((_v, i) => `k${String(i)}`);
	// A part's own key, beside another part above zero: a flow's start is the whole itself.
	const more = (key: string) =>
		keys.includes(key) && values.some((value, i) => keys[i] !== key && value > 0);
	const drawn = chartsOf(values, env);
	const written = {
		parts: ownStops(drawn.parts),
		treemap: ownStops(drawn.treemap),
		flow: ownStops(drawn.flow),
		stack: [...stackItems(drawn.stack, "below zero, not drawn"), ...stackSaid(drawn.stack)],
	};
	return Object.entries(written).flatMap(([kind, shares]) =>
		shares
			.filter((one) => one.share === "100%" && more(one.key))
			.map((one) => `${kind} ${one.key}: 100% beside ${JSON.stringify(values)}`),
	);
}

describe("a share of a whole", () => {
	it("is written as the whole only when no other part is above zero, however far under the rest the others are", () => {
		fc.assert(
			fc.property(farApart, roomyEnvs, (values, env) => {
				expect(wholeBesideMore(values, env)).toEqual([]);
			}),
			{
				examples: [
					// One beside 1e-21: the large part's share rounds to 1 as a number.
					[[1, 1e-21], sized(640, 320)],
					[[1e17, 1], sized(640, 320)],
				],
			},
		);
	});

	it("is never written unqualified where a part of the whole has no value or is below zero: it is of the parts with one, or above zero", () => {
		fc.assert(
			fc.property(
				centLists.filter((cents) => cents.some((c) => c === null || c < 0)),
				forms,
				roomyEnvs,
				(cents, form, env) => {
					const { parts, treemap, stack } = charts(cents, form, env);
					expect(unqualified({ parts, treemap, stack }, cents)).toEqual([]);
				},
			),
			{
				examples: [
					// Kept 30, Paused 10, Refunded −20: Kept is 75% of those above zero, not of a total of 20.
					[[3000, 1000, -2000], "number", sized(640, 320)],
				],
			},
		);
	});

	it("is the share worked out by hand in every kind that writes it, and none where the parts add up to nothing", () => {
		fc.assert(
			fc.property(centLists, forms, roomyEnvs, (cents, form, env) => {
				const hand = byHand(cents);
				const drawn = charts(cents, form, env);
				expect([
					...unlike("parts", ownStops(drawn.parts), hand),
					...unlike("treemap", ownStops(drawn.treemap), hand),
					...unlike("flow", ownStops(drawn.flow), flowByHand(cents, hand)),
					...unlike("stack", stackItems(drawn.stack, "below zero, not drawn"), hand),
					...unlike("stack summary", stackSaid(drawn.stack), hand),
					...unlike("funnel", funnelShares(cents, form, env), hand),
				]).toEqual([]);
			}),
			{
				examples: [
					// 9 of 24 is 0.375, written 38%: a share worked out other than as a reader does is a
					// hair under, and written 37%.
					[[900, 1500], "number", sized(640, 320)],
					// $4.02 of $10.72 is 0.375 too: in the floats' binary values it is a hair under.
					[[402, 670], "number", sized(640, 320)],
					[[402, 670], "text", sized(640, 320)],
					// 62,130 of 165,680 is 0.375 too, with values so large their sum is past a number.
					[[5_820_900, 6_213_000, 4_534_100], "huge", sized(240, 240)],
					// A cent of $90,000 is under a hundredth of a percent: never 0%, nor in E notation.
					[[1, 9_000_000], "number", sized(640, 320)],
					// 9,960 of 10,000 is 99.6% beside 0.4%: never 100%.
					[[996_000, 4000], "number", sized(640, 320)],
				],
			},
		);
	});
});
