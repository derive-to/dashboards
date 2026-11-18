import { describe, expect, it } from "vitest";
import { type Model, validateModel } from "../src/index";

/** A small valid model with one more measure, as loose data: a case may break it. */
const issuesOf = (measure: Record<string, unknown>) =>
	validateModel({
		version: 1,
		tenant: { keys: ["org"] },
		sources: {
			task: {
				table: "task",
				in: "main",
				key: ["id"],
				tenant: { columns: { org: "org_id" } },
				policy: "all",
				measures: { count: { kind: "count", merge: "sum" }, m: measure },
				dimensions: {},
			},
		},
		// The cases below are measures the types refuse; the check must refuse them from JSON too.
	} as unknown as Model).map((issue) => [issue.code, issue.path.join("."), issue.message]);

const of = { of: "hours", numeric: "float" };
const at = "sources.task.measures.m.merge";
const NONE = 'cannot be merged from parts; its merge must be "none".';

/** [the measure, the code it is refused with, what the message says] */
const REFUSED: [Record<string, unknown>, string, string][] = [
	[{ kind: "avg", ...of, merge: "sum" }, "MEASURE_MERGE", `An average ${NONE}`],
	[{ kind: "avg", ...of, merge: "max" }, "MEASURE_MERGE", `An average ${NONE}`],
	[
		{ kind: "count", distinct: "user_id", merge: "sum" },
		"MEASURE_MERGE",
		`A distinct count ${NONE}`,
	],
	[
		{ kind: "max", ...of, merge: "sum" },
		"MEASURE_MERGE",
		'A max is merged by "max"; its merge must be "max" or "none".',
	],
	[
		{ kind: "min", ...of, merge: "max" },
		"MEASURE_MERGE",
		'A min is merged by "min"; its merge must be "min" or "none".',
	],
	[
		{ kind: "sum", ...of, merge: "min" },
		"MEASURE_MERGE",
		'A sum is merged by "sum"; its merge must be "sum" or "none".',
	],
	[
		{ kind: "count", merge: "max" },
		"MEASURE_MERGE",
		'A count is merged by "sum"; its merge must be "sum" or "none".',
	],
	[
		{ kind: "percentile", of: "hours", p: 90, merge: "sum" },
		"PERCENTILE_MERGE",
		`A percentile ${NONE}`,
	],
	[
		{ kind: "ratio", numerator: "count", denominator: "count", merge: "sum" },
		"RATIO_MERGE",
		`A ratio ${NONE}`,
	],
];

/** Each kind with the merge it combines by, and with none. */
const ACCEPTED: Record<string, unknown>[] = [
	{ kind: "count", merge: "sum" },
	{ kind: "sum", ...of, merge: "sum" },
	{ kind: "min", ...of, merge: "min" },
	{ kind: "max", ...of, merge: "max" },
	{ kind: "sum", ...of, merge: "none" },
	{ kind: "avg", ...of, merge: "none" },
	{ kind: "count", distinct: "user_id", merge: "none" },
];

describe("a measure's merge", () => {
	it.each(REFUSED)("is refused where its kind cannot take it: %j", (measure, code, message) => {
		expect(issuesOf(measure)).toEqual([[code, at, message]]);
	});

	it.each(ACCEPTED)("is accepted where it is none or the kind's own: %j", (measure) => {
		expect(issuesOf(measure)).toEqual([]);
	});
});
