import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { type Model, recordDimensions, recordOrder, validateModel } from "../src/index";
import { isDrillField, memberIdOf } from "../src/model/member";
import { dimensionReads } from "../src/model/reads";
import {
	columnOwners,
	isSensitive,
	keptBack,
	sensitiveNames,
	sensitiveOwners,
} from "../src/model/sensitive";
import { drillMembers } from "../src/query/drill/fields";
import { lineSemantics } from "../src/query/drill/line";
import { distinctOwner, drillModel, drillOwner } from "../src/query/drill/synthetic";
import { ENTRIES, IDS, idOf, MARKS, marksOf, modelOf } from "./fields-world";

/**
 * The rule of `sensitive` has one owner (`model/sensitive.ts`), and everything that reads a
 * model keeps to it. Each law holds for every model of the world (`fields-world.ts`): one model
 * of every way a member can read a column, with every choice of none, one or two members marked
 * `sensitive`; the laws about hidden fields also hide one.
 */

/** Every member id of a model, the library's own drill fields left out. */
const declared = (model: Model): string[] =>
	Object.entries(model.sources).flatMap(([source, def]) =>
		[...Object.keys(def.dimensions), ...Object.keys(def.measures)]
			.filter((name) => !isDrillField(name))
			.map((name) => memberIdOf(source, name)),
	);

/** A member's source and name. */
const parts = (id: string): [string, string] => {
	const [source = "", name = ""] = id.split(".");
	return [source, name];
};

/** The models of the world: each choice of marks, and each with one member hidden besides. */
const MODELS: readonly Model[] = [
	...MARKS.map((marked) => modelOf(marked)),
	...IDS.flatMap((hidden) =>
		[new Set<string>(), new Set(["s.plain"])].map((marked) => modelOf(marked, new Set([hidden]))),
	),
];

/** Every count of different values in a model: its id, its source and the column it counts. */
function distinctCounts(model: Model) {
	return Object.entries(model.sources).flatMap(([source, def]) =>
		Object.entries(def.measures).flatMap(([name, measure]) =>
			measure.kind === "count" && measure.distinct !== undefined
				? [{ id: memberIdOf(source, name), source, column: measure.distinct }]
				: [],
		),
	);
}

/** Whether a dimension of the model shows a column to whoever may read it: on that column, not hidden, not sensitive. */
function showsColumn(model: Model, id: string, column: string): boolean {
	const [source, name] = parts(id);
	const dim = model.sources[source]?.dimensions[name];
	if (dim === undefined || !("column" in dim) || dim.column !== column) return false;
	return dim.hidden !== true && !isSensitive(model, source, name);
}

/**
 * Whether a distinct count's values, where a drill lists them at all, are listed by a field
 * that answers to a dimension of the model on that very column, one the model shows.
 */
function listedByDeclared(model: Model, at: { id: string; source: string; column: string }) {
	const wide = drillModel(model);
	const query = {
		kind: "aggregate" as const,
		source: at.source,
		measures: [{ id: "m1" as const, measure: at.id }],
	};
	const line = lineSemantics(wide, query, { steps: [] });
	if (!line.items.ok || line.value === undefined) return true;
	const def = model.sources[at.source];
	const owner = drillOwner(wide, line.value) ?? "";
	return (
		def !== undefined &&
		distinctOwner(def, at.column) !== undefined &&
		showsColumn(model, owner, at.column)
	);
}

/** Every column the world's members read, written `source/column`. */
const COLUMNS = [...new Set(ENTRIES.flatMap((entry) => [...entry.reads, ...marksOf(entry)]))];

/** A column of the world as its source and name. */
const columnOf = (written: string): [string, string] => {
	const [source = "", column = ""] = written.split("/");
	return [source, column];
};

/** The world's entries a model flags, by the ids given. */
const flagged = (ids: ReadonlySet<string>) => ENTRIES.filter((entry) => ids.has(idOf(entry)));

/**
 * What `hidden` kept back before sensitivity followed the column (0.29.0), written again by
 * hand: only a hidden dimension on the column itself, never an expression or a measure over it.
 */
const hiddenOn = (hidden: ReadonlySet<string>, written: string) =>
	flagged(hidden).some(
		(entry) =>
			"dimension" in entry &&
			"column" in entry.dimension &&
			`${entry.source}/${entry.dimension.column}` === written,
	);

/** The world's model with source `s` read newest first by its time field. */
function timed(marked: ReadonlySet<string>, hidden?: ReadonlySet<string>): Model {
	const model = modelOf(marked, hidden);
	const s = model.sources["s"];
	if (s === undefined) throw new Error("The world has a source s.");
	return { ...model, sources: { ...model.sources, s: { ...s, time: "at" } } };
}

/** The first model, and what about it, for which a law does not hold; none when it holds for all. */
function broken(law: (model: Model) => string[]): string[] {
	for (const model of MODELS) {
		const found = law(model);
		if (found.length > 0) return found.slice(0, 5);
	}
	return [];
}

/** The source files under a package's `src` that read a member's own `sensitive` mark. */
function readersOfTheMark(root: string): string[] {
	const dir = new URL(root, import.meta.url).pathname;
	return readdirSync(dir, { recursive: true, encoding: "utf8" })
		.filter((file) => /\.tsx?$/u.test(file))
		.filter((file) => {
			// The host's `access.sensitive` is a function of its own, read by the server's grant file.
			const code = readFileSync(join(dir, file), "utf8").replaceAll(
				/access\s*\??\.\s*sensitive/gu,
				"",
			);
			return /\.\s*sensitive\b/u.test(code);
		});
}

describe("the one owner", () => {
	it("is the only file that reads a member's `sensitive` mark, in every package", () => {
		expect(readersOfTheMark("../src/")).toEqual(["model/sensitive.ts"]);
		for (const other of ["derive-dashboards", "cli", "react", "vue", "charts-react"])
			expect(readersOfTheMark(`../../${other}/src/`)).toEqual([]);
	});
});

describe("one model at a time", () => {
	it("reads a mark once per validation or drill and sees changes on the next call", () => {
		const model = modelOf(new Set());
		const source = model.sources.s;
		const plain = source?.dimensions.plain;
		if (source === undefined || plain === undefined) throw new Error("The world has s.plain.");
		let reads = 0;
		let marked = false;
		source.dimensions.plain = {
			...plain,
			get sensitive() {
				reads += 1;
				return marked;
			},
		};
		source.records = { columns: ["second"], order: [["second", "asc"]], title: "second" };
		source.drill = { prefer: ["second"] };
		for (const change of [false, true, false]) {
			marked = change;
			reads = 0;
			const issues = validateModel(model);
			expect(issues.map((i) => i.code)).toEqual(
				marked
					? [
							"RECORD_COLUMN_SENSITIVE",
							"RECORD_COLUMN_SENSITIVE",
							"HINT_INVALID",
							"DRILL_PREFER_SENSITIVE",
						]
					: [],
			);
			expect(reads).toBe(1);
			reads = 0;
			const fields = drillModel(model).sources.s?.dimensions;
			for (const name of ["dd_bucket_second", "dd_distinct_different", "dd_value_least"])
				expect(fields?.[name] !== undefined).toBe(!marked);
			expect(reads).toBe(1);
		}
	});
});

describe("for every model of the world", () => {
	it("is valid: the world is of models a host could run", () => {
		expect(broken((model) => validateModel(model).map((issue) => issue.message))).toEqual([]);
	});

	it("marking one more member never opens a member that was sensitive", () => {
		const base = new Set(sensitiveNames(modelOf(new Set()), "s"));
		expect([...base]).toEqual([]);
		for (const one of IDS) {
			const before = new Set(
				declared(modelOf(new Set([one]))).filter((id) =>
					isSensitive(modelOf(new Set([one])), ...parts(id)),
				),
			);
			for (const two of IDS) {
				const model = modelOf(new Set([one, two]));
				const lost = [...before].filter((id) => !isSensitive(model, ...parts(id)));
				expect(lost).toEqual([]);
			}
		}
	});

	it("a drill's widened model changes nobody's answer: the same members are sensitive, to the same owners", () => {
		expect(
			broken((model) => {
				const wide = drillModel(model);
				return declared(model).filter(
					(id) =>
						JSON.stringify(sensitiveOwners(wide, ...parts(id))) !==
						JSON.stringify(sensitiveOwners(model, ...parts(id))),
				);
			}),
		).toEqual([]);
	});

	it("every field a drill adds stands for a member the model declares, or needs none", () => {
		expect(
			broken((model) => {
				const wide = drillModel(model);
				const own = new Set(declared(model));
				return Object.entries(wide.sources).flatMap(([source, def]) =>
					[...Object.keys(def.dimensions), ...Object.keys(def.measures)]
						.filter((name) => isDrillField(name))
						.map((name) => drillOwner(wide, memberIdOf(source, name)))
						.filter((owner): owner is string => owner !== undefined && !own.has(owner)),
				);
			}),
		).toEqual([]);
	});

	it("no field a drill adds shows, row by row, a column a sensitive member reads", () => {
		// A row's value of a measure, a distinct count's values and a number's bands show their
		// column; "is set" and a ratio's flag are tests of a row, and the key is only looked up by.
		const SHOWS = /^dd_(?:value|distinct|bucket)_/u;
		expect(
			broken((model) => {
				const wide = drillModel(model);
				return Object.entries(wide.sources).flatMap(([source, def]) =>
					Object.keys(def.dimensions)
						.filter((name) => SHOWS.test(name) && isSensitive(wide, source, name))
						.map((name) => memberIdOf(source, name)),
				);
			}),
		).toEqual([]);
	});

	it("a measure's column is shown row by row by a drill's own field only when the host keeps it back from nobody", () => {
		// With no dimension of its own to answer for it, the field is the library's alone: a
		// hidden field on the same column takes it away too.
		const OWN = /^dd_(?:value|distinct)_/u;
		expect(
			broken((model) => {
				const wide = drillModel(model);
				return Object.entries(wide.sources).flatMap(([source, def]) =>
					Object.entries(def.dimensions)
						.filter(([name]) => OWN.test(name))
						.filter(([, dim]) =>
							dimensionReads(wide, source, dim).some((c) => keptBack(model, c.source, c.column)),
						)
						.map(([name]) => memberIdOf(source, name)),
				);
			}),
		).toEqual([]);
	});

	it("a distinct count's values are listed only by a dimension the model declares on its column", () => {
		expect(
			broken((model) =>
				distinctCounts(model)
					.filter((at) => !listedByDeclared(model, at))
					.map((at) => at.id),
			),
		).toEqual([]);
	});

	it("a distinct count of a column no dimension names lists its values to nobody", () => {
		const bare: Model = {
			...modelOf(new Set()),
			sources: {
				lead: {
					table: "lead",
					in: "main",
					key: ["k"],
					measures: { people: { kind: "count", distinct: "email", merge: "none" } },
					dimensions: {},
				},
			},
		};
		const wide = drillModel(bare);
		expect(
			Object.keys(wide.sources["lead"]?.dimensions ?? {}).filter((n) => n.includes("distinct")),
		).toEqual([]);
		const query = {
			kind: "aggregate" as const,
			source: "lead",
			measures: [{ id: "m1" as const, measure: "lead.people" }],
		};
		expect(lineSemantics(wide, query, { steps: [] }).items).toMatchObject({
			ok: false,
			code: "DISTINCT_HIDDEN",
		});
	});

	it("a drill offers, and a records view defaults to, no sensitive or hidden field", () => {
		expect(
			broken((model) => {
				const wide = drillModel(model);
				return Object.keys(model.sources).flatMap((source) => {
					const offered = drillMembers(wide, source, () => true).flatMap(
						(id) => drillOwner(wide, id) ?? [],
					);
					const columns = recordDimensions(model, source).map((name) => memberIdOf(source, name));
					return [...offered, ...columns].filter((id) => {
						const [of, name] = parts(id);
						const def = model.sources[of]?.dimensions[name];
						return def?.hidden === true || isSensitive(model, of, name);
					});
				});
			}),
		).toEqual([]);
	});
});

describe("a column", () => {
	it("is sensitive exactly when a marked member marks it, a measure that only counts it included", () => {
		for (const marked of MARKS) {
			const model = modelOf(marked);
			const wrong = COLUMNS.filter((written) => {
				const owners = flagged(marked)
					.filter((entry) => marksOf(entry).includes(written))
					.map((entry) => idOf(entry));
				return (
					JSON.stringify(columnOwners(model, ...columnOf(written)).toSorted()) !==
					JSON.stringify(owners.toSorted())
				);
			});
			expect({ marked: [...marked], wrong }).toEqual({ marked: [...marked], wrong: [] });
		}
		// Not vacuous: a count of different values marks its column, and shows none of it.
		expect(columnOwners(modelOf(new Set(["s.different"])), "s", "a")).toEqual(["s.different"]);
		expect(isSensitive(modelOf(new Set(["s.different"])), "s", "plain")).toBe(true);
	});

	it("is never made sensitive by a mark on another source", () => {
		for (const marked of MARKS) {
			const model = modelOf(marked);
			const sources = new Set<string>(flagged(marked).map((entry) => entry.source));
			const crossed = COLUMNS.filter(
				(written) =>
					!sources.has(columnOf(written)[0]) &&
					columnOwners(model, ...columnOf(written)).length > 0,
			);
			expect({ marked: [...marked], crossed }).toEqual({ marked: [...marked], crossed: [] });
		}
		// A ref and a field shown as a joined name, marked: the joined label stays open.
		for (const id of ["s.joined", "s.titled"]) {
			const model = modelOf(new Set([id]));
			expect(isSensitive(model, "t", "label")).toBe(false);
			expect(sensitiveOwners(model, ...parts(id))).toEqual([id]);
		}
	});

	it("is kept back by `hidden` only as it always was: by a hidden dimension on that very column", () => {
		for (const id of IDS) {
			const hidden = new Set([id]);
			const model = modelOf(new Set(), hidden);
			const wrong = COLUMNS.filter(
				(written) => keptBack(model, ...columnOf(written)) !== hiddenOn(hidden, written),
			);
			expect({ hidden: id, wrong }).toEqual({ hidden: id, wrong: [] });
		}
		// Not vacuous, both ways: a hidden field keeps its column back, a hidden expression or
		// measure over a column does not.
		expect(keptBack(modelOf(new Set(), new Set(["s.plain"])), "s", "a")).toBe(true);
		expect(keptBack(modelOf(new Set(), new Set(["s.either"])), "s", "a")).toBe(false);
		expect(keptBack(modelOf(new Set(), new Set(["s.least"])), "s", "a")).toBe(false);
	});
});

describe("the order of a source's rows", () => {
	it("is never a sensitive field by default: a source's time orders its rows only when it is not", () => {
		for (const marked of MARKS) {
			const model = timed(marked);
			const order = recordOrder(model, "s");
			const expected = isSensitive(model, "s", "at") ? [] : [["at", "desc"]];
			expect({ marked: [...marked], order }).toEqual({ marked: [...marked], order: expected });
			expect(validateModel(model).map((issue) => issue.message)).toEqual([]);
		}
		// Not vacuous: a second field on the time's column, marked, takes the order away.
		expect(recordOrder(timed(new Set(["s.month"])), "s")).toEqual([]);
		expect(recordOrder(timed(new Set(["s.plain"])), "s")).toEqual([["at", "desc"]]);
	});

	it("is still a hidden time, as it was before sensitivity followed the column", () => {
		expect(recordOrder(timed(new Set(), new Set(["s.at"])), "s")).toEqual([["at", "desc"]]);
	});
});

describe("the world", () => {
	it("holds every kind of member: each dimension kind, each measure kind, a join and a name", () => {
		const kinds = ENTRIES.map((entry) =>
			"dimension" in entry ? entry.dimension.kind : entry.measure.kind,
		);
		expect([...new Set(kinds)].toSorted()).toEqual([
			"avg",
			"bucket",
			"count",
			"expr",
			"max",
			"min",
			"number",
			"percentile",
			"ratio",
			"ref",
			"string",
			"sum",
			"time",
		]);
		expect(ENTRIES.map((entry) => idOf(entry))).toEqual(IDS);
	});
});
