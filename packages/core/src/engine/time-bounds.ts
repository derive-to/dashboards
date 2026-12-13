import { answerInvalid, EngineError } from "../error/refusal";
import { epochDayLabel } from "../time/bucket";
import { INSTANTS, isInstant, MICROS_PER_DAY, type Micros } from "../time/instant";
import { timeValue } from "../time/stored";
import type { ReadSession } from "../types/source";
import { wholeNumber } from "../value/stored";
import type { Build } from "./build";
import type { Dialect } from "./dialect";
import { instantSql } from "./members";
import { postgres } from "./postgres";
import { read } from "./read";
import { type Fragment, ident, sql } from "./sql";
import { type SqlSelection, sqlSelection } from "./sql-reader";
import { factTime, type TimeDim } from "./time";

type Request = SqlSelection & { dimension: string };

function extrema(b: Build, dim: TimeDim, rows: Fragment): Fragment {
	const { dialect } = b;
	const column = ident("s", dim.column);
	const from = sql`FROM (${rows}) s WHERE ${column} IS NOT NULL`;
	const first = sql`min(${column})`;
	const last = sql`max(${column})`;
	const pair = (lo: Fragment, hi: Fragment) =>
		sql`SELECT ${dialect.cast(lo, "text")}, ${dialect.cast(hi, "text")}`;
	if (dim.storage === "date") {
		return sql`${pair(dialect.dateEpochDay(first), dialect.dateEpochDay(last))} ${from}
			HAVING ${first} IS NULL OR (${first} >= DATE '0001-01-01' AND ${last} < DATE '10000-01-01')`;
	}
	if (dim.storage === "timestamptz") {
		return sql`${pair(dialect.timestamptzMicros(first), dialect.timestamptzMicros(last))} ${from}
			HAVING ${first} IS NULL OR (${first} >= CAST(${INSTANTS.fromText} AS timestamptz) AND ${last} < CAST(${INSTANTS.toText} AS timestamptz))`;
	}
	const raw =
		typeof dim.storage === "object" && "timestamp" in dim.storage
			? sql`DISTINCT ${column}`
			: column;
	const instant = instantSql(b, "v", dim);
	return sql`${pair(sql`min(tick)`, sql`max(tick)`)} FROM (
		SELECT ${instant} AS tick FROM (SELECT ${raw} ${from}) v OFFSET 0
	) instants HAVING count(*) = count(tick)`;
}

/**
 * Inclusive first and last instants of a fact time dimension over a SQL selection.
 * No observations (including all nulls) give undefined. An unread time refuses the bounds.
 */
export async function sqlTimeBounds(
	input: Request,
	session: ReadSession,
	dialect: Dialect = postgres,
): Promise<{ first: Micros; last: Micros } | undefined> {
	const dim = factTime(input, input.source, input.dimension);
	const { base, rows: selected, unread } = await sqlSelection(input, session, dialect);
	const invalid = () =>
		new EngineError("RANGE_INVALID", "The time bounds include an unread value.");
	if (unread.length > 0) throw invalid();
	// Keep the aggregate inside the visibility CTEs so Postgres can use both ends of a time index.
	const rows = await read(base, sql`SELECT * FROM (${extrema(base.b, dim, selected)}) bounds`);
	if (rows.length === 0) throw invalid();
	const [row] = rows;
	if (rows.length !== 1 || row?.length !== 2)
		throw answerInvalid(input.dimension, "Expected two time bounds.");
	if (row[0] === null && row[1] === null) return undefined;
	const decode = (raw: unknown) => {
		if (typeof raw !== "string")
			throw answerInvalid(input.dimension, "Expected a time bound as text.");
		const n = wholeNumber(raw);
		if (n === undefined || !isInstant(dim.storage === "date" ? n * MICROS_PER_DAY : n))
			throw invalid();
		if (dim.storage !== "date") return n;
		const value = timeValue("date", epochDayLabel(Number(n)), input.calendar);
		if (value === null) throw invalid();
		return value;
	};
	const first = decode(row[0]);
	const last = decode(row[1]);
	if (last < first) throw answerInvalid(input.dimension, "Reversed time bounds.");
	return { first, last };
}
