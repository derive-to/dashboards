import {
	dimensionValueType,
	mergesBySum,
	parseMemberId,
	resolveDimension,
	resolveMeasure,
	shownAsMember,
} from "../model/member";
import type { Better, DimensionDef, MeasureDef, Model } from "../model/types";
import { idRole } from "../query/alias";
import { formulaRefs } from "../query/formulas";
import type { FormulaNode, WireQuery, WrittenAs } from "../query/types";
import { calcAddsUp } from "./additive";
import type { ColumnRole, RecordColumn, ResultColumn } from "./types";

type ColumnType = ResultColumn["type"];

/** "createdAt" reads "Created at", and "form_answers" reads "Form answers". */
const words = (name: string) => {
	const spaced = name
		.replaceAll(/_+/gu, " ")
		.trim()
		.replaceAll(/([a-z0-9])([A-Z])/gu, (_, a: string, b: string) => `${a} ${b.toLowerCase()}`);
	return spaced.charAt(0).toUpperCase() + spaced.slice(1);
};

/** A member's label: the model's, or its name in words. */
export function memberLabel(id: string, label?: string): string {
	return label ?? words(parseMemberId(id)?.name ?? id);
}

/** Which way is better, as its owner says it: a measure's definition or a calc's own entry. */
const betterOf = (said: { better?: Better } | undefined): { better?: Better } =>
	said?.better === undefined ? {} : { better: said.better };

/** Whether a measure is over an `elapsed` alone: its values are the microseconds between two times. */
const overElapsed = (def: MeasureDef | undefined) =>
	def !== undefined && "of" in def && typeof def.of === "object" && "elapsed" in def.of;

/** What a measure's values count: an elapsed's microseconds, or the model's unit. */
function unitOf(def: MeasureDef | undefined): string | undefined {
	if (overElapsed(def)) return "microsecond";
	return def !== undefined && "unit" in def ? def.unit : undefined;
}

/**
 * How a measure's values read: its unit, a ratio the model reads as a percent of one, a
 * duration in seconds, or, over an `elapsed` alone, a duration in the microseconds it counts,
 * whether or not the model says so.
 */
function readsAs(def: MeasureDef | undefined) {
	const unit = unitOf(def);
	const format = def !== undefined && "format" in def ? def.format : undefined;
	// A ratio, or any measure the model says is a share of one.
	const percent = format === "percent";
	const duration = format === "duration" || overElapsed(def);
	return {
		...(unit === undefined ? {} : { unit }),
		...(percent ? { format: "percent" as const, fraction: true as const } : {}),
		...(duration ? { format: "duration" as const } : {}),
		...betterOf(def),
	};
}

/** A measure's cell type: counts are integers, percentiles float, the rest as declared. */
function measureType(model: Model, source: string, def: MeasureDef): ColumnType {
	if (def.kind === "count") return "int";
	if (def.kind === "percentile") return "float";
	if (def.kind === "ratio") {
		const operands = [def.numerator, def.denominator].map(
			(name) => model.sources[source]?.measures[name],
		);
		const float = operands.some(
			(m) => m === undefined || measureType(model, source, m) === "float",
		);
		return float ? "float" : "decimal";
	}
	if (def.numeric === "float") return "float";
	// A sum, least or most of whole numbers is a whole number (its cells are ints): a count
	// kept in a column steps in whole numbers on an axis, never 0.75 of a task.
	const whole = def.kind !== "avg" && def.numeric.scale === 0;
	return whole ? "int" : "decimal";
}

/** A dimension column's type: the value type its dimension holds (`dimensionValueType`). */
const dimensionType = (def: DimensionDef | undefined): ColumnType =>
	def === undefined ? "string" : dimensionValueType(def);

/** A calc is exact only when every operand is exact (any float operand makes it float). */
function formulaType(node: FormulaNode, types: ReadonlyMap<string, ColumnType>): ColumnType {
	if ("lit" in node) return "decimal";
	if ("ref" in node) return types.get(node.ref) === "float" ? "float" : "decimal";
	return node.args.some((arg) => formulaType(arg, types) === "float") ? "float" : "decimal";
}

/** How a column's values read, and whether each is a change: what a calc that only reads the column takes. */
type Reading = Pick<
	ResultColumn,
	"unit" | "format" | "fraction" | "signed" | "places" | "durationUnit"
>;

/** The parts of a column that say how its values read; none of an entry the query lacks. */
function readingOf(column: { [K in keyof Reading]?: Reading[K] | undefined } | undefined): Reading {
	return {
		...(column?.format === undefined ? {} : { format: column.format }),
		...(column?.signed === true ? { signed: true as const } : {}),
		...(column?.unit === undefined ? {} : { unit: column.unit }),
		...(column?.fraction === true ? { fraction: true as const } : {}),
	};
}

/** How a person asked an entry to be written, where they did; a calc's own is over its entry's. */
const writtenOf = (entry: WrittenAs | undefined): WrittenAs => ({
	...(entry?.places === undefined ? {} : { places: entry.places }),
	...(entry?.durationUnit === undefined ? {} : { durationUnit: entry.durationUnit }),
});

/** The one unit every ref with a unit has, for a currency calc; none when they differ. */
function sharedUnit(node: FormulaNode, read: ReadonlyMap<string, Reading>): string | undefined {
	const found = new Set(formulaRefs(node).flatMap((r) => read.get(r.ref)?.unit ?? []));
	return found.size === 1 ? [...found][0] : undefined;
}

/** What a formula's value is in, read from its shape: a figure, an entry's terms, or not known. */
type Shape = "figure" | Reading | undefined;

/** Two readings in the same terms: the same format, unit and fraction. */
const sameTerms = (a: Reading, b: Reading) =>
	a.format === b.format && a.unit === b.unit && a.fraction === b.fraction;

/**
 * How a typed formula with no format reads, by its shape. A ratio of entries in the same terms
 * is a share of one, and that times 100 a percent; a sum or difference of like entries, or an
 * entry scaled by a figure, reads as the entry does. Anything else reads as a plain number.
 */
function shapeOf(node: FormulaNode, read: ReadonlyMap<string, Reading>): Shape {
	if ("lit" in node) return "figure";
	if ("ref" in node) return termsOf(read.get(node.ref));
	if (node.op === "abs") return shapeOf(node.args[0], read);
	const [a, b] = node.args.map((arg) => shapeOf(arg, read));
	if (a === undefined || b === undefined) return undefined;
	if (a === "figure" || b === "figure") return scaledShape(node, a, b);
	return pairShape(node.op, a, b);
}

/** The terms an entry reads in: its format, unit and fraction, without its sign or places. */
function termsOf(entry: Reading | undefined): Reading {
	const { format, unit, fraction } = readingOf(entry);
	return {
		...(format === undefined ? {} : { format }),
		...(unit === undefined ? {} : { unit }),
		...(fraction === undefined ? {} : { fraction }),
	};
}

type Binary = Extract<FormulaNode, { args: readonly [FormulaNode, FormulaNode] }>;

/** An entry and a figure: scaled, the entry's terms; a share of one times 100, a percent. */
function scaledShape(node: Binary, a: "figure" | Reading, b: "figure" | Reading): Shape {
	const entry = a === "figure" ? b : a;
	if (entry === "figure") return "figure";
	const hundred = node.args.some((n) => "lit" in n && n.lit === 100);
	if (node.op === "*" && hundred && entry.fraction === true) return { format: "percent" };
	// A figure over an entry is in no terms the entry has.
	return node.op === "/" && a === "figure" ? undefined : entry;
}

/** Two entries: in like terms, a ratio is a share of one and a sum or difference keeps them. */
function pairShape(op: Binary["op"], a: Reading, b: Reading): Shape {
	if (!sameTerms(a, b)) return undefined;
	if (op === "/") return { format: "percent", fraction: true };
	return op === "*" ? undefined : a;
}

/** A typed formula's reading from its shape, where its shape says more than a plain number. */
function shapeReading(node: FormulaNode, read: ReadonlyMap<string, Reading>): Reading {
	const shape = shapeOf(node, read);
	return shape === undefined || shape === "figure" ? {} : shape;
}

/**
 * The entry a calc with no format reads as, where it reads as one: the entry it is a reference
 * to, or, where it reads no entry, the one it was typed in the terms of (`readsAs`).
 */
function readsAsEntry(
	calc: NonNullable<WireQuery["calc"]>[number],
	read: ReadonlyMap<string, Reading>,
): { entry: Reading | undefined } | undefined {
	if (calc.format !== undefined) return undefined;
	if ("ref" in calc.formula) return { entry: read.get(calc.formula.ref) };
	const like = calc.readsAs === undefined ? undefined : read.get(calc.readsAs);
	return like !== undefined && formulaRefs(calc.formula).length === 0 ? { entry: like } : undefined;
}

/**
 * How a calc's values read, from how the entries before it do (`read`).
 *
 * A calc that is one reference is that entry's value in some row: the group's own, the total's,
 * its bucket's or the period before's. Where it states no format, it reads as the entry does:
 * its unit, its percent of one, its duration, and with a sign only where the entry is itself a
 * change. A value of the period before is a value, not a change from it.
 *
 * Any other calc reads as it says: its format, a currency in the one unit its entries share,
 * and with its sign where it sets the period before against something (a change, a difference).
 */
function calcReading(
	calc: NonNullable<WireQuery["calc"]>[number],
	read: ReadonlyMap<string, Reading>,
): Reading {
	const { formula, format } = calc;
	const same = readsAsEntry(calc, read);
	if (same !== undefined)
		return { ...readingOf(same.entry), ...writtenOf(same.entry), ...writtenOf(calc) };
	const change = !("ref" in formula) && formulaRefs(formula).some((r) => r.of === "previous");
	const signed = change ? (true as const) : undefined;
	// A formula a person typed with no format reads in the terms its shape implies.
	if (format === undefined)
		return { ...shapeReading(formula, read), ...readingOf({ signed }), ...writtenOf(calc) };
	const unit = format === "currency" ? sharedUnit(formula, read) : undefined;
	return { ...readingOf({ format, unit, signed }), ...writtenOf(calc) };
}

/**
 * The dimension columns: a member reached through a join is named by the join ("Assignee");
 * two columns through one join would both read "Artifact", so each is named by its field too.
 */
function dimensionColumns(model: Model, query: WireQuery): ResultColumn[] {
	const resolvedDims = (query.dimensions ?? []).map((d) => ({
		d,
		resolved: resolveDimension(model, query.source, d.member),
	}));
	const perJoin = new Map<string, number>();
	for (const { resolved } of resolvedDims)
		if (resolved?.join !== undefined)
			perJoin.set(resolved.join, (perJoin.get(resolved.join) ?? 0) + 1);
	return resolvedDims.map(({ d, resolved }): ResultColumn => {
		const shown = shownMember(model, query.source, d.member, resolved);
		const own = memberLabel(shown.member, shown.label);
		const join = resolved?.join;
		const label =
			join === undefined
				? own
				: (perJoin.get(join) ?? 0) > 1
					? `${words(join)} ${own.toLowerCase()}`
					: words(join);
		return {
			id: d.id,
			role: "dimension",
			// The entry's own name, where the query gives it one.
			label: d.label ?? label,
			type: dimensionType(resolved?.dimension),
			member: d.member,
			...declaredValues(resolved?.dimension),
		};
	});
}

/** The member a column is named by: its own, or for one `shownAs` another, what it shows (a name). */
function shownMember(
	model: Model,
	source: string,
	member: string,
	resolved: ReturnType<typeof resolveDimension>,
): { member: string; label: string | undefined } {
	const shown = shownAsMember(model, source, member);
	if (shown === undefined) return { member, label: resolved?.dimension.label };
	return { member: shown, label: resolveDimension(model, source, shown)?.dimension.label };
}

/** The values a string dimension declares, for a chart to colour by; none for a lookup or a free field. */
function declaredValues(def: DimensionDef | undefined): { values?: readonly string[] } {
	const values = def?.kind === "string" ? def.values : undefined;
	return values === undefined || values === "lookup" ? {} : { values };
}

/**
 * What a column is: its `role`, or for a column that has none, what its id names. Every answer
 * this release makes carries roles; one made a release back does not, and a browser can meet it
 * while a deploy rolls out, so every reader asks here and none reads the id itself.
 */
export function roleOf(column: { id: string; role?: ColumnRole }): ColumnRole {
	return column.role ?? idRole(column.id);
}

/**
 * The columns of a query's rows, in row order: the time bucket, the dimensions, the measures
 * and the calcs. Labels come from the model; a member reached through a join is named by the
 * join ("Assignee"), since the joined source's own label ("Name") would be ambiguous.
 */
export function resultColumns(model: Model, query: WireQuery): ResultColumn[] {
	const grain = query.time?.grain;
	const bucket: ResultColumn[] =
		grain === undefined || query.time === undefined
			? []
			: [
					{
						id: "t",
						role: "time",
						label: words(grain),
						type: "time",
						member: query.time.dimension,
						grain,
					},
				];
	const dimensions = dimensionColumns(model, query);
	const measures = query.measures.map((m): ResultColumn => {
		const def = resolveMeasure(model, query.source, m.measure);
		return {
			id: m.id,
			role: "measure",
			label: m.label ?? memberLabel(m.measure, def?.label),
			type: def === undefined ? "float" : measureType(model, query.source, def),
			...readsAs(def),
			...(def !== undefined && "numeric" in def && def.format === "fixed" && def.numeric !== "float"
				? { places: def.numeric.scale }
				: {}),
			...writtenOf(m),
			additive: def !== undefined && mergesBySum(def),
		};
	});
	const adds = new Map(measures.map((c) => [c.id, c.additive === true]));
	const types = new Map(measures.map((c) => [c.id, c.type]));
	const read = new Map(
		measures.map((c): [string, Reading] => [c.id, { ...readingOf(c), ...writtenOf(c) }]),
	);
	const calcs = (query.calc ?? []).map((c, i): ResultColumn => {
		const type = formulaType(c.formula, types);
		types.set(c.id, type);
		const additive = calcAddsUp(c.formula, adds);
		adds.set(c.id, additive);
		const reading = calcReading(c, read);
		read.set(c.id, reading);
		return {
			id: c.id,
			role: "calc",
			label: c.label ?? `Calc ${i + 1}`,
			type,
			additive,
			...betterOf(c),
			...reading,
		};
	});
	return [...bucket, ...dimensions, ...measures, ...calcs];
}

/** The columns of a records page, by member id: each labelled and typed from the model. */
export function recordColumns(
	model: Model,
	source: string,
	ids: readonly string[],
): RecordColumn[] {
	return ids.map((id) => {
		const resolved = resolveDimension(model, source, id);
		return {
			member: id,
			label: memberLabel(id, resolved?.dimension.label),
			type: dimensionType(resolved?.dimension),
		};
	});
}
