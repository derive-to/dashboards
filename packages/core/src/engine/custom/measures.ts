import { EngineError } from "../../error/refusal";
import type { MeasureDef, Numeric } from "../../model/types";
import { exprLinearTerms } from "../../model/validate/expr";
import type { Cell, WireQuery } from "../../query/types";
import { cellOf, divide, exactNum, numOf } from "../../result/number";
import { bound, queryMeasures } from "../measure";
import { countLess, exactOf, floatOf, intOf, type Less, sumLess } from "./cells";
import { exprOf } from "./fields";
import type { HostCell, ReadFilter, ReadMeasure, ReadOperand } from "./request";
import { type Binding, boundFilter } from "./seen";

type WireFilter = NonNullable<WireQuery["filters"]>;

/** A query measure as aggregates the host computes, and how their cells become its cell. */
export type Planned = {
	/** The measure's id, to name it when the host answers it wrongly. */
	member: string;
	aggregates: ReadMeasure[];
	decode: (cells: readonly HostCell[]) => Cell;
	/** Whether the store can rank by it: its first aggregate is the measure itself. */
	ranks: boolean;
	/** Its cell over the rows some groups leave out, from its cells over all and theirs. */
	less?: Less;
};

/** A measure planned before it is named. */
type Plan = Omit<Planned, "member">;
type OfMeasure = Extract<MeasureDef, { of: unknown }>;
/** `counted`: an exact sum also counts its values, so it can be subtracted (`sumLess`). */
type Ctx = { at: Binding; source: string; line: WireFilter | undefined; counted: boolean };

/** What a measure aggregates: an exact number's linear terms, else its column or expression. */
function operandOf(ctx: Ctx, def: OfMeasure, numeric: Numeric): ReadOperand {
	if (numeric !== "float") return { terms: exprLinearTerms(def.of) };
	return typeof def.of === "string"
		? { column: def.of }
		: { expr: exprOf(ctx.at.model, ctx.source, def.of) };
}

/** The measure's own where and the query line's filter, bound on the fact's rows. */
function whereOf(ctx: Ctx, def: { where?: WireFilter }): { where?: ReadFilter } {
	const parts = [def.where, ctx.line].flatMap((f) => {
		const ok = bound(f);
		return ok === undefined ? [] : [boundFilter(ctx.at, ctx.source, ok)];
	});
	const [only] = parts;
	if (only === undefined) return {};
	return { where: parts.length === 1 ? only : { all: parts } };
}

const count = ([c]: readonly HostCell[]): Cell => ({ t: "int", v: intOf(c ?? 0).toString() });
const float = ([c]: readonly HostCell[]): Cell => floatOf(c);

const exact =
	(scale: number) =>
	([c]: readonly HostCell[]): Cell => {
		const n = exactOf(c, scale);
		return n === null ? null : cellOf(exactNum(n, scale), false);
	};

/** An average: the sum of the values over their count, exactly when the values are exact. */
const average =
	(numeric: Numeric) =>
	([s, c]: readonly HostCell[]): Cell => {
		const n = intOf(c ?? 0);
		if (numeric === "float") {
			const sum = floatOf(s);
			return sum === null || n === 0n ? null : sum / Number(n);
		}
		const sum = exactOf(s, numeric.scale);
		if (sum === null || n === 0n) return null;
		return cellOf(divide(exactNum(sum, numeric.scale), exactNum(n, 0)), true);
	};

function ofPlan(ctx: Ctx, def: Exclude<OfMeasure, { kind: "ratio" }>): Plan {
	const where = whereOf(ctx, def);
	if (def.kind === "percentile") {
		const of = operandOf(ctx, def, "float");
		return {
			aggregates: [{ kind: "percentile", of, p: def.p, ...where }],
			decode: float,
			ranks: false,
		};
	}
	const { numeric } = def;
	const of = operandOf(ctx, def, numeric);
	if (def.kind === "avg") {
		const aggregates: ReadMeasure[] = [
			{ kind: "sum", of, numeric, ...where },
			{ kind: "count", of, numeric, ...where },
		];
		return { aggregates, decode: average(numeric), ranks: false };
	}
	const decode = numeric === "float" ? float : exact(numeric.scale);
	const aggregate: ReadMeasure = { kind: def.kind, of, numeric, ...where };
	if (def.kind !== "sum" || numeric === "float" || !ctx.counted)
		return { aggregates: [aggregate], decode, ranks: true };
	const aggregates: ReadMeasure[] = [aggregate, { kind: "count", of, numeric, ...where }];
	const counted = ([s, c]: readonly HostCell[]) =>
		intOf(c ?? 0) === 0n ? null : decode([s ?? null]);
	return { aggregates, decode: counted, ranks: true, less: sumLess(numeric.scale) };
}

function planOf(ctx: Ctx, def: MeasureDef): Plan {
	if (def.kind === "ratio") return ratio(ctx, def);
	if (def.kind !== "count") return ofPlan(ctx, def);
	const distinct = def.distinct === undefined ? {} : { distinct: def.distinct };
	return {
		aggregates: [{ kind: "count", ...distinct, ...whereOf(ctx, def) }],
		decode: count,
		ranks: true,
		// A distinct count of the rows left out is not the difference of distinct counts.
		...(def.distinct === undefined ? { less: countLess } : {}),
	};
}

/** A ratio reads both operands' aggregates; its cell is their quotient. */
function ratio(ctx: Ctx, def: Extract<MeasureDef, { kind: "ratio" }>): Plan {
	const operand = (name: string) => {
		const found = ctx.at.model.sources[ctx.source]?.measures[name];
		if (found === undefined)
			throw new EngineError("MEASURE_UNKNOWN", `There is no measure "${name}".`);
		return planOf(ctx, found);
	};
	const [n, d] = [operand(def.numerator), operand(def.denominator)];
	const width = n.aggregates.length;
	const decode = (cells: readonly HostCell[]): Cell => {
		const [x, y] = [numOf(n.decode(cells.slice(0, width))), numOf(d.decode(cells.slice(width)))];
		return x === null || y === null ? null : cellOf(divide(x, y), true);
	};
	return { aggregates: [...n.aggregates, ...d.aggregates], decode, ranks: false };
}

/**
 * Every measure of a query, planned: each line's filter narrows its rows with the measure's own.
 * `counted`: exact sums count their values too, so Other can be the total less the kept groups.
 */
export function planMeasures(at: Binding, query: WireQuery, counted = false): Planned[] {
	return queryMeasures(at, query).map((m) => ({
		...planOf({ at, source: query.source, line: m.line, counted }, m.def),
		member: m.member,
	}));
}

/** The cell an aggregate has over no rows: a count is zero, anything else no value. */
export const emptyCell = (m: ReadMeasure): HostCell => (m.kind === "count" ? 0 : null);
