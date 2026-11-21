import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { TileResult } from "@derive-to/dashboards-core";
import { describe, expect, it } from "vitest";
import { EVERY_DATE, sharedSpan } from "../src/dates-shown";
import { lastBucketOpen } from "../src/series";

/** A weekly answer whose last row is the week of Nov 16, as the server names its buckets. */
const weekly = (partial?: "start" | "end" | "both") => ({
	columns: [
		{
			id: "t",
			role: "time" as const,
			label: "Week",
			type: "time" as const,
			grain: "week" as const,
		},
	],
	rows: [["2026-11-09"], ["2026-11-16"]],
	time: {
		grain: "week" as const,
		buckets: [
			{ label: "2026-11-09", from: "2026-11-09T00:00:00Z", to: "2026-11-16T00:00:00Z" },
			{
				label: "2026-11-16",
				from: "2026-11-16T00:00:00Z",
				to: "2026-11-23T00:00:00Z",
				...(partial === undefined ? {} : { partial }),
			},
		],
	},
});

describe("the last time bucket", () => {
	it("is running when the server says the range ends inside it, and done when it does not", () => {
		expect(lastBucketOpen(weekly("end"))).toBe(true);
		expect(lastBucketOpen(weekly("both"))).toBe(true);
		expect(lastBucketOpen(weekly())).toBe(false);
		// A range that only starts inside it has reached its end: its value will not grow.
		expect(lastBucketOpen(weekly("start"))).toBe(false);
	});

	it("is read from the last row's own bucket, not the last bucket of the range", () => {
		const { rows, ...rest } = weekly("end");
		expect(lastBucketOpen({ ...rest, rows: rows.slice(0, 1) })).toBe(false);
	});

	it("is never running without a time bucket, or when the server names none", () => {
		const byStatus = {
			columns: [{ id: "d1", role: "dimension" as const, label: "Status", type: "string" as const }],
			rows: [["done"]],
		};
		expect(lastBucketOpen(byStatus)).toBe(false);
		const { time: _time, ...unnamed } = weekly("end");
		expect(lastBucketOpen(unnamed)).toBe(false);
	});
});

/** A tile answer over a range, as far as `sharedSpan` reads it. */
const over = (from: string, to: string) =>
	// SAFETY: sharedSpan reads only the receipt's range; the rest of an answer is not needed.
	({
		widgetId: "w",
		rows: [],
		columns: [],
		receipt: { range: { from, to } },
	}) as unknown as TileResult;

/** A tile answer that reads every date. */
// SAFETY: sharedSpan reads only the receipt's range; the rest of an answer is not needed.
const lifetime = { widgetId: "w", rows: [], columns: [], receipt: {} } as unknown as TileResult;

describe("the span a dashboard says once", () => {
	it("is the span most tiles cover", () => {
		const results = new Map([
			["a", over("2026-10-18", "2026-11-16")],
			["b", over("2026-10-18", "2026-11-16")],
			["c", over("2026-06-01", "2026-11-16")],
		]);
		expect(sharedSpan(results)).toBe("2026-10-18|2026-11-16");
	});

	it("is none when the tiles disagree", () => {
		expect(
			sharedSpan(
				new Map([
					["a", over("2026-10-18", "2026-11-16")],
					["b", over("2026-06-01", "2026-11-16")],
				]),
			),
		).toBeUndefined();
	});

	it("is a lone tile's span: it is every tile there is", () => {
		expect(sharedSpan(new Map([["a", over("2026-10-18", "2026-11-16")]]))).toBe(
			"2026-10-18|2026-11-16",
		);
	});

	it("is every date when most tiles read every date: two of five tiles do not speak for the dashboard", () => {
		const results = new Map([
			["a", over("2026-10-18", "2026-11-16")],
			["b", over("2026-10-18", "2026-11-16")],
			["c", lifetime],
			["d", lifetime],
			["e", lifetime],
		]);
		expect(sharedSpan(results)).toBe(EVERY_DATE);
	});

	it("does not count a tile that read nothing: one refused, or one the viewer may not see", () => {
		const results = new Map([
			["a", over("2026-10-18", "2026-11-16")],
			["b", { ...lifetime, unreadable: true as const }],
			["c", { widgetId: "w", error: { code: "FORBIDDEN", message: "No." } } as TileResult],
		]);
		expect(sharedSpan(results)).toBe("2026-10-18|2026-11-16");
	});
});

// Tests run from the package folder, where the stylesheet sits.
const theme = readFileSync(join(process.cwd(), "theme.css"), "utf8");

/** A block's `--dd-*` colors by name. */
const tokens = (block: string) =>
	new Map([...block.matchAll(/--dd-([a-z0-9-]+):\s*(#[0-9a-f]{6});/gu)].map((m) => [m[1], m[2]]));

const luminance = (hex: string) => {
	const [r, g, b] = [1, 3, 5].map((i) => {
		const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
		return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
	});
	return 0.2126 * Number(r) + 0.7152 * Number(g) + 0.0722 * Number(b);
};

const contrast = (a: string, b: string) => {
	const [hi, lo] = [luminance(a), luminance(b)].toSorted((x, y) => y - x);
	return (Number(hi) + 0.05) / (Number(lo) + 0.05);
};

type Tokens = ReadonlyMap<string | undefined, string | undefined>;

/** Each of the six series against the surface, as a contrast ratio. */
const seriesOn = (series: Tokens, base: Tokens) =>
	[1, 2, 3, 4, 5, 6].map((i) =>
		contrast(String(series.get(`series-${String(i)}`)), String(base.get("surface"))),
	);

describe("the theme's colors", () => {
	const light = tokens(theme.slice(theme.indexOf(":root {"), theme.indexOf("@media")));
	const darkAt = theme.indexOf(':root[data-theme="dark"],');
	const dark = tokens(theme.slice(darkAt, theme.indexOf("}", darkAt)));

	// No series colour is used for text: each is a mark, and holds a mark's 3:1.
	it("keeps all six series visible on each surface, at a mark's 3:1", () => {
		const start = theme.indexOf(":root {", theme.indexOf(".dd-chart-legend"));
		const lightSeries = tokens(theme.slice(start, theme.indexOf("}", start)));
		for (const ratios of [seriesOn(lightSeries, light), seriesOn(dark, dark)]) {
			expect(ratios).toHaveLength(6);
			expect(Math.min(...ratios)).toBeGreaterThanOrEqual(3);
		}
	});

	it.each([
		["light", light],
		["dark", dark],
	])("read on their surfaces in %s: text 4.5:1, accents and warnings 3:1", (_mode, colors) => {
		expect([...colors.keys()]).toEqual(
			expect.arrayContaining(["ink", "muted", "surface", "bg", "accent", "danger", "good", "warn"]),
		);
		const on = (fg: string, bg: string) => contrast(String(colors.get(fg)), String(colors.get(bg)));
		const low = [
			["ink", "surface", 4.5],
			["muted", "surface", 4.5],
			["ink", "bg", 4.5],
			["muted", "bg", 4.5],
			["accent", "surface", 3],
			// A change for the better or the worse is text in these colours.
			["danger", "surface", 4.5],
			["good", "surface", 4.5],
			["warn", "surface", 3],
		]
			.map(([fg, bg, least]) => ({
				fg,
				bg,
				ratio: on(String(fg), String(bg)),
				least: Number(least),
			}))
			.filter((pair) => pair.ratio < pair.least);
		expect(low).toEqual([]);
	});
});
