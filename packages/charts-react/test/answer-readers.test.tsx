import {
	ChartInputError,
	flowChart,
	partsChart,
	type Scene,
	stackChart,
	swarmChart,
	tableMeasure,
} from "@derive-to/dashboards-charts";
import type { ResultColumn } from "@derive-to/dashboards-core";
import { ENGLISH, seriesSlots } from "@derive-to/dashboards-react";
import { describe, expect, it } from "vitest";
import {
	type AnswerOf,
	answerFlow,
	answerRows,
	answerStack,
	answerSwarm,
	measureOf,
	type RowAt,
} from "../src/index";
import { answer, DONE, PRIORITY, STATUS, TASKS } from "./answer-parts";
import { byStatus } from "./answers";

// What a host's own renderer reads of a tile's answer to draw a stack, a flow or a swarm: the
// kind's data, named and keyed as the tiles name and key them, its measure from the column, the
// way back from any mark to the row a drill opens, and one colour for a value of a field in a
// parts chart and in a stack. What is no answer, no column, or an answer of another shape is
// refused with the charts' own typed error.

const env = { width: 560, height: 260, measure: tableMeasure };
const format = { locale: "en-US", messages: ENGLISH };

const dimension = (id: string, label: string): ResultColumn => ({
	id,
	role: "dimension",
	label,
	type: "string",
	member: `cancel.${id}`,
});
const PLAN = dimension("plan", "Plan");
const REASON = dimension("reason", "Reason");
const FROM = dimension("from", "From");
const TO = dimension("to", "To");
const ACCOUNT = dimension("account", "Account");
const CANCELS: ResultColumn = {
	id: "m1",
	role: "measure",
	label: "Cancellations",
	type: "int",
	additive: true,
};
const SCORE: ResultColumn = {
	id: "m2",
	role: "measure",
	label: "Health score",
	type: "int",
	additive: false,
};
const MRR: ResultColumn = {
	id: "m3",
	role: "measure",
	label: "MRR",
	type: "decimal",
	unit: "USD",
	additive: true,
};

/** Cancellations by reason. */
const reasons = answer(
	[REASON, CANCELS],
	[
		["Price", 40],
		["Bugs", 25],
		["Support", 12],
	],
);

/** Cancellations by plan and reason: Growth has no Price row, and a limit folded the rest into Other. */
const reasonsByPlan = answer(
	[PLAN, REASON, CANCELS],
	[
		["Starter", "Bugs", 9],
		["Starter", "Price", 30],
		["Growth", "Support", 7],
		["Growth", "Bugs", 16],
		["Growth", { mark: "other" }, 4],
		[{ mark: "all" }, { mark: "all" }, 66],
	],
);

/** Sessions from one stage to the next: kept is reached in one row and left in another. */
const moves = answer(
	[FROM, TO, CANCELS],
	[
		["started", "kept", 1300],
		["started", "left", 2700],
		["kept", "discount", 700],
	],
);

/** Health by account and plan, with each account's MRR; one account has none. */
const health = answer(
	[ACCOUNT, PLAN, SCORE, MRR],
	[
		["Amber Labs", "Pro", 92, { t: "decimal", v: "4800" }],
		["Birch Works", "Pro", 71, { t: "decimal", v: "2100" }],
		["Delta Studio", "Starter", 18, { t: "decimal", v: "180" }],
		["Ember Health", "Starter", 55, null],
	],
);

const CANCEL_MEASURE = measureOf(CANCELS, format);

/** A scene's stops: none for a scene a pointer finds nothing in. */
const stopsOf = (scene: Scene) => scene.hover?.stops ?? [];

/** The rows an answer was read as, or none. */
const rowsOf = (parts: ReturnType<typeof answerRows>) => parts?.rows ?? [];

/** Each part's colour in a parts chart: a stop a part, its colour its value's. */
const partPaints = (scene: Scene) =>
	new Map((scene.hover?.stops ?? []).map((stop) => [stop.title, stop.items[0]?.color]));

/** Each part's colour in a stack: an item a part, in every row. */
const stackPaints = (scene: Scene) =>
	new Map(
		(scene.hover?.stops ?? []).flatMap((stop) =>
			stop.items.map((item) => [item.label, item.color]),
		),
	);

/** A swarm's options for an answer read: its measures, and the points in focus. */
const swarmOptions = (swarm: ReturnType<typeof answerSwarm>, focus: readonly string[]) => ({
	measure: swarm.measure,
	...(swarm.size === undefined ? {} : { size: swarm.size }),
	focus,
});

/** The keys of the points some rows of the answer are, for `focus`. */
const keysAt = (swarm: ReturnType<typeof answerSwarm>, rows: readonly number[]) =>
	rows.flatMap((row) => swarm.keyAt(row) ?? []);

/** Each stop of a scene, by title, with the answer's rows behind its items (or behind it alone). */
function opened(scene: Scene, rowAt: RowAt) {
	const stops = scene.hover?.stops ?? [];
	return stops.map((stop) => [
		stop.title,
		rowAt(stop),
		...stop.items.map((item) => [item.label, rowAt(stop, item)]),
	]);
}

describe("a stack read from an answer", () => {
	it("is rows by the first field and parts by the second, Other last, a missing pair missing", () => {
		const { data, measure } = answerStack({ answer: reasonsByPlan, ...format });
		expect(data.rows).toEqual([
			{ key: '"Starter"', label: "Starter" },
			{ key: '"Growth"', label: "Growth" },
		]);
		expect(data.parts.map((part) => [part.label, part.other])).toEqual([
			["Bugs", undefined],
			["Price", undefined],
			["Support", undefined],
			["Other", true],
		]);
		expect(data.values).toEqual([
			[9, 30, null, null],
			[16, null, 7, 4],
		]);
		expect(measure.label).toBe("Cancellations");
	});

	it("leads from each segment back to its row, and from a whole bar to none", () => {
		const stack = answerStack({ answer: reasonsByPlan, ...format });
		const scene = stackChart(stack.data, { measure: stack.measure }, env);
		expect(opened(scene, stack.rowAt)).toEqual([
			["Starter", undefined, ["Bugs", 0], ["Price", 1]],
			["Growth", undefined, ["Bugs", 3], ["Support", 2], ["Other", 4]],
		]);
	});

	it("takes a rate as a measure that does not add up, so it is drawn side by side", () => {
		const rates = answer(
			[STATUS, PRIORITY, DONE],
			[
				["open", "high", 0.25],
				["done", "high", 1],
			],
		);
		expect(answerStack({ answer: rates, ...format }).measure.additive).toBe(false);
	});
});

describe("one colour for a value of a field", () => {
	it("gives a reason the same palette place as a part of a stack and as a part of a whole", () => {
		const slots = seriesSlots();
		const parts = answerRows({ answer: reasons, slots, ...format });
		const stack = answerStack({ answer: reasonsByPlan, slots, ...format });
		const ofParts = new Map(parts?.rows.map((row) => [row.label, row.slot]));
		const ofStack = new Map(stack.data.parts.map((part) => [part.label, part.slot]));
		expect([...ofStack]).toEqual([
			["Bugs", ofParts.get("Bugs")],
			["Price", ofParts.get("Price")],
			["Support", ofParts.get("Support")],
			["Other", undefined],
		]);
	});

	it("paints a reason in one colour in a parts chart and a stack drawn of one book", () => {
		const slots = seriesSlots();
		const parts = answerRows({ answer: reasons, slots, ...format });
		const stack = answerStack({ answer: reasonsByPlan, slots, ...format });
		const inParts = partPaints(partsChart(rowsOf(parts), { measure: CANCEL_MEASURE }, env));
		const inStack = stackPaints(stackChart(stack.data, { measure: stack.measure }, env));
		const reasonsNamed = ["Price", "Bugs", "Support"];
		expect(reasonsNamed.map((reason) => inStack.get(reason))).toEqual(
			reasonsNamed.map((reason) => inParts.get(reason)),
		);
		expect(new Set(reasonsNamed.map((reason) => inParts.get(reason))).size).toBe(3);
	});
});

describe("a flow read from an answer", () => {
	it("is a link a row, a node one value of either field, named as the tile names it", () => {
		const { data, measure } = answerFlow({ answer: moves, ...format });
		expect(data.nodes).toEqual([
			{ key: '"started"', label: "started" },
			{ key: '"kept"', label: "kept" },
			{ key: '"left"', label: "left" },
			{ key: '"discount"', label: "discount" },
		]);
		expect(data.links).toEqual([
			{ from: '"started"', to: '"kept"', value: 1300 },
			{ from: '"started"', to: '"left"', value: 2700 },
			{ from: '"kept"', to: '"discount"', value: 700 },
		]);
		expect(measure.label).toBe("Cancellations");
	});

	it("leads from each path back to its row, and from a node to none", () => {
		const flow = answerFlow({ answer: moves, ...format });
		const scene = flowChart(flow.data, { measure: flow.measure }, env);
		const paths = stopsOf(scene).map((stop) => [stop.title, flow.rowAt(stop)]);
		expect(paths).toEqual(
			expect.arrayContaining([
				["started", undefined],
				["kept", undefined],
				["started to kept", 0],
				["started to left", 1],
				["kept to discount", 2],
			]),
		);
	});
});

describe("a swarm read from an answer", () => {
	it("is a point a row, in its group, sized by the second value, keyed by its cell", () => {
		const { points, measure, size } = answerSwarm({ answer: health, ...format });
		expect(points).toEqual([
			{ key: '"Amber Labs"', label: "Amber Labs", value: 92, group: "Pro", size: "4800" },
			{ key: '"Birch Works"', label: "Birch Works", value: 71, group: "Pro", size: "2100" },
			{ key: '"Delta Studio"', label: "Delta Studio", value: 18, group: "Starter", size: "180" },
			{ key: '"Ember Health"', label: "Ember Health", value: 55, group: "Starter", size: null },
		]);
		expect([measure.label, size?.label]).toEqual(["Health score", "MRR"]);
	});

	it("leads from each dot back to its row, a point in focus by its row", () => {
		const swarm = answerSwarm({ answer: health, ...format });
		const delta = health.rows.findIndex((row) => row[0] === "Delta Studio");
		const scene = swarmChart(swarm.points, swarmOptions(swarm, keysAt(swarm, [delta])), env);
		const dots = stopsOf(scene).map((stop) => [stop.title, swarm.rowAt(stop)]);
		expect(dots.toSorted((a, b) => Number(a[1]) - Number(b[1]))).toEqual([
			["Amber Labs", 0],
			["Birch Works", 1],
			["Delta Studio", 2],
			["Ember Health", 3],
		]);
		expect(scene.summary).toContain("Delta Studio");
	});

	it("reads one field and one value as ungrouped points with no size", () => {
		const one = answer(
			[ACCOUNT, SCORE],
			[
				["Amber Labs", 92],
				["Birch Works", 71],
			],
		);
		expect(answerSwarm({ answer: one, ...format })).toMatchObject({
			points: [
				{ key: '"Amber Labs"', label: "Amber Labs", value: 92 },
				{ key: '"Birch Works"', label: "Birch Works", value: 71 },
			],
		});
	});
});

/** What a host passes that its types would refuse, as plain JavaScript passes it: no answer. */
const hostileOf = (value: unknown) => value as AnswerOf;
/** An answer a host passes that its types would refuse, as plain JavaScript passes it. */
const hostile = (value: unknown) => value as AnswerOf["answer"];
/** A column a host passes that its types would refuse, as plain JavaScript passes it. */
const hostileColumn = (value: unknown) => value as ResultColumn;

/** What a call refuses with: its error's name, field and message; none when it does not throw. */
function refusal(call: () => unknown) {
	try {
		call();
		return ["drew"];
	} catch (error) {
		return error instanceof ChartInputError
			? [error.name, error.field, error.message]
			: [String(error)];
	}
}

describe("what is no answer, no column, or an answer of another shape", () => {
	it.each([
		[
			"no answer",
			() => answerRows(hostileOf(format)),
			"answer",
			"answer: Expected a tile's answer (a renderer's `answer`), with columns and rows; got undefined.",
		],
		[
			"rows that are no list",
			() => answerRows({ answer: hostile({ columns: [], rows: {} }), ...format }),
			"answer.rows",
			"answer.rows: Expected a list of rows; got an object.",
		],
		[
			"no column",
			() => measureOf(hostileColumn(byStatus.columns[2]), format),
			"column",
			"column: Expected a column of the answer (one of `answer.columns`); got undefined.",
		],
		[
			"a column with no label",
			() => measureOf(hostileColumn({ id: "m1", type: "int" }), format),
			"column",
			"column: Expected a column of the answer (one of `answer.columns`); got one with no label.",
		],
		[
			"a stack of one field",
			() => answerStack({ answer: byStatus, ...format }),
			"answer.columns",
			"answer.columns: Expected two fields to group by (the rows, then the parts) and one value; the answer has Status (dimension), Tasks (measure).",
		],
		[
			"a flow of no value",
			() => answerFlow({ answer: answer([FROM, TO], []), ...format }),
			"answer.columns",
			"answer.columns: Expected two fields to group by (where a path comes from, then where it goes) and one value; the answer has From (dimension), To (dimension).",
		],
		[
			"rows of no value",
			() => answerRows({ answer: answer([REASON], [["Price"]]), ...format }),
			"answer.columns",
			"answer.columns: Expected a field to group by (the categories), then any that split them, and a value; the answer has Reason (dimension).",
		],
		[
			"rows of no field to group by",
			() => answerRows({ answer: answer([CANCELS], [[3]]), ...format }),
			"answer.columns",
			"answer.columns: Expected a field to group by (the categories), then any that split them, and a value; the answer has Cancellations (measure).",
		],
		[
			"a stack with two rows for one row and part",
			() =>
				answerStack({
					answer: answer(
						[PLAN, REASON, CANCELS],
						[
							["Starter", "Price", 3],
							["Growth", "Price", 5],
							["Starter", "Price", 4],
						],
					),
					...format,
				}),
			"answer.rows[2]",
			'answer.rows[2]: Expected one row of the answer for each row and part; answer.rows[0] already gives "Starter" and "Price".',
		],
		[
			"a flow with two rows for one path",
			() =>
				answerFlow({
					answer: answer(
						[FROM, TO, CANCELS],
						[
							["trial", "paid", 10],
							["trial", "paid", 6],
						],
					),
					...format,
				}),
			"answer.rows[1]",
			'answer.rows[1]: Expected one row of the answer for each pair of nodes; answer.rows[0] already goes from "trial" to "paid".',
		],
		[
			"rows in a locale that is none",
			() => answerRows({ answer: reasons, ...format, locale: "en_US" }),
			"locale",
			'locale: Expected a locale such as en-US, not "en_US".',
		],
		[
			"a stack in a locale that is none",
			() => answerStack({ answer: reasonsByPlan, ...format, locale: "en_US" }),
			"locale",
			'locale: Expected a locale such as en-US, not "en_US".',
		],
		[
			"a flow in a locale that is none",
			() => answerFlow({ answer: moves, ...format, locale: "en_US" }),
			"locale",
			'locale: Expected a locale such as en-US, not "en_US".',
		],
		[
			"a swarm in a locale that is none",
			() => answerSwarm({ answer: health, ...format, locale: "en_US" }),
			"locale",
			'locale: Expected a locale such as en-US, not "en_US".',
		],
		[
			"a swarm of three fields",
			() => answerSwarm({ answer: answer([ACCOUNT, PLAN, REASON, SCORE], []), ...format }),
			"answer.columns",
			"answer.columns: Expected one or two fields to group by (the points, then their groups) and one or two values (where a point lies, then its size); the answer has Account (dimension), Plan (dimension), Reason (dimension), Health score (measure).",
		],
	])(
		"refuses %s with a ChartInputError that names what is missing and what there is",
		(_what, call, field, message) => {
			expect(refusal(call)).toEqual(["ChartInputError", field, message]);
		},
	);

	it("reads an answer of the right shape and no rows as a kind with nothing to draw", () => {
		expect(answerRows({ answer: answer([REASON, CANCELS], []), ...format }).rows).toEqual([]);
		const split = answerRows({ answer: answer([PLAN, REASON, CANCELS], []), ...format });
		expect([split.rows, split.measure.label]).toEqual([[], "Cancellations"]);
		const none = answerStack({ answer: answer([PLAN, REASON, CANCELS], []), ...format });
		expect([none.data.rows, none.data.parts]).toEqual([[], []]);
		expect(answerFlow({ answer: answer([FROM, TO, CANCELS], []), ...format }).data.links).toEqual(
			[],
		);
		expect(answerSwarm({ answer: answer([ACCOUNT, TASKS], []), ...format }).points).toEqual([]);
	});
});

describe("a decimal the answer gives as text, read by every reader", () => {
	const VOLUME: ResultColumn = {
		id: "m4",
		role: "measure",
		label: "Volume",
		type: "decimal",
		unit: "USD",
		additive: true,
	};
	// Past what a float holds: as floats the two add up to $12,345,678,901,234,568.
	const big = "12345678901234567.89";
	const small = { t: "decimal" as const, v: "0.12" };
	const total = "$12,345,678,901,234,568.01";

	it("keeps every digit of a parts chart's total, read as rows", () => {
		const read = answerRows({
			answer: answer(
				[ACCOUNT, VOLUME],
				[
					["Treasury", big],
					["Ops", small],
				],
			),
			...format,
		});
		expect(read.rows.map((row) => row.value)).toEqual([big, "0.12"]);
		expect(partsChart(read.rows, { measure: read.measure }, env).summary).toContain(
			`Total: ${total}`,
		);
	});

	it("keeps every digit of a split's parts summed, read as rows", () => {
		const split = answer(
			[ACCOUNT, PLAN, VOLUME],
			[
				["Treasury", "Pro", big],
				["Treasury", "Team", small],
			],
		);
		expect(answerRows({ answer: split, ...format }).rows.map((row) => row.value)).toEqual([
			"12345678901234568.01",
		]);
	});

	it("keeps every digit of a stack's row total", () => {
		const read = answerStack({
			answer: answer(
				[PLAN, ACCOUNT, VOLUME],
				[
					["Q4", "Treasury", big],
					["Q4", "Ops", small],
				],
			),
			...format,
		});
		const scene = stackChart(read.data, { measure: read.measure }, env);
		expect(stopsOf(scene)[0]?.note).toBe(`Total ${total}`);
	});

	it("keeps every digit of a flow's node", () => {
		const read = answerFlow({
			answer: answer(
				[FROM, TO, VOLUME],
				[
					["Treasury", "Pool", big],
					["Ops", "Pool", small],
				],
			),
			...format,
		});
		const scene = flowChart(read.data, { measure: read.measure }, env);
		const pool = stopsOf(scene).find((stop) => stop.title === "Pool");
		expect(pool?.items[0]?.value).toBe(total);
	});

	it("keeps every digit of a swarm's point", () => {
		const read = answerSwarm({
			answer: answer(
				[ACCOUNT, VOLUME],
				[
					["Treasury", big],
					["Ops", small],
				],
			),
			...format,
		});
		const scene = swarmChart(read.points, { measure: read.measure }, env);
		expect(scene.summary).toContain("Highest: Treasury, $12,345,678,901,234,567.89");
	});
});
