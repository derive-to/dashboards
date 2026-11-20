import {
	numberWriters,
	plainDecimal,
	type ResultCell,
	type ResultColumn,
} from "@derive-to/dashboards-core";
import { describe, expect, it } from "vitest";
import {
	LAW_VALUES,
	type NumberLawWriter,
	numberLaws,
	readBack,
	readFraction,
	signLaw,
} from "../../core/laws/numbers";
import { formatCell, formatTick } from "../src/format";
import { formatHeadline } from "../src/headline";

// The React kit writes every number (a table cell, a headline, a heatmap cell, a tooltip, live
// text, a reader table, an axis tick) by core's one writer. Here its writers are held to the laws
// every writer in the library is held to (`core/laws/numbers.ts`), and shown to write what core
// writes, so a tile and a chart drawn by the charts package never write one value two ways.

const EN = { locale: "en-US" };

const column = (shape: Partial<ResultColumn>): ResultColumn => ({
	id: "m",
	label: "M",
	role: "measure",
	type: "float",
	...shape,
});

const exactOf = (v: number): string => plainDecimal(v) ?? String(v);

const cellWriter = (
	name: string,
	shape: Partial<ResultColumn>,
	cell = (v: number): ResultCell => v,
): NumberLawWriter => ({
	name,
	write: (v) => formatCell(cell(v), column(shape), EN),
	read: readBack,
});

const decimal = (v: number): ResultCell => ({ t: "decimal", v: exactOf(v) });

numberLaws([
	cellWriter("a plain number", {}),
	cellWriter("money", { unit: "USD" }),
	cellWriter("a dinar", { unit: "KWD" }),
	cellWriter("an exact amount", { type: "decimal" }, decimal),
	cellWriter("exact money", { type: "decimal", unit: "USD" }, decimal),
	cellWriter("a number sent as text", {}, exactOf),
	cellWriter("a percent in points", { format: "percent" }),
	{
		...cellWriter("a percent as a fraction", { format: "percent", fraction: true }),
		read: readFraction,
	},
	{ name: "an axis tick", write: (v) => formatTick(v, column({}), "en-US"), read: readBack },
	{
		name: "a money tick",
		write: (v) => formatTick(v, column({ unit: "USD" }), "en-US"),
		read: readBack,
	},
	{
		name: "a headline",
		write: (v) => formatHeadline(decimal(v), column({ unit: "USD" }), EN),
		read: readBack,
	},
]);

describe("one sign", () => {
	const SHAPES: Partial<ResultColumn>[] = [
		{},
		{ unit: "USD" },
		{ type: "decimal", unit: "EUR" },
		{ format: "percent" },
		{ format: "percent", signed: true },
		{ format: "duration" },
	];
	signLaw((locale) =>
		SHAPES.flatMap((shape) => [
			(v: number) => formatCell(v, column(shape), { locale }),
			(v: number) => formatCell(decimal(v), column(shape), { locale }),
			(v: number) => formatTick(v, column(shape), locale),
			(v: number) => formatHeadline(decimal(v), column(shape), { locale }),
		]),
	);
});

describe("one writer", () => {
	const SHAPES: Partial<ResultColumn>[] = [
		{},
		{ unit: "USD" },
		{ unit: "JPY" },
		{ format: "percent" },
		{ format: "percent", fraction: true },
	];
	it.each(SHAPES)("writes a cell and a tick of %j as core's writer does", (shape) => {
		const core = numberWriters()("de-DE");
		for (const v of LAW_VALUES) {
			expect(formatCell(v, column(shape), { locale: "de-DE" })).toBe(core.text(v, shape));
			expect(formatTick(v, column(shape), "de-DE")).toBe(core.tick(v, shape));
		}
	});
});

describe("what the audits found", () => {
	it("writes 0.0049 and 0.0051 to the same figures, as numbers and as money", () => {
		const float = column({});
		expect([0.0049, 0.0051, 0.006].map((v) => formatCell(v, float, EN))).toEqual([
			"0.0049",
			"0.0051",
			"0.006",
		]);
		const usd = column({ type: "decimal", unit: "USD" });
		expect(["0.0049", "0.0051"].map((v) => formatCell({ t: "decimal", v }, usd, EN))).toEqual([
			"$0.0049",
			"$0.0051",
		]);
	});

	it("writes a heatmap's cells as its axis does: 0.003, 0.006, 0.009, 0.012", () => {
		const rate = column({});
		const cells = [0.003, 0.006, 0.009, 0.012];
		expect(cells.map((v) => formatCell(v, rate, EN))).toEqual(
			cells.map((v) => formatTick(v, rate, "en-US")),
		);
	});

	it("writes a money tick in its short form at any size from a millionth to a quintillion, never by a power of ten", () => {
		const usd = column({ unit: "USD" });
		for (let power = -6; power <= 18; power++)
			for (const v of [10 ** power, 1.5 * 10 ** power, -(10 ** power)]) {
				const text = formatTick(v, usd, "en-US");
				expect(text, `${v}`).not.toMatch(/E/u);
				expect(Math.abs(readBack(text) - v), `${v} written ${text}`).toBeLessThanOrEqual(
					0.005 * Math.abs(v),
				);
			}
		expect([5e15, 1.5e16].map((v) => formatTick(v, usd, "en-US"))).toEqual(["$5000T", "$15,000T"]);
	});
});
