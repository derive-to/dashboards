import * as fc from "fast-check";
import { type BoundFilter, shareOf, type WireQuery } from "../src/index";

/**
 * Text that differs by case in every way Unicode folds (the Kelvin sign, long s, sharp s, final
 * sigma, title-case digraphs, a dotted capital I with no folding, text beyond the basic plane),
 * by accent (precomposed and combining), and text a pattern would misread: `%`, `_`, a
 * backslash, both quotes, an emoji, a lone combining mark.
 */
const TEXT = [
	"Alpha",
	"alpha",
	"ALPHA",
	"Kelvin",
	"kelvin",
	"Straße",
	"STRAẞE",
	"ſtrasse",
	"σοφίας",
	"ΣΟΦΊΑΣ",
	"ǅungla",
	"ǆungla",
	"İstanbul",
	"istanbul",
	"東京",
	"\u{10400}x",
	"\u{10428}X",
	"Équipe",
	"equipe",
	"équipe",
	"50%",
	"5_0",
	"a\\b",
	"it's",
	'say "hi"',
	"😀",
	"́",
	"",
] as const;

/** Filter literals: the text itself, its case and accent variants, and pattern characters alone. */
const LITERALS = [...TEXT, "KELVIN", "ss", "Σ", "a", "é", "e", "%", "_", "\\", "'", '"', "é"];

const STATUS = ["open", "Open", "ópen", "ópen", "o%", "o_en", "o\\pen", null] as const;
const STATUS_LITERALS = ["open", "OPEN", "Op", "ópen", "ó", "o%", "o_", "%", "_", "\\"];

export const AGENTS = TEXT.map((name, i) => ({ id: `a${i}`, org_id: "o1", name }));

/** A generated task row, before its id. */
export type Task = {
	org_id: string;
	team: string | null;
	status: string | null;
	agent_id: string;
	hours: number | null;
	score: number | null;
	person: string;
	at: string;
};

/** A hand-picked case: rows and the query that once could have told them apart. */
type Example = { rows: Task[]; query: WireQuery };

export const SOME_TASK: Task = {
	org_id: "o1",
	team: "a",
	status: "open",
	agent_id: "a0",
	hours: 1,
	score: 0.5,
	person: "u1",
	at: "2026-11-02T10:00:00Z",
};

export const tasks: fc.Arbitrary<Task[]> = fc.array(
	fc.record({
		// "O1" differs from the viewer's tenant only by case.
		org_id: fc.constantFrom("o1", "o1", "O1", "o2"),
		team: fc.constantFrom<string | null>(...TEXT, null),
		status: fc.constantFrom(...STATUS),
		agent_id: fc.constantFrom(...AGENTS.map((a) => a.id), "gone"),
		// Often null, so the rows a limit leaves out often have no hours at all.
		hours: fc.option(fc.integer({ min: -5, max: 40 }), { nil: null, freq: 2 }),
		score: fc.option(fc.constantFrom(0.5, 1.25, -2.5, 8), { nil: null }),
		person: fc.constantFrom("u1", "u2", "u3"),
		at: fc.constantFrom("2026-11-02T10:00:00Z", "2026-11-03T23:00:00Z", "2026-11-05T01:00:00Z"),
	}),
	{ maxLength: 30 },
);

const MEMBERS = ["task.team", "task.agent.name", "task.status"] as const;
const op = fc.constantFrom(
	"equals",
	"notEquals",
	"in",
	"notIn",
	"contains",
	"startsWith",
	"gt",
	"lte",
	"set",
	"notSet",
);
const leaf: fc.Arbitrary<BoundFilter> = fc.oneof(
	fc.record({
		member: fc.constantFrom("task.team", "task.agent.name"),
		op,
		values: fc.array(fc.constantFrom<string>(...LITERALS), { maxLength: 3 }),
	}),
	fc.record({
		member: fc.constant("task.status"),
		op,
		values: fc.array(fc.constantFrom(...STATUS_LITERALS), { maxLength: 2 }),
	}),
);
const filter = fc.oneof(leaf, fc.record({ any: fc.array(leaf, { minLength: 1, maxLength: 2 }) }));

const ADDITIVE = ["task.count", "task.hours", "task.avgHours", "task.perTask"];
// Measures that merge over groups (so keys without case aggregate in two steps), and then
// measures that do not (a distinct count and a percentile keep one step and the fold join).
const MERGING = [...ADDITIVE, "task.score", "task.avgScore", "task.minScore", "task.maxHours"];
const measures = fc.oneof(
	fc.subarray(ADDITIVE, { minLength: 1 }),
	fc.subarray(MERGING, { minLength: 1, maxLength: 4 }),
	fc.subarray([...MERGING, "task.people", "task.p50"], { minLength: 1, maxLength: 4 }),
);

/** A dimension's own limit, ranked by the first measure, either way. */
const cut = fc.option(
	fc.record({
		limit: fc.integer({ min: 1, max: 2 }),
		other: fc.boolean(),
		dir: fc.option(fc.constantFrom("asc" as const, "desc" as const), { nil: undefined }),
	}),
	{ nil: undefined, freq: 3 },
);

export const query: fc.Arbitrary<WireQuery> = fc
	.record({
		measures,
		dims: fc.subarray([...MEMBERS], { minLength: 1, maxLength: 2 }),
		filter: fc.option(filter, { nil: undefined }),
		limit: fc.option(fc.integer({ min: 0, max: 3 }), { nil: undefined }),
		other: fc.boolean(),
		total: fc.boolean(),
		share: fc.boolean(),
		cuts: fc.tuple(cut, cut),
		grain: fc.option(fc.constant("day" as const), { nil: undefined }),
		whole: fc.boolean(),
	})
	.map((r) => ({
		kind: "aggregate" as const,
		source: "task",
		measures: r.measures.map((measure, i) => ({ id: `m${i + 1}` as const, measure })),
		dimensions: r.dims.map((member, i) => {
			const c = r.cuts[i];
			// Only the first dimension keeps Other, so at most one does.
			const own =
				c === undefined
					? {}
					: {
							limit: c.limit,
							...(c.other && i === 0 ? { other: true } : {}),
							...(c.dir === undefined ? {} : { rankBy: { by: "m1" as const, dir: c.dir } }),
						};
			return { id: `d${i + 1}` as const, member, ...own };
		}),
		...(r.filter === undefined ? {} : { filters: r.filter }),
		...(r.limit === undefined ? {} : { limit: r.limit, other: r.other }),
		...(r.share ? { calc: [{ id: "c1" as const, formula: shareOf("m1") }] } : {}),
		total: r.total,
		...(r.grain === undefined
			? {}
			: {
					time: {
						dimension: "task.at",
						grain: r.grain,
						range: { from: "2026-11-01T00:00:00Z", to: "2026-11-08T00:00:00Z" },
						...(r.whole ? { whole: true as const } : {}),
					},
				}),
	}));

/** Hand-picked: the group a limit leaves out has no hours, so Other's hours are no value, not 0. */
const NO_HOURS_LEFT_OUT: Example = {
	rows: [
		{ ...SOME_TASK, team: "Alpha", hours: 3 },
		{ ...SOME_TASK, team: "東京", hours: null },
	],
	query: {
		kind: "aggregate",
		source: "task",
		measures: [{ id: "m1", measure: "task.hours" }],
		dimensions: [{ id: "d1", member: "task.team" }],
		limit: 1,
		other: true,
	} satisfies WireQuery,
};

/** Hand-picked: one person in the kept group and Other, so Other's distinct count is 1, not 1 - 1. */
const SAME_PERSON_LEFT_OUT: Example = {
	rows: [
		{ ...SOME_TASK, team: "Alpha" },
		{ ...SOME_TASK, team: "東京" },
	],
	query: { ...NO_HOURS_LEFT_OUT.query, measures: [{ id: "m1", measure: "task.people" }] },
};

/** Hand-picked: "é" precomposed and "e" with a combining accent are different text. */
const ACCENTS_APART: Example = {
	rows: [
		{ ...SOME_TASK, team: "Équipe", status: "ópen" },
		{ ...SOME_TASK, team: "équipe", status: "ópen" },
		{ ...SOME_TASK, team: "equipe", status: "open" },
	],
	query: {
		...NO_HOURS_LEFT_OUT.query,
		measures: [{ id: "m1", measure: "task.count" }],
		dimensions: [{ id: "d1", member: "task.status" }],
		filters: { member: "task.team", op: "equals", values: ["équipe"] },
	} satisfies WireQuery,
};

export const EXAMPLES: [Task[], WireQuery][] = [
	NO_HOURS_LEFT_OUT,
	SAME_PERSON_LEFT_OUT,
	ACCENTS_APART,
].map((e: Example): [Task[], WireQuery] => [e.rows, e.query]);
