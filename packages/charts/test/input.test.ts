import { describe, expect, it } from "vitest";
import {
	barChart,
	ChartInputError,
	flowChart,
	gridChart,
	lineChart,
	measure,
	partsChart,
	renderSvg,
	stackChart,
	stackOf,
	swarmChart,
	timeBuckets,
	treemapChart,
} from "../src/index";
import { env, first, table } from "./helpers";

const given = table([[1, 2, 3]]);
const series = first(given.series);
const amount = measure("Count");
// Vitest types its asymmetric matcher as any; toThrow reads the exception name and field.
const invalid = (field: string): Pick<ChartInputError, "field" | "name"> =>
	expect.objectContaining({ name: "ChartInputError", field }) as Pick<
		ChartInputError,
		"field" | "name"
	>;

describe("standalone chart input", () => {
	it("identifies values past the last time bucket", () => {
		const extra = { ...series, values: [1, 2, 3, 4] };
		expect(() => lineChart({ ...given, series: [extra] }, {}, env)).toThrow(
			invalid("series[0].values"),
		);
	});
	it("identifies a reversed time axis before producing a summary", () => {
		const x = { ...given.x, buckets: given.x.buckets.toReversed() };
		expect(() => lineChart({ ...given, x }, {}, env)).toThrow(invalid("x.buckets[1]"));
	});
	it("identifies a time grid with a missing column at wide and narrow sizes", () => {
		const data = { rows: [{ label: "A" }], columns: [{ label: "day" }], values: [[3]] };
		for (const width of [2, 800])
			expect(() => gridChart(data, { time: given.x, measure: amount }, { ...env, width })).toThrow(
				invalid("columns"),
			);
	});
	it("identifies an unknown grain in a request for time buckets", () => {
		// @ts-expect-error The runtime entry point checks JavaScript too.
		expect(() => timeBuckets("2026-01-01", { count: 2, grain: "daily" })).toThrow(invalid("grain"));
	});
	it("identifies a value that is not finite and a series shorter than its buckets", () => {
		const rows = [{ label: "a", value: Number.POSITIVE_INFINITY }];
		expect(() => barChart(rows, { measure: amount }, env)).toThrow(invalid("rows[0].value"));
		const short = { ...series, values: [1, 2] };
		expect(() => lineChart({ ...given, series: [short] }, {}, env)).toThrow(
			invalid("series[0].values"),
		);
	});
	it("writes a currency code in any case and identifies one that is not a currency", () => {
		expect(measure("M", { currency: "usd" }).text(1234.5)).toBe("$1,234.50");
		for (const currency of ["DOLLARS", "US", "$", "XQQ"])
			expect(() => measure("M", { currency })).toThrow(invalid("currency"));
	});
	it("names a chart refusal by one code", () => {
		const rows = [{ label: "a", value: Number.NaN }];
		expect(() => barChart(rows, { measure: amount }, { ...env, width: 0 })).toThrow(
			expect.objectContaining({ code: "CHART_INPUT", field: "env.width" }) as Error,
		);
	});
	it("identifies a second series with a key another has", () => {
		const again = { ...series, label: "Again" };
		expect(() => lineChart({ ...given, series: [series, again] }, {}, env)).toThrow(
			invalid("series[1].key"),
		);
	});
	it("writes decimal text from a driver with every digit", () => {
		const money = measure("Revenue", { currency: "USD" });
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- what a driver sends for a numeric
		const value = "12345678901234567.89" as unknown as number;
		const scene = barChart([{ label: "Pro", value }], { measure: money }, env);
		expect(renderSvg(scene)).toContain("$12,345,678,901,234,567.89");
		const made = timeBuckets("2026-01-01", {
			grain: "month",
			count: 2,
			rows: [{ month: "2026-01-01", signups: "31900.50" }],
			at: "month",
			series: { signups: amount },
		});
		expect(made.series).toEqual([
			expect.objectContaining({ values: [31_900.5, null], texts: ["31,900.50", undefined] }),
		]);
	});
	it("identifies a locale that is not one", () => {
		expect(() => measure("M", { locale: "xx-INVALID-zz" })).toThrow(invalid("locale"));
	});
	it("places a host's own dated rows in their buckets", () => {
		const rows = [
			{ month: "2026-02-01", signups: 455 },
			{ month: new Date(Date.UTC(2026, 0, 1)), signups: 412 },
		];
		const how = { grain: "month", count: 3 } as const;
		const made = timeBuckets("2026-01-01", {
			...how,
			rows,
			at: "month",
			series: { signups: amount },
		});
		expect(made.x).toEqual(timeBuckets("2026-01-01", how));
		expect(made.series).toEqual([
			{ key: "signups", label: "Count", measure: amount, values: [412, 455, null] },
		]);
		const outside = [{ month: "2027-01-01", signups: 1 }];
		const twice = [...rows, { month: "2026-01-15", signups: 1 }];
		for (const [sent, field] of [
			[outside, "rows[0].month"],
			[twice, "rows[2].month"],
		] as const)
			expect(() =>
				timeBuckets("2026-01-01", {
					...how,
					rows: sent,
					at: "month",
					series: { signups: amount },
				}),
			).toThrow(invalid(field));
	});
});

/** What a call refused: the path and the words; "drew" when it drew. */
function refusal(call: () => unknown): [string, string] | "drew" {
	try {
		call();
	} catch (error) {
		return error instanceof ChartInputError ? [error.field, error.message] : [String(error), ""];
	}
	return "drew";
}

/** Input is typed by what a caller means to send; these send what a JS caller can send. */
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the point: input the types forbid
const loosely = (sent: unknown): never => sent as never;

const links = [{ from: "a", to: "b", value: 3 }];
const parts = [{ label: "New" }];

describe("a data key the five newer kinds do not take", () => {
	it.each([
		[
			"a flow's nodes misspelt",
			() => flowChart(loosely({ links, node: [] }), { measure: amount }, env),
			"node",
			'Did you mean "nodes"?',
		],
		[
			"a node's name for its label",
			() =>
				flowChart(loosely({ links, nodes: [{ key: "b", name: "Bee" }] }), { measure: amount }, env),
			"nodes[0].name",
			"The keys here are key, label, tone.",
		],
		[
			"a link's weight for its value",
			() =>
				flowChart(
					loosely({ links: [{ from: "a", to: "b", weight: 3 }] }),
					{ measure: amount },
					env,
				),
			"links[0].weight",
			"The keys here are from, to, value.",
		],
		[
			"a part's colour",
			() =>
				partsChart(
					loosely([{ label: "A", value: 1, colour: "#123456" }]),
					{ measure: amount },
					env,
				),
			"rows[0].colour",
			'Did you mean "color"?',
		],
		[
			"a cell's value misspelt",
			() => treemapChart(loosely([{ label: "A", valeu: 1 }]), { measure: amount }, env),
			"rows[0].valeu",
			'Did you mean "value"?',
		],
		[
			"a stack's texts misspelt",
			() =>
				stackChart(
					loosely({ rows: [{ label: "r" }], parts, values: [[1]], text: [] }),
					{ measure: amount },
					env,
				),
			"text",
			'Did you mean "texts"?',
		],
		[
			"a value on a stack's row",
			() =>
				stackChart(
					loosely({ rows: [{ label: "r", value: 1 }], parts, values: [[1]] }),
					{ measure: amount },
					env,
				),
			"rows[0].value",
			"The keys here are label, key, other.",
		],
		[
			"a stack's part with a tone",
			() =>
				stackChart(
					loosely({
						rows: [{ label: "r" }],
						parts: [{ label: "New", tone: "good" }],
						values: [[1]],
					}),
					{ measure: amount },
					env,
				),
			"parts[0].tone",
			"The keys here are label, key, slot, color, other.",
		],
		[
			"a long row's count for its value",
			() => stackOf(loosely([{ row: "r", part: "p", count: 1 }])),
			"rows[0].count",
			"The keys here are row, part, value, text.",
		],
		[
			"a point's groups for its group",
			() => swarmChart(loosely([{ label: "A", value: 1, groups: "g" }]), { measure: amount }, env),
			"points[0].groups",
			'Did you mean "group"?',
		],
	])("is refused at its path, with the key it likely meant: %s", (_what, call, field, said) => {
		expect(refusal(call)).toEqual([field, expect.stringContaining(said)]);
	});

	it("is drawn past by the older kinds, as it always was", () => {
		expect(
			refusal(() =>
				barChart(loosely([{ label: "A", value: 1, colour: "red" }]), { measure: amount }, env),
			),
		).toBe("drew");
	});
});

describe("a wrong shape, refused with the fix", () => {
	it.each([
		[
			"long rows given to a stack",
			() => stackChart(loosely([{ row: "r", part: "p", value: 1 }]), { measure: amount }, env),
			"data",
			"Expected an object { rows, parts, values }. For long rows of a row, a part and a value each, as a query returns them, make it with stackOf(rows).",
		],
		[
			"a list of links given to a flow",
			() => flowChart(loosely(links), { measure: amount }, env),
			"data",
			"Expected an object { links, nodes? }. For a list of links, pass { links }.",
		],
		[
			"a number for a label",
			() => partsChart(loosely([{ label: 2024, value: 1 }]), { measure: amount }, env),
			"rows[0].label",
			"Expected text. Convert a number with String() before drawing.",
		],
		[
			"no label, as a query's NULL group gives",
			() => partsChart(loosely([{ label: null, value: 1 }]), { measure: amount }, env),
			"rows[0].label",
			'Expected text, not null. Give the group a name, for example with ?? "None".',
		],
		[
			"no group for a point, as a query's NULL group gives",
			() => swarmChart(loosely([{ label: "a", value: 1, group: null }]), { measure: amount }, env),
			"points[0].group",
			'Expected text, not null. Give the group a name, for example with ?? "None".',
		],
		[
			"a number for a node's end",
			() => flowChart(loosely({ links: [{ from: 1, to: 2, value: 3 }] }), { measure: amount }, env),
			"links[0].from",
			"Expected text. Convert a number with String() before drawing.",
		],
		[
			"a number for a long row's row",
			() => stackOf(loosely([{ row: 2024, part: "p", value: 1 }])),
			"rows[0].row",
			"Expected text. Convert a number with String() before drawing.",
		],
		[
			"no measure for the text",
			() => barChart([], { measure: amount }, loosely({ width: 100, height: 100 })),
			"env.measure",
			"Expected a function that measures text, such as tableMeasure.",
		],
		[
			"no measure for the values",
			() => barChart([], loosely({}), env),
			"measure",
			'Expected a measure, such as measure("Sessions").',
		],
	])("names the shape it wants: %s", (_what, call, field, said) => {
		expect(refusal(call)).toEqual([field, `${field}: ${said}`]);
	});
});
