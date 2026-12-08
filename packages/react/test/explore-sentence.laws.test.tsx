import type { Grain, MetaResponse, StoredQuery } from "@derive-to/dashboards-core";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { type BuilderState, emptyBuilder, setTitle } from "../src/builder/base";
import { type Condition, treeOf } from "../src/builder/filter-tree";
import { needOf } from "../src/builder/kind-needs";
import { inSentence, labelOf } from "../src/builder/labels";
import { replaceGroup, replaceMeasure } from "../src/builder/replace";
import * as ops from "../src/builder/state";
import { breakdownsFor, takeBreakdown } from "../src/explore/breakdowns";
import { fitDrawn, isOneNumber, kindsFor, segmentsOf } from "../src/explore/kinds";
import { narrowedTo } from "../src/explore/narrowed";
import { type Part, type SentenceWords, sentenceOf } from "../src/explore/sentence";
import { META as FIXTURE } from "./fixtures";

// Laws of Explore's sentence (spec "Explore as one sentence", section 4). The page draws only
// what these functions return, so a question is said whole, in the order it is asked, and the
// chart drawn is always one that draws without asking for more.
//
// The sentence names every part of the question exactly once (4.1); the kinds offered each draw
// without asking for anything, and after any change made through the page the kind drawn is a
// table or one of them (4.2); every step Break it down offers leads to a question something
// can draw (4.3).

/** The fixture with a source that has no field to group by and no time, as Acme's billing has none. */
const META: MetaResponse = {
	sources: [
		...FIXTURE.sources,
		{
			name: "plain",
			label: "Plain",
			measures: [{ id: "plain.total", label: "Total", type: "int", aggregate: "sum" }],
			dimensions: [],
			joins: [],
		},
	],
};

/** Every kind a provider can draw, in the kit's order. */
const KINDS = [
	"number",
	"line",
	"bar",
	"table",
	"list",
	"area",
	"multiples",
	"heatmap",
	"funnel",
	"parts",
	"density",
	"scatter",
	"slope",
	"interval",
	"calendar",
	"chord",
	"loom",
];

/** The sentence's words, plain enough that a law can read them back. */
const WORDS: SentenceWords = {
	show: "Show",
	and: "and",
	aNumber: "a number",
	inTotal: "in total",
	byGrain: (grain) => `by ${grain}`,
	filtered: (label) => `${label} (filtered)`,
	rangeLead: (range) => ("from" in range ? "from" : "over the"),
	rangeText: (range) => ("from" in range ? `${range.from} to ${range.to}` : `last ${range.last}`),
	splitBy: "split by",
	nothing: "nothing",
	only: "Only",
	addFilter: "+ Filter",
	condition: (c) => `${c.member} ${c.op} ${c.values.join(", ")}`,
	group: (mode, count) => `${mode} of ${String(count)}`,
	kept: "kept",
};

const MEASURES = ["task.count", "task.hours", "person.count", "invoice.revenue", "plain.total"];

/** One change the page can make: through the sentence, Break it down, a kind, a title. */
const change: fc.Arbitrary<(s: BuilderState) => BuilderState> = fc.oneof(
	fc.constantFrom(...MEASURES).map((m) => (s: BuilderState) => ops.addMeasure(META, s, m)),
	fc
		.constantFrom("task.status", "task.assignee.name")
		.map((f) => (s: BuilderState) => ops.addGroup(META, s, f)),
	fc.nat(3).map((i) => (s: BuilderState) => {
		const id = s.query?.dimensions?.[i]?.id;
		return id === undefined ? s : ops.removeGroup(META, s, id);
	}),
	fc.nat(3).map((i) => (s: BuilderState) => {
		const id = s.query?.measures[i]?.id;
		return id === undefined ? s : ops.removeMeasure(META, s, id);
	}),
	fc
		.constantFrom<Grain | "total">("day", "week", "month", "total")
		.map((grain) => (s: BuilderState) => ops.setTime(META, s, { grain })),
	fc
		.record({
			op: fc.constantFrom("in" as const, "notIn" as const),
			value: fc.string({ maxLength: 4 }),
		})
		.map(
			({ op, value }) =>
				(s: BuilderState) =>
					ops.addFilter(META, s, { member: "task.status", op, values: [value] }),
		),
	fc
		.constantFrom("any" as const, "all" as const)
		.map((mode) => (s: BuilderState) => ops.setFilterMode(META, s, { mode })),
	fc.constantFrom(...KINDS).map((kind) => (s: BuilderState) => ops.pickKind(META, s, kind)),
	fc.string({ maxLength: 12 }).map((title) => (s: BuilderState) => setTitle(META, s, title)),
);

/** A state reached by a run of the page's changes, each fitted as the page fits it. */
const reached = fc
	.array(change, { minLength: 1, maxLength: 8 })
	.map((changes) => changes.reduce((s, c) => fitDrawn(META, s, c(s), KINDS), emptyBuilder()));

/** The states reached that ask a question: a measure is picked. */
const asked = reached.filter((s) => s.query !== undefined);

const picksOf = (parts: readonly Part[], role: string) =>
	parts.flatMap((p) => (p.kind === "pick" && p.role === role ? [p] : []));

/** A part as a test reads it: its role in brackets for a pick, its words for a word. */
const shapeOf = (p: Part) => (p.kind === "pick" ? `[${p.role}]` : p.text);

/** What the sentence's picks stand for, by role. */
function named(question: readonly Part[]) {
	return {
		measures: picksOf(question, "measure").map((p) => p.of ?? (p.empty === true ? "empty" : "")),
		groups: picksOf(question, "split")
			.filter((p) => p.empty !== true)
			.map((p) => p.of),
		grains: picksOf(question, "grain").map((p) => p.of),
		ranges: picksOf(question, "range").length,
	};
}

/** What the sentence should name for a state: each measure, each group, the grain and the range. */
function toName(state: BuilderState): ReturnType<typeof named> {
	const query = state.query;
	const time = query?.time;
	return {
		measures: query === undefined ? ["empty"] : query.measures.map((m) => m.id),
		groups: (query?.dimensions ?? []).map((d) => d.id),
		grains: time === undefined ? [] : [time.grain ?? "total"],
		ranges: time === undefined ? 0 : 1,
	};
}

/** What 4.1 finds wrong with a state's sentence: the roles whose picks are not the query's. */
function unnamed(state: BuilderState): string[] {
	const said = named(sentenceOf(state, META, WORDS).question);
	const meant = toName(state);
	return (Object.keys(meant) as (keyof typeof meant)[]).filter(
		(role) => JSON.stringify(said[role]) !== JSON.stringify(meant[role]),
	);
}

/** The title's facts (its measures, grain and groups) the sentence leaves out. */
function factsLeftOut(state: BuilderState): string[] {
	const query = state.query;
	if (query === undefined) return [];
	const said = sentenceOf(state, META, WORDS)
		.question.map((p) => p.text)
		.join(" ");
	const grain = query.time?.grain;
	const facts = [
		...query.measures.map((m) => m.label ?? labelOf(META, m.measure)),
		...(query.dimensions ?? []).map((d) =>
			inSentence((d.label ?? labelOf(META, d.member)).replace(" › ", " ")),
		),
		...(grain === undefined ? [] : [WORDS.byGrain(grain)]),
	];
	return facts.filter((f) => !said.includes(f));
}

/**
 * Whether the kinds offered are the right shape for a question: the number alone for one number;
 * else charts only, at least one, but for several numbers in total, which may have no chart that
 * draws them and are then a table.
 */
function rightShape(query: StoredQuery, offered: readonly string[]): boolean {
	if (isOneNumber(query)) return offered.join() === "number";
	const total = query.time?.grain === undefined && (query.dimensions ?? []).length === 0;
	const charts = !offered.includes("number") && !offered.includes("table");
	return charts && (total || offered.length > 0);
}

/** The id of a state's measure or split at a place, or none. */
const measureAt = (state: BuilderState, at: number) => state.query?.measures[at]?.id ?? "";

/** What the filter line says of each part of a state's filter, to a viewer with this listing. */
const conditionsSaid = (state: BuilderState, meta: MetaResponse) =>
	sentenceOf(state, meta, WORDS)
		.filters.filter((p) => p.kind === "pick" && p.role === "filter")
		.map((p) => p.text);

/** The condition at a place among the top parts of a state's filter. */
function conditionAt(state: BuilderState, at: number): Condition {
	const child = treeOf(state.query?.filters).children[at];
	if (child?.kind !== "condition") throw new Error(`No condition at ${String(at)}.`);
	return child.node;
}
const groupAt = (state: BuilderState, at: number) => state.query?.dimensions?.[at]?.id ?? "";

/** The kinds offered for a state that would not draw it: a need unmet, or the wrong kinds for one number. */
function offeredWrongly(state: BuilderState): string[] {
	const query = state.query;
	const offered = kindsFor(query, KINDS);
	if (query === undefined) return offered.length === 0 ? [] : ["offered before a question"];
	return [
		...(rightShape(query, offered) ? [] : [`offered ${offered.join()}`]),
		...offered.filter((k) => needOf(k, query) !== undefined),
	];
}

/** Whether the kind drawn is one offered for the question, or a table of more than one number. */
const drawsOffered = (state: BuilderState) =>
	state.kind === "table"
		? state.query === undefined || !isOneNumber(state.query)
		: kindsFor(state.query, KINDS).includes(state.kind);

/** The steps of Break it down that lead to a question nothing draws, and too many steps. */
function stepsWrong(state: BuilderState): string[] {
	const steps = breakdownsFor(state, META);
	const dead = steps.filter((step) => {
		const taken = fitDrawn(META, state, takeBreakdown(META, state, step), KINDS);
		return kindsFor(taken.query, KINDS).length === 0;
	});
	return [...(steps.length > 5 ? ["more than five"] : []), ...dead.map((d) => JSON.stringify(d))];
}

describe("law 4.1: the sentence names each part of the question once", () => {
	it("names every measure, the grain, the range and every group by one pick, and nothing else", () => {
		fc.assert(
			fc.property(reached, (state) => {
				expect(unnamed(state)).toEqual([]);
			}),
			{ numRuns: 500 },
		);
	});

	it("has no grain or range without time, and no split slot on a source with no field to group by", () => {
		const plain = ops.addMeasure(META, emptyBuilder(), "plain.total");
		const { question } = sentenceOf(plain, META, WORDS);
		expect(question.map((p) => shapeOf(p)).filter((t) => t.startsWith("["))).toEqual(["[measure]"]);
		expect(question.map((p) => p.text).join(" ")).toBe("Show Total");
	});

	it("reads the title's facts: its measures, its grain and its groups are all in the sentence", () => {
		fc.assert(
			fc.property(asked, (state) => {
				expect(factsLeftOut(state)).toEqual([]);
			}),
			{ numRuns: 300 },
		);
	});

	it("says a question with no measure as its first words and an empty slot", () => {
		const { question, filters } = sentenceOf(emptyBuilder(), META, WORDS);
		expect(question).toEqual([
			{ kind: "word", text: "Show" },
			{ kind: "pick", role: "measure", text: "a number", empty: true },
		]);
		expect(filters).toEqual([]);
	});

	it("says each top condition as a pick after Only, a group as one pick, and ends on + Filter", () => {
		let s = ops.addMeasure(META, emptyBuilder(), "task.count");
		s = ops.addFilter(META, s, { member: "task.status", op: "in", values: ["done"] });
		s = ops.addFilter(META, s, {
			member: "task.status",
			op: "notIn",
			values: ["a", "b"],
			group: "new",
		});
		const { filters } = sentenceOf(s, META, WORDS);
		expect(filters.map((p) => shapeOf(p))).toEqual([
			"Only",
			"[filter]",
			"[filter]",
			"[add-filter]",
		]);
		expect(filters[2]?.text).toBe("any of 1");
	});
});

describe("law 4.2: every kind offered draws without asking for more", () => {
	it("offers only kinds whose needs are met, and the number alone for one number", () => {
		fc.assert(
			fc.property(reached, (state) => {
				expect(offeredWrongly(state)).toEqual([]);
			}),
			{ numRuns: 500 },
		);
	});

	it("draws a table or a kind offered after any change made through the page", () => {
		fc.assert(
			fc.property(asked, (state) => {
				expect(drawsOffered(state)).toBe(true);
			}),
			{ numRuns: 500 },
		);
	});

	it("orders the usual kinds first for each shape of question", () => {
		const tasks = ops.addMeasure(META, emptyBuilder(), "task.count");
		const weekly = ops.setTime(META, tasks, { grain: "week" });
		expect(kindsFor(weekly.query, KINDS).slice(0, 3)).toEqual(["line", "area", "bar"]);
		const split = ops.addGroup(META, weekly, "task.status");
		expect(kindsFor(split.query, KINDS).slice(0, 3)).toEqual(["line", "area", "multiples"]);
		const byStatus = ops.addGroup(META, tasks, "task.status");
		expect(kindsFor(byStatus.query, KINDS).slice(0, 3)).toEqual(["bar", "parts", "list"]);
		// Only what the provider draws is offered.
		expect(kindsFor(byStatus.query, ["number", "bar", "table"])).toEqual(["bar"]);
	});

	it("shows the first three, and the kind drawn as a fourth where it is one of the rest", () => {
		const offered = ["line", "area", "multiples", "bar", "heatmap"];
		expect(segmentsOf(offered, "area")).toEqual({
			shown: ["line", "area", "multiples"],
			more: ["bar", "heatmap"],
		});
		expect(segmentsOf(offered, "heatmap")).toEqual({
			shown: ["line", "area", "multiples", "heatmap"],
			more: ["bar"],
		});
		expect(segmentsOf(offered, "table")).toEqual({
			shown: ["line", "area", "multiples"],
			more: ["bar", "heatmap"],
		});
	});

	it("goes back to following the question when the kind drawn stops fitting", () => {
		const tasks = ops.addMeasure(META, emptyBuilder(), "task.count");
		const weekly = ops.setTime(META, tasks, { grain: "week" });
		const area = ops.pickKind(META, weekly, "area");
		expect(area.kindSet).toBe(true);
		const total = fitDrawn(META, area, ops.setTime(META, area, { grain: "total" }), KINDS);
		expect(total.kind).toBe("number");
		expect(total.kindSet).toBe(false);
		// A kind that still fits is kept, as picked.
		const split = fitDrawn(META, area, ops.addGroup(META, area, "task.status"), KINDS);
		expect(split.kind).toBe("area");
		expect(split.kindSet).toBe(true);
	});
});

describe("4.2: what is drawn in total", () => {
	const tasks = fitDrawn(
		META,
		emptyBuilder(),
		ops.addMeasure(META, emptyBuilder(), "task.count"),
		KINDS,
	);

	it("draws several numbers in total as a table, each with its name, and one again as the number", () => {
		expect(tasks.kind).toBe("number");
		const two = fitDrawn(META, tasks, ops.addMeasure(META, tasks, "task.hours"), KINDS);
		expect(two.query?.measures).toHaveLength(2);
		expect(two.kind).toBe("table");
		expect(two.kindSet).toBe(false);
		const one = fitDrawn(META, two, ops.removeMeasure(META, two, measureAt(two, 1)), KINDS);
		expect(one.kind).toBe("number");
	});

	it("draws a table that becomes one number as the number: one cell has no way back to a chart", () => {
		const weekly = fitDrawn(META, tasks, ops.setTime(META, tasks, { grain: "week" }), KINDS);
		const table = ops.pickKind(META, weekly, "table");
		expect(fitDrawn(META, weekly, table, KINDS).kind).toBe("table");
		const total = fitDrawn(META, table, ops.setTime(META, table, { grain: "total" }), KINDS);
		expect(total.kind).toBe("number");
		expect(total.kindSet).toBe(false);
	});
});

/** The model with a third field of a task to split by. */
const WIDER: MetaResponse = {
	sources: META.sources.map((s) =>
		s.name === "task"
			? {
					...s,
					dimensions: [
						...s.dimensions,
						{ id: "task.priority", label: "Priority", type: "string", values: "lookup" },
					],
				}
			: s,
	),
};

type Split = NonNullable<NonNullable<BuilderState["query"]>["dimensions"]>[number];
const splitsOf = (state: BuilderState): readonly Split[] => state.query?.dimensions ?? [];
/** A split's cut, as a reader meets it: its top N, whether the rest are Other, how it ranks. */
const cutOf = (d: Split | undefined) => ({
	limit: d?.limit,
	other: d?.other === true,
	rankBy: d?.rankBy,
});

/**
 * Tasks split by status then by assignee: the split at `at` keeps its top `limit`, ranked from
 * the least, and the split at `holder` shows the rest as Other (neither, where it is -1).
 */
function splitTwice(at: number, holder: number, limit: number): BuilderState {
	let s = ops.addMeasure(WIDER, emptyBuilder(), "task.count");
	s = ops.addGroup(WIDER, s, "task.status");
	s = ops.addGroup(WIDER, s, "task.assignee.name");
	const rankBy = { by: measureAt(s, 0), dir: "asc" as const };
	s = ops.cutGroup(WIDER, s, groupAt(s, at), { limit, rankBy });
	for (const d of splitsOf(s))
		s = ops.cutGroup(WIDER, s, d.id, { other: splitsOf(s).indexOf(d) === holder });
	return holder === -1 ? s : ops.cutGroup(WIDER, s, groupAt(s, holder), { other: true });
}

const SPLIT_CASES = [0, 1].flatMap((at) =>
	[-1, 0, 1].flatMap((holder) => [3, 10].map((limit) => ({ at, holder, limit }))),
);

/** The sentence's picks of a number, as they read. */
const numbersSaid = (state: BuilderState) =>
	sentenceOf(state, META, WORDS)
		.question.filter((p) => p.kind === "pick" && p.role === "measure")
		.map((p) => p.text);

describe("a number replaced from its pick", () => {
	const sliced = () => {
		const s = ops.addMeasure(META, emptyBuilder(), "task.count");
		const id = measureAt(s, 0);
		return ops.addFilter(META, s, {
			member: "task.status",
			op: "in",
			values: ["done"],
			measure: id,
		});
	};

	it("keeps the filter of its own that the replaced number had: the slice stays, what is counted in it changes", () => {
		const s = sliced();
		const slice = s.query?.measures[0]?.filter;
		expect(slice).toBeDefined();
		const next = replaceMeasure(META, s, measureAt(s, 0), "task.hours");
		expect(next.query?.measures.map((m) => m.measure)).toEqual(["task.hours"]);
		expect(next.query?.measures[0]?.filter).toEqual(slice);
	});

	it("does not carry the filter to another source, whose rows it does not read", () => {
		const s = sliced();
		const next = replaceMeasure(META, s, measureAt(s, 0), "person.count");
		expect(next.query?.source).toBe("person");
		expect(next.query?.measures[0]?.filter).toBeUndefined();
	});

	it("says in the sentence that a number has a filter of its own", () => {
		const s = sliced();
		expect(numbersSaid(s)).toEqual(["Tasks (filtered)"]);
		expect(numbersSaid(replaceMeasure(META, s, measureAt(s, 0), "task.hours"))).toEqual([
			"Hours logged (filtered)",
		]);
		expect(numbersSaid(ops.addMeasure(META, emptyBuilder(), "task.count"))).toEqual(["Tasks"]);
	});
});

describe("a split replaced from its pick", () => {
	it.each(SPLIT_CASES)(
		"stands where the one it replaced stood with its cut, every other split as it was (split $at, Other on $holder, top $limit)",
		({ at, holder, limit }) => {
			const s = splitTwice(at, holder, limit);
			const before = splitsOf(s);
			const after = splitsOf(replaceGroup(WIDER, s, groupAt(s, at), "task.priority"));
			const other = 1 - at;
			expect(after.map((d) => d.member)).toEqual(
				before.map((d) => d.member).with(at, "task.priority"),
			);
			expect(after[other]?.id).toBe(before[other]?.id);
			expect(cutOf(after[other])).toEqual(cutOf(before[other]));
			expect(cutOf(after[at])).toEqual(cutOf(before[at]));
		},
	);

	it("changes nothing where a split already holds the field: two splits by one field are one", () => {
		let s = ops.addMeasure(META, emptyBuilder(), "task.count");
		s = ops.addGroup(META, s, "task.status");
		s = ops.addGroup(META, s, "task.assignee.name");
		expect(replaceGroup(META, s, groupAt(s, 0), "task.assignee.name")).toBe(s);
		expect(replaceGroup(META, s, groupAt(s, 1), "task.status")).toBe(s);
	});
});

describe("law 4.3: every step of Break it down leads to a question something draws", () => {
	it("offers at most five steps, and each taken gives kinds to draw it as", () => {
		fc.assert(
			fc.property(reached, (state) => {
				expect(stepsWrong(state)).toEqual([]);
			}),
			{ numRuns: 400 },
		);
	});

	it("offers the grain the range reads best at, then the fields the model lists values of", () => {
		const tasks = ops.addMeasure(META, emptyBuilder(), "task.count");
		// The assignee's name has no list of values: it may be an id, one bar for every row.
		expect(breakdownsFor(tasks, META)).toEqual([
			{ kind: "grain", grain: "day" },
			{ kind: "split", member: "task.status" },
		]);
		const weekly = ops.setTime(META, tasks, { grain: "week" });
		expect(breakdownsFor(weekly, META).map((b) => b.kind)).toEqual(["split"]);
		const split = ops.addGroup(META, weekly, "task.status");
		expect(breakdownsFor(split, META)).toEqual([]);
		expect(breakdownsFor(ops.addMeasure(META, emptyBuilder(), "plain.total"), META)).toEqual([]);
	});

	it("offers a field the host names a favourite, first, whatever the model says of it", () => {
		const tasks = ops.addMeasure(META, emptyBuilder(), "task.count");
		expect(breakdownsFor(tasks, META, ["task.assignee.name", "task.nowhere"])).toEqual([
			{ kind: "grain", grain: "day" },
			{ kind: "split", member: "task.assignee.name" },
			{ kind: "split", member: "task.status" },
		]);
	});

	it("offers a favourite the host names twice as one step", () => {
		const tasks = ops.addMeasure(META, emptyBuilder(), "task.count");
		const twice = breakdownsFor(tasks, META, ["task.assignee.name", "task.assignee.name"]);
		expect(twice).toEqual(breakdownsFor(tasks, META, ["task.assignee.name"]));
	});

	it("puts no word before the dates where the words say none goes there", () => {
		const tasks = ops.addMeasure(META, emptyBuilder(), "task.count");
		const said = (words: SentenceWords) =>
			sentenceOf(tasks, META, words)
				.question.map((p) => p.text)
				.join(" ");
		expect(said(WORDS)).toContain("in total over the last ");
		expect(said({ ...WORDS, rangeLead: () => "" })).toContain("in total last ");
	});

	it("takes a step as the matching menu entry does", () => {
		const tasks = ops.addMeasure(META, emptyBuilder(), "task.count");
		expect(takeBreakdown(META, tasks, { kind: "grain", grain: "week" })).toEqual(
			ops.setTime(META, tasks, { grain: "week" }),
		);
		expect(takeBreakdown(META, tasks, { kind: "split", member: "task.status" })).toEqual(
			ops.addGroup(META, tasks, "task.status"),
		);
	});
});

describe("4.4: the line under the title", () => {
	const words = {
		condition: (c: { member: string; values: readonly unknown[] }) =>
			`<${c.member} is ${String(c.values[0])}>`,
		period: (r: { from: string; to: string }) => `${r.from}..${r.to}`,
		between: " · ",
	};
	const answer = {
		columns: [],
		rows: [],
		status: "complete" as const,
		receipt: {
			range: { from: "2026-09-08", to: "2026-12-07" },
			calendar: { timezone: "UTC", weekStart: 1, fiscalYearStartMonth: 1 },
		},
	} as unknown as Parameters<typeof narrowedTo>[2];

	it("names up to two conditions kept with is, whole, then the dates the answer covers", () => {
		let s = ops.addMeasure(META, emptyBuilder(), "task.count");
		s = ops.addFilter(META, s, { member: "task.status", op: "in", values: ["done"] });
		s = ops.addFilter(META, s, { member: "task.status", op: "notIn", values: ["x"] });
		s = ops.addFilter(META, s, { member: "task.assignee.name", op: "in", values: ["Ada"] });
		s = ops.addFilter(META, s, { member: "task.status", op: "in", values: ["a", "b"] });
		s = ops.addFilter(META, s, { member: "task.status", op: "in", values: ["c"] });
		expect(narrowedTo(s, META, answer, words)).toBe(
			"<task.status is done> · <task.assignee.name is Ada> · 2026-09-08..2026-12-07",
		);
	});

	it("says nothing of values the parts match by any, nor of dates a question without time does not read", () => {
		let s = ops.addMeasure(META, emptyBuilder(), "plain.total");
		expect(narrowedTo(s, META, answer, words)).toBe("");
		s = ops.addMeasure(META, emptyBuilder(), "task.count");
		s = ops.addFilter(META, s, { member: "task.status", op: "in", values: ["done"] });
		s = ops.addFilter(META, s, { member: "task.status", op: "in", values: ["open"] });
		s = ops.setFilterMode(META, s, { mode: "any" });
		expect(narrowedTo(s, META, undefined, words)).toBe("");
	});

	it("leaves out a condition on a field the viewer's listing does not hold, as the sentence says it is kept", () => {
		let s = ops.addMeasure(META, emptyBuilder(), "task.count");
		s = ops.addFilter(META, s, { member: "task.secret", op: "in", values: ["acme"] });
		s = ops.addFilter(META, s, { member: "task.status", op: "in", values: ["done"] });
		expect(narrowedTo(s, META, undefined, words)).toBe("<task.status is done>");
		// Until the listing has loaded it holds no field, so no condition is named.
		expect(narrowedTo(s, { sources: [] }, undefined, words)).toBe("");
		expect(conditionsSaid(s, META)).toEqual([WORDS.kept, WORDS.condition(conditionAt(s, 1))]);
		expect(conditionsSaid(s, { sources: [] })).toEqual([WORDS.kept, WORDS.kept]);
	});
});
