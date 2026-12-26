import type { DatePart } from "../model/types";
import type { Calendar, Grain } from "../query/types";
import { foldingPairs } from "../value/casefold";
import type { Dialect, SqlType } from "./dialect";
import { compilePostgres, type Fragment, keyword, sql } from "./sql";
import {
	fieldsValid,
	offsetValid,
	resolveNaive,
	SHAPE_NAIVE,
	SHAPE_WITH_OFFSET,
	toMicros,
} from "./time-sql";

/** The function `check` requires, installed from `foldFunctionSql()`: core's fold table in SQL. */
export const FOLD_FUNCTION = "derive_dashboards_fold";

const quote = (text: string) => `'${text.replaceAll("'", "''")}'`;

/** Every character looked up in the fold table. Simple folding maps one code point to one, so `translate` does it. */
function translated(): string {
	const pairs = foldingPairs();
	const from = pairs.map(([a]) => String.fromCodePoint(a)).join("");
	const to = pairs.map(([, b]) => String.fromCodePoint(b)).join("");
	return `translate(value COLLATE "C", ${quote(from)}, ${quote(to)})`;
}

const foldDdl = (attributes: string, body: string) =>
	[
		`CREATE OR REPLACE FUNCTION ${FOLD_FUNCTION}(value text) RETURNS text`,
		`LANGUAGE sql ${attributes} PARALLEL SAFE`,
		`RETURN ${body};`,
	].join("\n");

/**
 * Plain ASCII: as many bytes as characters. That holds in UTF-8 alone, where character 233 takes
 * two bytes; a database that stores bytes as they come (SQL_ASCII) counts every byte as one.
 */
const PLAIN_ASCII = "octet_length(chr(233)) = 2 AND octet_length(value) = char_length(value)";

/**
 * The DDL for the fold function. Folding plain ASCII is lowercasing it; only other text pays for
 * the table. It is not STRICT: Postgres would not inline a
 * strict function with this body. Null stays null through the expression.
 */
export const foldFunctionSql = (): string =>
	foldDdl(
		"IMMUTABLE",
		`CASE WHEN ${PLAIN_ASCII} THEN lower(value COLLATE "C") ELSE ${translated()} END`,
	);

/** The DDL before the ASCII shortcut: the same answers, slower. Run it to go back. */
export const tableOnlyFoldFunctionSql = (): string => foldDdl("IMMUTABLE STRICT", translated());

const TYPES: Record<SqlType, string> = {
	text: "text",
	float: "double precision",
	boolean: "boolean",
	numeric: "numeric",
	bigint: "bigint",
	date: "date",
	timestamp: "timestamp",
	timestamptz: "timestamptz",
};

const micros = (value: Fragment) => sql`(extract(epoch FROM ${value}) * 1000000)::bigint`;

const EPOCH_DATE = sql`DATE '1970-01-01'`;

function monthsBack(date: Fragment, grain: "quarter" | "year", calendar: Calendar): Fragment {
	const since = sql`((extract(month FROM ${date})::int - ${calendar.fiscalYearStartMonth}::int + 12) % 12)`;
	return grain === "year" ? since : sql`(${since} % 3)`;
}

/** Days past every date Postgres holds (4713 BC is day -2,440,588), so `/` rounds down. */
const SHIFT = 7_000_000;

/**
 * The epoch day of the week a day falls in, reading the day once: 1970-01-01 is a Thursday
 * (ISO day 4), so a day is `(d + 4 - weekStart) mod 7` days past its week's first, and that
 * first is `7 * floor((d + k) / 7) - k`, with `k` that offset taken in 0..6.
 */
function weekDay(epochDay: Fragment, weekStart: number): Fragment {
	const k = keyword(String(((((4 - weekStart) % 7) + 7) % 7) + SHIFT));
	return sql`(7 * ((CAST(${epochDay} AS bigint) + ${k}) / 7) - ${k})`;
}

const DATE_PARTS: Record<DatePart, string> = {
	year: "year",
	quarter: "quarter",
	month: "month",
	week: "week",
	day: "day",
	hour: "hour",
	dow: "dow",
};

/**
 * A null test of an expression without statistics is estimated to hold for 99.5% of rows, where
 * the test itself would be counted again: 0.5% for an equality, a third for an order. It is
 * true exactly where the test is: `nullif` makes false null, and an unknown test stays null.
 */
const recheck = (test: Fragment) => sql`(nullif(${test}, FALSE) IS NOT NULL)`;

export const postgres: Dialect = {
	id: "postgres",
	groupingSets: true,
	compile: compilePostgres,
	cast: (value, type) => sql`CAST(${value} AS ${keyword(TYPES[type])})`,
	fold: (text) => sql`${keyword(FOLD_FUNCTION)}(${text})`,
	foldOnto: (text, pairs) => {
		const side = (i: 0 | 1) => pairs.map((pair) => String.fromCodePoint(pair[i])).join("");
		return sql`translate((${text}) COLLATE "C", ${side(0)}, ${side(1)})`;
	},
	// Cast first: a drill's own text field may read a number column, which has no collation.
	binary: (text) => sql`(CAST(${text} AS text)) COLLATE "C"`,
	recheck,
	// The plain test is the one an index on the column answers. Under a deterministic collation
	// it is code-point equality already; under a nondeterministic one it holds for more values,
	// and the recheck, by code point, keeps exactly the equal ones.
	equals: (text, value) =>
		sql`(${text} = ${value} AND ${recheck(sql`(${text}) COLLATE "C" = ${value}`)})`,
	// The first test leaves its parameter untyped, so Postgres reads it as the column's type
	// (uuid, integer, text) and an index on the column answers it. The recheck keeps the column's
	// text form equal by code point: a value the type reads more loosely (an upper-case uuid,
	// "007" for 7) or a collation that ignores case matches nothing more than before. A value
	// the column's type cannot read at all is refused by the database.
	textIs: (column, value) =>
		sql`(${column} = ${value} AND ${recheck(sql`(CAST(${column} AS text)) COLLATE "C" = ${value}`)})`,
	contains: (text, part) => sql`strpos(${text}, ${part}) > 0`,
	startsWith: (text, part) => sql`starts_with(${text}, ${part})`,
	textMicros: (text) =>
		sql`CASE WHEN ${text} ~ ${SHAPE_WITH_OFFSET} THEN CASE WHEN ${fieldsValid(text)} AND ${offsetValid(text)}
			THEN ${micros(sql`CAST(${toMicros(text)} AS timestamptz)`)} END END`,
	naiveMicros: (text, rule) =>
		sql`CASE WHEN ${text} ~ ${SHAPE_NAIVE} THEN CASE WHEN ${fieldsValid(text)}
			THEN ${micros(resolveNaive(sql`CAST(${toMicros(text)} AS timestamp)`, rule))} END END`,
	timestamptzMicros: micros,
	dateMicros: (value, zone) => micros(sql`(CAST(${value} AS timestamp) AT TIME ZONE ${zone})`),
	dateEpochDay: (value) => sql`(${value} - ${EPOCH_DATE})`,
	bucketDay: (epochDay, grain: Exclude<Grain, "minute" | "hour">, calendar) => {
		const date = sql`(${EPOCH_DATE} + CAST(${epochDay} AS int))`;
		if (grain === "day") return epochDay;
		if (grain === "week") return weekDay(epochDay, calendar.weekStart);
		const first = sql`date_trunc('month', ${date})`;
		if (grain === "month") return sql`(CAST(${first} AS date) - ${EPOCH_DATE})`;
		const back = monthsBack(date, grain, calendar);
		return sql`(CAST(${first} - make_interval(months => ${back}) AS date) - ${EPOCH_DATE})`;
	},
	datePart: (value, datePart, zone) => {
		const instant = sql`(timestamptz 'epoch' + ${value} * interval '1 microsecond')`;
		return sql`CAST(extract(${keyword(DATE_PARTS[datePart])} FROM ${instant} AT TIME ZONE ${zone}) AS double precision)`;
	},
	notFinite: (value) => sql`CAST(${value} AS numeric) = CAST('NaN' AS numeric)`,
	percentile: (value, p) =>
		sql`percentile_cont(${keyword(String(p / 100))}) WITHIN GROUP (ORDER BY CAST(${value} AS double precision))`,
};
