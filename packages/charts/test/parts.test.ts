import { describe, expect, it } from "vitest";
import { percentText } from "../src/data/format";
import {
	ChartInputError,
	ENGLISH,
	measure,
	type PartRow,
	partsChart,
	type Scene,
} from "../src/index";
import { leftThings } from "../src/kinds/parts-marks";
import { wordsOf } from "../src/kinds/parts-table";
import { apart, env, of, sized, stopsOf, texts } from "./helpers";

// One case for each rule of a parts chart that a law over all data cannot say: the words of its
// summary, what a pointer is shown, how Other is named and what it holds, the total and when it
// is not written, the rows under the bar for a part with no segment, the table a narrow box
// falls back to, a measure that does not add up, a host's own words, and the input it refuses.

const cancels = measure("Cancellations", { whole: true });

const REASONS: PartRow[] = [
	{ label: "Too expensive", value: 1240 },
	{ label: "Missing features", value: 590 },
	{ label: "Switched tools", value: 410 },
	{ label: "Not using it", value: 280 },
	{ label: "Bugs", value: 170 },
];

/** Nine sources, the last three past the palette and too thin to point at. */
const SOURCES: PartRow[] = [
	{ label: "Organic", value: 48_200 },
	{ label: "Direct", value: 21_900 },
	{ label: "Referral", value: 9400 },
	{ label: "Paid", value: 7600 },
	{ label: "Newsletter", value: 3100 },
	{ label: "Social", value: 2300 },
	{ label: "Partners", value: 640 },
	{ label: "Podcasts", value: 210 },
	{ label: "Events", value: 120 },
];

const chart = (rows: readonly PartRow[], at = env) => partsChart(rows, { measure: cancels }, at);

/** The words a scene writes in its labels' numbers and its table's shares. */
const shares = (scene: Scene) => texts(scene, "share");

describe("a parts chart", () => {
	it("says what it is of, its total, its largest part and every part, each with its value and share", () => {
		expect(chart(REASONS).summary).toBe(
			"Parts of Cancellations, 5 parts. Total: 2,690. Largest: Too expensive, 1,240, 46%. " +
				"Parts: Too expensive, 1,240, 46%; Missing features, 590, 22%; Switched tools, 410, 15%; " +
				"Not using it, 280, 10%; Bugs, 170, 6.3%.",
		);
	});

	it("shows a pointer each part's value and its share", () => {
		expect(stopsOf(chart(REASONS))[1]).toMatchObject({
			key: "Missing features",
			title: "Missing features",
			items: [
				{ key: "value", label: "Cancellations", value: "590" },
				{ key: "share", label: "Share of total", value: "22%" },
			],
		});
	});

	it("folds the parts past the palette into Other, which says how many it holds and lists them", () => {
		const scene = chart(SOURCES);
		const other = stopsOf(scene).at(-1);
		expect(other).toMatchObject({
			title: "Other (3)",
			items: [
				{ key: "value", value: "970", aside: "Partners 640, Podcasts 210, Events 120" },
				{ key: "share" },
			],
		});
		expect(scene.left?.map((left) => left.label)).toEqual(["Partners", "Podcasts", "Events"]);
		expect(scene.summary).toContain("Other holds 3 parts: Partners, Podcasts, Events.");
	});

	it("writes the total under the bar's right end only when every part has a value of zero or more", () => {
		const whole = chart(REASONS, sized(640, 160));
		const missing = chart([...REASONS, { label: "Refunds", value: null }], sized(640, 220));
		expect(texts(whole, "value")).toEqual(["Total 2,690"]);
		expect(texts(missing, "value")).not.toContain("Total 2,690");
	});

	it("adds up values given as decimal text exactly, so its total says what its parts say", () => {
		const exact = partsChart(
			[
				{ label: "Enterprise", value: "12345678901234567.89" },
				{ label: "Team", value: "0.01" },
			],
			{ measure: measure("Revenue", { currency: "USD" }) },
			sized(640, 160),
		);
		expect(exact.summary).toContain("Total: $12,345,678,901,234,567.90.");
		expect(texts(exact, "value")).toEqual(["Total $12,345,678,901,234,567.90"]);
	});

	it.each([
		{
			why: "no value",
			value: null,
			says: ["no value, not in the shares"],
			summary: "No value, not in the shares: Refunds.",
		},
		{
			why: "below zero",
			value: -24,
			says: ["below zero, not drawn"],
			summary: "Below zero, not in the shares: Refunds, −24.",
		},
		{ why: "zero", value: 0, says: ["0%"], summary: "Zero: Refunds." },
	])(
		"names a part with $why in a row under the bar and in its summary, and draws no segment for it",
		({ value, says, summary }) => {
			const scene = chart([...REASONS, { label: "Refunds", value }], sized(640, 240));
			expect(shares(scene).filter((text) => !text.includes("·"))).toEqual(says);
			expect(of(scene, "bar", "rect").map((bar) => bar.key)).not.toContain("Refunds");
			expect(scene.summary).toContain(summary);
			expect(scene.left).toEqual([{ key: "Refunds", label: "Refunds" }]);
		},
	);

	it("labels a pointer's share as of the parts with a value when a part has none", () => {
		const scene = chart([...REASONS, { label: "Refunds", value: null }], sized(640, 240));
		expect(stopsOf(scene)[0]?.items[1]).toMatchObject({
			key: "share",
			label: "Share of those with a value",
			value: "46%",
		});
		expect(stopsOf(chart(REASONS))[0]?.items[1]?.label).toBe("Share of total");
	});

	it("labels a pointer's share as of the parts above zero when a part is below zero: Kept 30, Paused 10, Refunded −20", () => {
		const scene = chart(
			[
				{ label: "Kept", value: 30 },
				{ label: "Paused", value: 10 },
				{ label: "Refunded", value: -20 },
			],
			sized(640, 240),
		);
		expect(stopsOf(scene)[0]?.items[1]).toMatchObject({
			key: "share",
			label: "Share of those above zero",
			value: "75%",
		});
		expect(scene.summary).toContain("Below zero, not in the shares: Refunded, −20.");
		expect(texts(scene, "value")).not.toContain("Total 20");
	});

	it("says in the line for rows it has no room for which parts have no value or are below zero, by why, and that the shares leave out those with no value", () => {
		const rows = [
			{ label: "Email", value: 412 },
			{ label: "Chat", value: 389 },
			{ label: "Phone", value: null },
			{ label: "Fax", value: null },
			{ label: "Adjustments", value: -24 },
		];
		const scene = partsChart(rows, { measure: cancels }, sized(640, 92));
		expect(texts(scene, "more")).toEqual([
			`No value, not in the shares: ${apart("Phone")}, ${apart("Fax")}. Below zero: ${apart("Adjustments")}`,
		]);
	});

	it("keys a part on the line for rows it has no room for by its own key, so two of one label stay two", () => {
		const says = { measure: cancels, percent: percentText("en-US"), words: ENGLISH };
		const rows = (["a", "b"] as const).map((key) =>
			wordsOf({ unseen: { part: { label: "Phone", key, value: null }, why: "none" } }, says, true),
		);
		expect(leftThings(rows).map((thing) => thing.key)).toEqual(["a", "b"]);
	});

	it("carries every part with no segment in its reader table, after the segments, with its value and why", () => {
		const scene = chart(
			[
				...REASONS,
				{ label: "Refunds", value: -24 },
				{ label: "Unknown", value: null },
				{ label: "Spam", value: 0 },
			],
			sized(640, 300),
		);
		expect(scene.hover?.columns).toEqual([
			{ key: "value", label: "Cancellations" },
			{ key: "share", label: "Share of those above zero" },
		]);
		expect(scene.hover?.unseen).toEqual([
			{
				key: "Refunds",
				title: "Refunds",
				items: [
					{ key: "value", value: "−24" },
					{ key: "share", value: "below zero, not drawn" },
				],
			},
			{
				key: "Unknown",
				title: "Unknown",
				items: [{ key: "share", value: "no value, not in the shares" }],
			},
			{
				key: "Spam",
				title: "Spam",
				items: [
					{ key: "value", value: "0" },
					{ key: "share", value: "0%" },
				],
			},
		]);
	});

	it.each([
		{ name: "only a part with no value", rows: [{ label: "Unreported", value: null }] },
		{
			name: "no part above zero",
			rows: [
				{ label: "Unreported", value: null },
				{ label: "Refunds", value: -24 },
				{ label: "Bugs", value: 0 },
			],
		},
	])(
		"with $name, names each in a row with why it has no segment, and gives no share",
		({ rows }) => {
			const scene = chart(rows, sized(640, 280));
			expect(texts(scene, "name")).toEqual(rows.map((row) => row.label));
			expect(of(scene, "bar", "rect")).toEqual([]);
			expect(shares(scene).filter((text) => text.endsWith("%"))).toEqual([]);
		},
	);

	it.each([
		{
			name: "a part named by the host's word for it",
			first: { label: "Sonstige", value: 900 },
			last: true,
		},
		{
			name: "a part the host flags as Other",
			first: { label: "Rest", value: 900, other: true },
			last: true,
		},
		{
			name: "no part the host flags as not, whatever its name",
			first: { label: "Sonstige", value: 900, other: false },
			last: false,
		},
	])("takes as Other $name", ({ first, last }) => {
		const rows: PartRow[] = [first, { label: "Price", value: 500 }, { label: "Bugs", value: 100 }];
		const words = { ...ENGLISH, other: "Sonstige" };
		const scene = partsChart(rows, { measure: cancels }, { ...sized(640, 160), words });
		expect(of(scene, "bar", "rect").at(-1)?.key === first.label).toBe(last);
	});

	it("sets a host's Other name apart from how many more it took, so a name read right to left keeps the count after it", () => {
		const other = "\u0623\u062E\u0631\u0649";
		const rows: PartRow[] = [
			...Array.from({ length: 9 }, (_v, i) => ({
				label: `Reason ${String(i + 1)}`,
				value: 900 - i * 90,
			})),
			{ label: other, value: 50, other: true },
		];
		const scene = chart(rows, sized(640, 160));
		expect(texts(scene, "name")).toContain(`${apart(other)} +3`);
	});

	it("falls back to a row for every part under the bar in a narrow box", () => {
		const scene = chart(REASONS, sized(240, 210));
		expect(texts(scene, "name")).toEqual(REASONS.map((part) => part.label));
		expect(of(scene, "leader", "path")).toEqual([]);
	});

	it("draws nothing of a measure whose values do not add up, and says so on screen", () => {
		const rate = measure("Churn", { percent: true });
		const scene = partsChart(REASONS, { title: "Churn", measure: rate }, env);
		expect(of(scene, "bar", "rect")).toEqual([]);
		expect(texts(scene, "more")).toEqual(["These values do not add up to a whole"]);
		expect(scene.summary).toBe(
			"Parts of Churn, 5 parts. Its values do not add up to a whole, so no part is drawn.",
		);
	});

	it("says on screen that it was given no rows", () => {
		const scene = partsChart([], { title: "Why they left", measure: cancels }, env);
		expect(scene.nodes.map((node) => node.part)).toEqual(["header", "more"]);
		expect(texts(scene, "more")).toEqual(["No rows"]);
	});

	it("draws the host's own words", () => {
		const words = {
			...ENGLISH,
			other: "Autre",
			holds: (count: number) => `Autre ×${String(count)}`,
		};
		const scene = partsChart(SOURCES, { measure: cancels }, { ...env, words });
		expect(stopsOf(scene).at(-1)?.title).toBe("Autre ×3");
	});

	it.each([
		{ field: "sort", options: { measure: cancels, sort: "change" }, rows: REASONS },
		{ field: "options.colour", options: { measure: cancels, colour: "red" }, rows: REASONS },
		...[1.5, -1, 6, "1"].map((slot) => ({
			field: "rows[0].slot: Expected a whole number from 0 to 5",
			options: { measure: cancels },
			rows: [{ label: "A", value: 1, slot }],
		})),
		{
			field: "rows[1].value",
			options: { measure: cancels },
			rows: [
				{ label: "A", value: 1 },
				{ label: "B", value: "lots" },
			],
		},
		{
			field: 'rows[1].key: Expected a key no other part has; rows[0] has "A".',
			options: { measure: cancels },
			rows: [
				{ label: "A", value: 1 },
				{ label: "A", value: 2 },
			],
		},
	])("refuses $field", ({ field, options, rows }) => {
		// A JavaScript caller can send what the types do not allow: the chart names the field.
		const call = () => partsChart(rows as never, options as never, env);
		expect(call).toThrow(ChartInputError);
		expect(call).toThrow(field);
	});
});
