import type { DimensionDef, MeasureDef, Model } from "../src/index";

/**
 * A small world for the rule of `sensitive` (specs/Fields.tla, `proofs/fields.proof.ts`,
 * `sensitive.laws.test.ts`): one model with every way a member can read a column, and every
 * choice of none, one or two of its members marked. What each member reads, what its answers
 * can show and what a mark on it makes sensitive is written here by hand, beside its definition,
 * so a check is given the columns independently of the code it checks. A column is written
 * `source/column`.
 */

export type Entry = {
	name: string;
	source: "s" | "t";
	reads: readonly string[];
	shows: readonly string[];
	/** The columns a mark on it makes sensitive, when they are not the columns it reads. */
	marks?: readonly string[];
} & ({ dimension: DimensionDef } | { measure: MeasureDef });

/** The columns a mark on an entry makes sensitive: those it reads, unless it says otherwise. */
export const marksOf = (entry: Entry): readonly string[] => entry.marks ?? entry.reads;

/* oxlint-disable unicorn/no-thenable -- the model's case branch names its result "then" */
/** Whether column `b` is over one: a test of a column, as a `case`. */
const OVER_ONE = {
	// biome-ignore lint/suspicious/noThenProperty: the model's case branch names its result "then"
	case: [{ when: { left: { col: "b" }, op: "gt", values: [1] }, then: { lit: true } }],
	else: { lit: false },
} as const;
/* oxlint-enable unicorn/no-thenable */

const text = (column: string): DimensionDef => ({ kind: "string", column, collation: "binary" });
const cents = { scale: 2, stored: "minor_units" } as const;

/** Every kind of member, with the columns it reads and the columns its answers can show. */
export const ENTRIES: readonly Entry[] = [
	{ name: "plain", source: "s", dimension: text("a"), reads: ["s/a"], shows: ["s/a"] },
	{
		name: "second",
		source: "s",
		dimension: { kind: "number", column: "a", buckets: [1, 10] },
		reads: ["s/a"],
		shows: ["s/a"],
	},
	{
		name: "either",
		source: "s",
		dimension: {
			kind: "expr",
			expr: { fn: "coalesce", args: [{ col: "a" }, { col: "b" }] },
			type: "string",
		},
		reads: ["s/a", "s/b"],
		shows: ["s/a", "s/b"],
	},
	{
		name: "tested",
		source: "s",
		dimension: {
			kind: "expr",
			expr: OVER_ONE,
			type: "boolean",
		},
		reads: ["s/b"],
		shows: ["s/b"],
	},
	{
		name: "band",
		source: "s",
		dimension: { kind: "bucket", of: "b", edges: [1], labels: ["low", "high"] },
		reads: ["s/b"],
		shows: ["s/b"],
	},
	{
		name: "at",
		source: "s",
		dimension: { kind: "time", column: "at", storage: "timestamptz" },
		reads: ["s/at"],
		shows: ["s/at"],
	},
	{
		name: "month",
		source: "s",
		dimension: { kind: "expr", expr: { datePart: "month", of: "at" }, type: "number" },
		reads: ["s/at"],
		shows: ["s/at"],
	},
	{
		// A label on the joined source: a mark on it marks the join's column on its own source.
		name: "joined",
		source: "s",
		dimension: { kind: "ref", join: "other", label: "c" },
		reads: ["t/c"],
		shows: ["t/c"],
		marks: ["s/k"],
	},
	{
		// Shown by another field's name: it shows both columns, and a mark on it marks its own.
		name: "named",
		source: "s",
		dimension: { kind: "string", column: "n", collation: "binary", shownAs: "plain" },
		reads: ["s/n", "s/a"],
		shows: ["s/n", "s/a"],
		marks: ["s/n"],
	},
	{
		// Shown by a name on the joined source.
		name: "titled",
		source: "s",
		dimension: { kind: "string", column: "k", collation: "binary", shownAs: "other.label" },
		reads: ["s/k", "t/c"],
		shows: ["s/k", "t/c"],
		marks: ["s/k"],
	},
	{ name: "rows", source: "s", measure: { kind: "count", merge: "sum" }, reads: [], shows: [] },
	{
		name: "different",
		source: "s",
		measure: { kind: "count", distinct: "a", merge: "none" },
		reads: ["s/a"],
		shows: [],
	},
	{
		name: "total",
		source: "s",
		measure: { kind: "sum", of: "b", numeric: cents, merge: "sum" },
		reads: ["s/b"],
		shows: ["s/b"],
	},
	{
		name: "least",
		source: "s",
		measure: { kind: "min", of: "a", numeric: "float", merge: "min" },
		reads: ["s/a"],
		shows: ["s/a"],
	},
	{
		name: "most",
		source: "s",
		measure: { kind: "max", of: "b", numeric: cents, merge: "max" },
		reads: ["s/b"],
		shows: ["s/b"],
	},
	{
		name: "mean",
		source: "s",
		measure: {
			kind: "avg",
			of: { op: "+", args: [{ col: "a" }, { col: "b" }] },
			numeric: "float",
			merge: "none",
		},
		reads: ["s/a", "s/b"],
		shows: ["s/a", "s/b"],
	},
	{
		name: "middle",
		source: "s",
		measure: { kind: "percentile", of: "b", p: 50, merge: "none" },
		reads: ["s/b"],
		shows: ["s/b"],
	},
	{
		name: "perRow",
		source: "s",
		measure: { kind: "ratio", numerator: "total", denominator: "rows", merge: "none" },
		reads: ["s/b"],
		shows: ["s/b"],
	},
	{
		name: "share",
		source: "s",
		measure: { kind: "ratio", numerator: "different", denominator: "rows", merge: "none" },
		reads: ["s/a"],
		shows: [],
	},
	{ name: "label", source: "t", dimension: text("c"), reads: ["t/c"], shows: ["t/c"] },
	{ name: "size", source: "t", dimension: text("d"), reads: ["t/d"], shows: ["t/d"] },
];

export const idOf = (entry: Entry) => `${entry.source}.${entry.name}`;

/** Which members a model of the world marks `sensitive`, and which it hides. */
type Flags = { marked: ReadonlySet<string>; hidden?: ReadonlySet<string> };

/** The members of one source, of one kind, each marked or hidden when the world says so. */
function membersOf(source: Entry["source"], kind: "dimension" | "measure", flags: Flags) {
	return Object.fromEntries(
		ENTRIES.flatMap((entry) => {
			if (entry.source !== source || !(kind in entry)) return [];
			const def = "dimension" in entry ? entry.dimension : entry.measure;
			const id = idOf(entry);
			const flagged = {
				...def,
				...(flags.marked.has(id) ? { sensitive: true } : {}),
				...(flags.hidden?.has(id) === true ? { hidden: true } : {}),
			};
			return [[entry.name, flagged]];
		}),
	);
}

/** The model with exactly these members marked `sensitive`, and these hidden. */
export function modelOf(marked: ReadonlySet<string>, hidden?: ReadonlySet<string>): Model {
	const flags = { marked, ...(hidden === undefined ? {} : { hidden }) };
	const source = (name: Entry["source"]) => ({
		table: name,
		in: "main",
		key: ["k"],
		measures: membersOf(name, "measure", flags),
		dimensions: membersOf(name, "dimension", flags),
	});
	return {
		version: 1,
		sources: {
			s: {
				...source("s"),
				joins: { other: { to: "t", on: [["k", "k"]], relationship: "many_to_one" } },
			},
			t: source("t"),
		},
		// Built from the table above, each entry a member of its kind.
	} as Model;
}

/** Every choice of none, one or two members to mark. */
export const IDS = ENTRIES.map((entry) => idOf(entry));
export const MARKS: ReadonlySet<string>[] = [
	new Set<string>(),
	...IDS.map((id) => new Set([id])),
	...IDS.flatMap((a, i) => IDS.slice(i + 1).map((b) => new Set([a, b]))),
];
