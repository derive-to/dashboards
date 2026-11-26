import { describe, expect, it } from "vitest";
import { measure, type Scene, type Value, type WaterfallStep, waterfallChart } from "../src/index";
import { env, of, sized, stopsOf, texts } from "./helpers";

// One case for each rule of a waterfall that a law over all data cannot say: where a total
// stands, how a change is signed, what a change written as zero shows, what the tooltip says,
// and what the summary says, also when the totals and the changes disagree, nothing has a value,
// or the ends read alike; and how a change in a share is written.

const mrr = measure("MRR", { currency: "USD" });
const better = measure("MRR", { currency: "USD", better: "up" });

const MRR: WaterfallStep<Value>[] = [
	{ label: "Start", value: 100_000, kind: "total" },
	{ label: "New", value: 20_000 },
	{ label: "Churned", value: -5000 },
	{ label: "End", value: 115_000, kind: "total" },
];

/** A change too small to be written as anything but zero, each way. */
const CENTS: WaterfallStep<Value>[] = [
	{ label: "Start", value: 100, kind: "total" },
	{ label: "Refund", value: -0 },
	{ label: "Tip", value: 0 },
];

/** Where each bar's two ends are, in units of the first bar's value. */
const ends = (scene: Scene, whole: number) => {
	const all = of(scene, "bar", "rect").toSorted((a, b) => a.y - b.y);
	const zero = all[0]?.x ?? 0;
	const unit = (all[0]?.width ?? 1) / whole;
	return all.map((r) =>
		[(r.x - zero) / unit, (r.x + r.width - zero) / unit].map((n) => Math.round(n)),
	);
};

describe("a waterfall", () => {
	const scene = waterfallChart(MRR, { measure: mrr }, env);

	it("writes a change with its sign, a fall with a true minus, and the running total in its tooltip", () => {
		expect(texts(scene, "value")).toEqual(["$100,000", "+$20,000", "−$5,000", "$115,000"]);
		expect(stopsOf(scene)[2]).toMatchObject({
			key: "Churned",
			items: [{ key: "value", aside: "running total $115,000" }],
		});
	});

	it("says a total's value once: it is the running total, with no aside repeating it", () => {
		const [start] = stopsOf(scene);
		expect(start?.items.map((item) => [item.value, item.aside])).toEqual([["$100,000", undefined]]);
	});

	it("writes a change of zero with no sign, in grey among green and red", () => {
		const cents = waterfallChart([...CENTS, { label: "New", value: 5 }], { measure: better }, env);
		expect(texts(cents, "value")).toEqual(["$100", "$0", "$0", "+$5"]);
		expect(of(cents, "bar", "rect").map((r) => r.fill)).toEqual([
			"--dd-muted",
			"--dd-muted",
			"--dd-muted",
			"--dd-good",
		]);
	});

	it("draws a total that disagrees with the changes as given", () => {
		const off = waterfallChart(
			[...MRR.slice(0, 3), { label: "End", value: 118_000, kind: "total" }],
			{ measure: mrr },
			env,
		);
		expect(ends(off, 100_000).at(-1)).toEqual([0, 118_000]);
	});
});

/** Twenty rows: an opening total, eighteen changes and a closing total. */
const LONG: WaterfallStep<Value>[] = [
	{ label: "Start", value: 1000, kind: "total" },
	...Array.from({ length: 18 }, (_v, i) => ({ label: `Change ${String(i + 1)}`, value: 10 })),
	{ label: "End", value: 1180, kind: "total" },
];

describe("a waterfall's words", () => {
	it("says of each change it names whether it went the better way, as its colour says", () => {
		expect(waterfallChart(MRR, { measure: better }, env).summary).toBe(
			"Waterfall of MRR, 4 steps. Net change: Start $100,000 to End $115,000, +$15,000, which is better. Largest rise: New, +$20,000, which is better. Largest fall: Churned, −$5,000, which is worse.",
		);
		const costs = measure("Cost", { currency: "USD", better: "down" });
		expect(waterfallChart(MRR, { measure: costs }, env).summary).toBe(
			"Waterfall of Cost, 4 steps. Net change: Start $100,000 to End $115,000, +$15,000, which is worse. Largest rise: New, +$20,000, which is worse. Largest fall: Churned, −$5,000, which is better.",
		);
	});

	it.each([
		[
			"names each end, the net change and the largest change each way",
			MRR,
			"Waterfall of MRR, 4 steps. Net change: Start $100,000 to End $115,000, +$15,000. Largest rise: New, +$20,000. Largest fall: Churned, −$5,000.",
		],
		[
			"says what the changes add up to when a total disagrees",
			[...MRR.slice(0, 3), { label: "End", value: 118_000, kind: "total" as const }],
			"Waterfall of MRR, 4 steps. Net change: Start $100,000 to End $118,000, +$18,000. Sum of the changes: +$15,000. Largest rise: New, +$20,000. Largest fall: Churned, −$5,000.",
		],
		[
			"says no sum of the changes when it reads as the net change",
			[
				{ label: "Start", value: 100, kind: "total" as const },
				{ label: "New", value: 10.004 },
				{ label: "End", value: 110, kind: "total" as const },
			],
			"Waterfall of MRR, 3 steps. Net change: Start $100 to End $110, +$10.",
		],
		[
			"counts one step as one, and says no net change of one step",
			[{ label: "Start", value: 250, kind: "total" as const }],
			"Waterfall of MRR, 1 step.",
		],
		[
			"starts from zero with no opening total",
			[
				{ label: "New", value: 20 },
				{ label: "Churned", value: -5 },
			],
			"Waterfall of MRR, 2 steps. Net change: zero to $15, +$15. Largest rise: New, +$20. Largest fall: Churned, −$5.",
		],
		[
			"names no rise or fall, and says there was no net change, for changes of zero",
			CENTS,
			"Waterfall of MRR, 3 steps. Net change: Start $100 to $100, no change.",
		],
		[
			"writes a small net change by its own figures, never as none",
			[
				{ label: "Item 1", value: 0.004, kind: "total" as const },
				{ label: "Item 2", value: 0.002 },
			],
			"Waterfall of MRR, 2 steps. Net change: Item 1 $0.004 to $0.006, +$0.002.",
		],
		[
			"names no largest rise among rises that read alike",
			[
				{ label: "Start", value: 100, kind: "total" as const },
				{ label: "New", value: 10.001 },
				{ label: "Expansion", value: 10.002 },
			],
			"Waterfall of MRR, 3 steps. Net change: Start $100 to $120, +$20.",
		],
		[
			"leaves a step with no value out of the sum of the changes, and counts it",
			[
				{ label: "Start", value: 100, kind: "total" as const },
				{ label: "Unknown", value: null },
				{ label: "New", value: 10 },
				{ label: "End", value: 130, kind: "total" as const },
			],
			"Waterfall of MRR, 4 steps. Net change: Start $100 to End $130, +$30. Sum of the changes: +$10. No value: 1 step.",
		],
		[
			"says no net change when nothing has a value, and counts what has none",
			[
				{ label: "Start", value: null, kind: "total" as const },
				{ label: "New", value: null },
			],
			"Waterfall of MRR, 2 steps. No value: 2 steps.",
		],
		[
			"counts the rows there was no room for, and names no largest of equal rises",
			LONG,
			"Waterfall of MRR, 20 steps, 7 shown. Net change: Start $1,000 to End $1,180, +$180.",
		],
	])("%s", (_name, steps, said) => {
		expect(waterfallChart(steps, { measure: mrr }, sized(640, 160)).summary).toBe(said);
	});
});

/** A margin, a share, from 40% to 44%: up six points, down two. */
const margin = measure("Margin", { percent: true, better: "up" });
const MARGIN: WaterfallStep<Value>[] = [
	{ label: "Start", value: 0.4, kind: "total" },
	{ label: "Pricing", value: 0.06 },
	{ label: "Churn", value: -0.02 },
	{ label: "End", value: 0.44, kind: "total" },
];

/** A size in a share in whole points, as a host writes it: the waterfall adds the sign. */
const inPoints = (size: number) => `${String(Math.round(size * 100))} pts`;

describe("a waterfall of a share", () => {
	it("writes a change as its two values, never as a percent, coloured the way they read", () => {
		const scene = waterfallChart(MARGIN, { measure: margin }, env);
		expect(texts(scene, "value")).toEqual(["40%", "40% → 46%", "46% → 44%", "44%"]);
		expect(of(scene, "bar", "rect").map((r) => r.fill)).toEqual([
			"--dd-muted",
			"--dd-good",
			"--dd-danger",
			"--dd-muted",
		]);
		expect(stopsOf(scene)[1]).toMatchObject({ items: [{ value: "40% → 46%" }] });
		expect(scene.summary).toBe(
			"Waterfall of Margin, 4 steps. Net change: Start 40% to End 44%, which is better. Largest rise: Pricing, 40% to 46%, which is better. Largest fall: Churn, 46% to 44%, which is worse.",
		);
	});

	it("says no sum of the changes when a total disagrees and no points writer says how far", () => {
		const off = [...MARGIN.slice(0, 3), { label: "End", value: 0.5, kind: "total" as const }];
		expect(waterfallChart(off, { measure: margin }, env).summary).toBe(
			"Waterfall of Margin, 4 steps. Net change: Start 40% to End 50%, which is better. Largest rise: Pricing, 40% to 46%, which is better. Largest fall: Churn, 46% to 44%, which is worse.",
		);
		expect(waterfallChart(off, { measure: margin, points: inPoints }, env).summary).toContain(
			"Net change: Start 40% to End 50%, +10 pts, which is better. Sum of the changes: +4 pts.",
		);
	});

	it("writes a change in points when the host says how", () => {
		const scene = waterfallChart(MARGIN, { measure: margin, points: inPoints }, env);
		expect(texts(scene, "value")).toEqual(["40%", "+6 pts", "−2 pts", "44%"]);
		expect(stopsOf(scene).map((s) => s.items[0]?.value)).toEqual([
			"40%",
			"+6 pts",
			"−2 pts",
			"44%",
		]);
		expect(scene.summary).toBe(
			"Waterfall of Margin, 4 steps. Net change: Start 40% to End 44%, +4 pts, which is better. Largest rise: Pricing, +6 pts, which is better. Largest fall: Churn, −2 pts, which is worse.",
		);
	});
});
