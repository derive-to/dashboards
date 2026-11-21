import { EngineError } from "../../error/refusal";
import { fold } from "../../value/casefold";
import { refuseNaN } from "../nan";
import type { Level, LevelRead, Reads } from "../reader";
import type { Decoded } from "../shape";
import { type Asking, checked } from "./ask";
import { decodedFrom, inColumn, intOf, keptCells, plainOf } from "./cells";
import { emptyCell, type Planned } from "./measures";
import type { Query } from "./query";
import type { GroupedRead, HostCell, ReadFilter, ReadMeasure, ReadOrder } from "./request";

type Shape = { bucket: boolean; keys: number };

/** Where each measure's aggregates start among the request's measures. */
const startsOf = (measures: readonly Planned[]) =>
	measures.map((_m, i) => measures.slice(0, i).reduce((n, m) => n + m.aggregates.length, 0));

/** A row of the host's answer as a decoded level row: a "ci" key is its label's fold. */
function decodeRow(q: Query, shape: Shape, row: readonly HostCell[]): Decoded {
	const at = shape.bucket ? 1 : 0;
	const shown = Array.from({ length: shape.keys }, (_v, i) =>
		inColumn(q.dims[i]?.member ?? "", () => plainOf(row[at + i])),
	);
	const key = shown.map((v, i) => (typeof v === "string" && q.ci[i] === true ? fold(v) : v));
	const starts = startsOf(q.measures).map((s) => s + at + shape.keys);
	const cells = q.measures.map((m, i) => {
		const start = starts[i] ?? 0;
		return inColumn(m.member, () => m.decode(row.slice(start, start + m.aggregates.length)));
	});
	const raw = row.slice(at + shape.keys);
	const bucket = shape.bucket ? inColumn("bucket", () => plainOf(row[0])) : null;
	return { bucket, key, shown, cells, raw };
}

/**
 * Other as the total less the kept groups, measure by measure from their aggregate cells,
 * when every measure can be subtracted (`Planned.less`); else undefined.
 */
export function lessKept(q: Query): Reads["lessKept"] {
	const less = q.measures.map((m) => m.less);
	if (!less.every((l) => l !== undefined)) return undefined;
	const starts = startsOf(q.measures);
	// A custom level's `raw` is the host's cells of its measures (`decodeRow` above).
	const of = (raw: readonly unknown[], i: number) =>
		keptCells(raw, starts[i] ?? 0, q.measures[i]?.aggregates.length ?? 0);
	return (total, kept) => ({
		...total,
		cells: less.map((l, i) =>
			l(
				of(total.raw, i),
				kept.map((k) => of(k, i)),
			),
		),
	});
}

/** The order a level ranks by, each measure at its one aggregate. */
function orderOf(q: Query, level: Level): { order?: ReadOrder[] } {
	if (level.order === undefined) return {};
	const starts = startsOf(q.measures);
	const order = level.order.map(
		(o): ReadOrder =>
			"dimension" in o.by ? o : { by: { measure: starts[o.by.measure] ?? 0 }, dir: o.dir },
	);
	return { order };
}

/** The grouped read of one level. Ungrouped and `nonEmpty`, it also counts the rows. */
function requestOf(q: Query, level: Level, shape: Shape): GroupedRead {
	if (level.totals === true) throw new TypeError("A custom source reads totals as a level.");
	const counted = level.nonEmpty === true && !shape.bucket && shape.keys === 0;
	const restrict =
		level.restrict === undefined ? {} : { restrict: { fields: q.dims, ...level.restrict } };
	const { bucket, ...base } = q.base;
	return {
		...base,
		dimensions: q.dims.slice(0, shape.keys),
		...(shape.bucket && bucket !== undefined ? { bucket } : {}),
		measures: [...q.aggregates, ...(counted ? [{ kind: "count" as const }] : [])],
		...restrict,
		...orderOf(q, level),
		...(level.take === undefined ? {} : { limit: level.take }),
	};
}

/** The one row of an ungrouped read: the aggregate over no rows when none matched, unless `nonEmpty`. */
function onlyRow(
	q: Query,
	level: Level,
	request: GroupedRead,
	rows: readonly (readonly HostCell[])[],
) {
	if (rows.length > 1)
		throw new EngineError("ANSWER_INVALID", "The custom source answered two rows for no group.");
	const [only] = rows;
	// Ungrouped and nonEmpty, the request ends with the rows counted: none is no row.
	if (level.nonEmpty === true && (only === undefined || intOf(only.at(-1)) === 0n)) return [];
	const shape = { bucket: false, keys: 0 };
	return [decodeRow(q, shape, only ?? request.measures.map((m) => emptyCell(m)))];
}

/** The rows holding NaN in any of these decimal columns. */
const nanWhere = (columns: readonly string[]): ReadFilter => ({
	any: columns.map((column) => ({ column, op: "equals" as const, values: ["NaN"] })),
});

/**
 * One level, one grouped read: the host's rows, checked for width and decoded. With `nan`,
 * the read also counts the rows holding NaN in those decimal columns, in every group: `nan`
 * of the answer is the count over every row the level reads.
 */
export async function levelOf(
	ask: Asking,
	q: Query,
	level: Level,
	nan?: readonly string[],
): Promise<LevelRead & { nan?: bigint }> {
	const shape = {
		bucket: level.bucket && q.base.bucket !== undefined,
		keys: level.keys ? q.dims.length : 0,
	};
	const request = requestOf(q, level, shape);
	const counts: ReadMeasure[] = nan === undefined ? [] : [{ kind: "count", where: nanWhere(nan) }];
	checked(ask);
	const answered = await ask.source.answer(
		{ ...request, measures: [...request.measures, ...counts] },
		ask.context,
	);
	const width = (shape.bucket ? 1 : 0) + shape.keys + request.measures.length + counts.length;
	if (answered.some((row) => row.length !== width))
		throw new EngineError(
			"ANSWER_INVALID",
			`The custom source answered a read of "${request.source.name}" with a row that does not have ${width} cells: [bucket?, ...dimensions, ...measures].`,
		);
	const rows = answered.map((row) => row.slice(0, width - counts.length));
	const counted =
		nan === undefined ? {} : { nan: answered.reduce((n, row) => n + intOf(row.at(-1)), 0n) };
	if (!shape.bucket && shape.keys === 0)
		return {
			rows: decodedFrom(request.source.name, "grouped read", () =>
				onlyRow(q, level, request, rows),
			),
			...counted,
		};
	const decoded = decodedFrom(request.source.name, "grouped read", () =>
		rows.map((row) => decodeRow(q, shape, row)),
	);
	return { rows: decoded, ...counted };
}

/**
 * Refuses when a decimal column the measures read holds NaN in any row the query reads,
 * whichever group it falls in: one read of those rows, counted, when no level counts them.
 */
export async function checkNaN(ask: Asking, q: Query, columns: readonly string[]): Promise<void> {
	const { bucket: _bucket, ...base } = q.base;
	checked(ask);
	const [row] = await ask.source.answer(
		{ ...base, dimensions: [], measures: [{ kind: "count", where: nanWhere(columns) }] },
		ask.context,
	);
	refuseNaN(row === undefined ? 0 : intOf(row[0]));
}
