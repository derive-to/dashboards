import { DECIMAL_TEXT } from "../exact/text";
import { foldingPairs } from "../value/casefold";
import { INTEGER_TEXT } from "../value/stored";
import type { Dialect } from "./dialect";
import { postgres } from "./postgres";
import { type Fragment, join, keyword, sql } from "./sql";
import {
	fieldsValid,
	offsetValid,
	resolveNaive,
	SHAPE_NAIVE,
	SHAPE_WITH_OFFSET,
	toMicros,
} from "./time-sql";

const epoch = sql`DATE '1970-01-01'`;
const binary = (v: Fragment) => sql`(CAST(${v} AS VARCHAR) COLLATE "C")`;

// DECIMAL(38, scale) refuses out-of-range operands. Validate excess places before the cast
// can round them. Removing the point from its fixed-scale text gives exact BIGNUM units.
function minorUnits(
	column: Fragment,
	numeric: { stored: "decimal" | "minor_units"; scale: number },
): Fragment {
	const whole = numeric.stored === "minor_units";
	const scale = whole ? 0 : numeric.scale;
	const text = sql`CAST(${column} AS VARCHAR)`;
	const valid = whole
		? sql`regexp_full_match(${text}, ${INTEGER_TEXT.source}) OR (typeof(${column}) IN ('FLOAT','DOUBLE') AND abs(try_cast(${column} AS DOUBLE)) <= 9007199254740991 AND trunc(try_cast(${column} AS DOUBLE)) = try_cast(${column} AS DOUBLE))`
		: sql`regexp_full_match(${text}, ${DECIMAL_TEXT.source}) AND length(rtrim(split_part(${text}, '.', 2), '0')) <= ${scale}`;
	const fixed = sql`TRY_CAST(${column} AS DECIMAL(38, ${keyword(String(scale))}))`;
	return sql`CASE WHEN ${valid} THEN CAST(replace(CAST(${fixed} AS VARCHAR), '.', '') AS BIGNUM) END`;
}

// DuckDB multiplies BIGNUM through DOUBLE. Binary doubling uses its exact addition instead.
function scaleUnits(units: Fragment, coefficient: number): Fragment {
	if (coefficient === 1) return units;
	if (coefficient === -1) return sql`(-${units})`;
	if (coefficient === 0) return sql`(${units} - ${units})`;
	const bits = BigInt(Math.abs(coefficient))
		.toString(2)
		.split("")
		.map((bit) => sql`${keyword(bit)}::BIGNUM`);
	const product = sql`list_reduce([${join(bits)}], lambda acc, digit: acc + acc + CASE WHEN digit = 1 THEN ${units} ELSE 0::BIGNUM END, 0::BIGNUM)`;
	return coefficient < 0 ? sql`(-${product})` : product;
}

export const duckdb: Dialect = {
	groupingSets: true,
	compile: (fragment) => postgres.compile(fragment),
	cast: (value, type) => postgres.cast(value, type),
	foldOnto: (v, pairs) => postgres.foldOnto(postgres.cast(v, "text"), pairs),
	contains: (value, part) => postgres.contains(value, part),
	startsWith: (value, part) => postgres.startsWith(value, part),
	percentile: (value, p) => postgres.percentile(value, p),
	dateEpochDay: (value) => postgres.dateEpochDay(value),
	id: "duckdb",
	integerDivision: "//",
	joinEqual: (left, right) => sql`(${left} = ${right} AND
		(typeof(${left}) <> 'VARCHAR' OR typeof(${right}) <> 'VARCHAR' OR ${binary(left)} = ${binary(right)}))`,
	minorUnits,
	scaleUnits,
	epochMicros: (v, places) => {
		const fixed = sql`TRY_CAST(CAST(${v} AS VARCHAR) AS DECIMAL(38, ${keyword(String(places))}))`;
		return sql`CAST(replace(CAST(${fixed} AS VARCHAR), '.', '') AS HUGEINT)`;
	},
	binary,
	equals: (v, x) => sql`${binary(v)} = ${binary(x)}`,
	textIs: (v, x) => sql`${binary(v)} = ${x}`,
	fold: (v) => {
		const text = postgres.cast(v, "text");
		return sql`CASE WHEN strlen(${text}) = length(${text}) THEN lower((${text}) COLLATE "C") ELSE ${postgres.foldOnto(text, foldingPairs())} END`;
	},
	recheck: (v) => v,
	notFinite: (v) => sql`(${binary(v)} = 'NaN' OR
		(typeof(${v}) IN ('FLOAT','DOUBLE') AND NOT isfinite(try_cast(${v} AS DOUBLE))))`,
	// VARIANT keeps numeric keys numeric and compares text keys bytewise, even on NOCASE columns.
	physicalKey: (column, cursor) => {
		const value = cursor === undefined ? column : sql`cast_to_type(${cursor}, ${column})`;
		return sql`CAST(${value} AS VARIANT)`;
	},
	timestamptzMicros: (v) => sql`epoch_us(${v})`,
	textMicros: (v) => sql`CASE WHEN regexp_full_match(${v}, ${SHAPE_WITH_OFFSET}) THEN
		CASE WHEN ${fieldsValid(v)} AND ${offsetValid(v)} THEN epoch_us(try_cast(upper(${toMicros(v)}) AS timestamptz)) END END`,
	naiveMicros: (v, rule) => {
		const wall = sql`CASE WHEN regexp_full_match(${v}, ${SHAPE_NAIVE}) THEN
			CASE WHEN ${fieldsValid(v)} THEN try_cast(upper(${toMicros(v)}) AS timestamp) END END`;
		return sql`epoch_us(${resolveNaive(wall, rule)})`;
	},
	dateMicros: (v, zone) => {
		// When midnight repeats, the earlier instant starts the day only if the day
		// directly before the second midnight is already the requested date (startOfDate).
		const before = sql`((greatest(c1,c2) - INTERVAL '1 microsecond') AT TIME ZONE ${zone})::DATE`;
		const repeated = sql`CASE WHEN ${before} = ${v} THEN least(c1,c2) ELSE greatest(c1,c2) END`;
		const wall = sql`CAST(${v} AS TIMESTAMP)`;
		return sql`epoch_us(${resolveNaive(wall, { zone, ambiguous: "earlier", nonexistent: "shift_forward" }, repeated)})`;
	},
	datePart: (v, part, zone) =>
		sql`CAST(date_part(${part}, make_timestamptz(CAST(${v} AS BIGINT)) AT TIME ZONE ${zone}) AS DOUBLE)`,
	bucketDay: (day, grain, calendar) => {
		if (grain === "day") return day;
		if (grain === "week") {
			const offset = keyword(String(4 - calendar.weekStart));
			return sql`(${day} - (((${day} + ${offset}) % 7 + 7) % 7))`;
		}
		const date = sql`(${epoch} + CAST(${day} AS INTEGER))`;
		const month = sql`date_trunc('month', ${date})`;
		if (grain === "month") return sql`(CAST(${month} AS DATE) - ${epoch})`;
		const offset = sql`((month(${date}) - ${calendar.fiscalYearStartMonth} + 12) % 12)`;
		const back = grain === "year" ? offset : sql`(${offset} % 3)`;
		return sql`(CAST(${month} - to_months(CAST(${back} AS INTEGER)) AS DATE) - ${epoch})`;
	},
};
