import type { NaiveRule } from "../time/zone";
import { type Fragment, keyword, sql } from "./sql";

// The grammar of `time/text-time.ts`, which `laws/unread.laws.test.ts` holds this reading to.
export const SHAPE_WITH_OFFSET =
	"^[0-9]{4}-[0-9]{2}-[0-9]{2}[Tt ][0-9]{2}:[0-9]{2}:[0-9]{2}([.][0-9]+)?([Zz]|[+-][0-9]{2}(:[0-9]{2})?)$";
export const SHAPE_NAIVE =
	"^[0-9]{4}-[0-9]{2}-[0-9]{2}[Tt ][0-9]{2}:[0-9]{2}:[0-9]{2}([.][0-9]+)?$";

// Digits past the microsecond cut, as text time reads them; Postgres would round them.
export const toMicros = (text: Fragment) =>
	sql`regexp_replace(${text}, ${"([.][0-9]{6})[0-9]+"}, ${"\\1"})`;

const digits = (text: Fragment, from: number, length: number) =>
	sql`substr(${text}, ${keyword(String(from))}, ${keyword(String(length))})::int`;

/** Field ranges of the grammar, in integer arithmetic, so no cast below can raise. */
export function fieldsValid(text: Fragment): Fragment {
	const [year, month, day] = [digits(text, 1, 4), digits(text, 6, 2), digits(text, 9, 2)];
	const leap = sql`((${year} % 4 = 0 AND ${year} % 100 <> 0) OR ${year} % 400 = 0)`;
	const days = sql`CASE WHEN ${month} = 2 THEN CASE WHEN ${leap} THEN 29 ELSE 28 END
		WHEN ${month} IN (4, 6, 9, 11) THEN 30 ELSE 31 END`;
	return sql`${year} >= 1 AND ${month} BETWEEN 1 AND 12 AND ${day} BETWEEN 1 AND ${days}
		AND ${digits(text, 12, 2)} <= 23 AND ${digits(text, 15, 2)} <= 59 AND ${digits(text, 18, 2)} <= 59`;
}

export function offsetValid(text: Fragment): Fragment {
	const tail = sql`right(${text}, 5)`;
	const [hours, minutes] = [digits(tail, 1, 2), digits(tail, 4, 2)];
	const whole = sql`${digits(sql`right(${text}, 2)`, 1, 2)} <= 14`;
	const full = sql`(${hours} * 60 + ${minutes} <= 840 AND ${minutes} <= 59)`;
	// The shape is checked already: a sign third from the end is an offset of whole hours, as
	// Postgres prints one (`+00`, `-08`); else it is `+hh:mm`.
	const hoursOnly = sql`left(right(${text}, 3), 1) IN ('+', '-')`;
	return sql`(upper(right(${text}, 1)) = 'Z' OR CASE WHEN ${hoursOnly} THEN ${whole} ELSE ${full} END)`;
}

/** The four-digit dates and wall times the stored time reader accepts. */
export function calendarDates(first: Fragment, last: Fragment): Fragment {
	return sql`(${first} >= DATE '0001-01-01' AND ${last} < DATE '10000-01-01')`;
}

/** The instant of a naive wall-clock time: both candidate offsets, then the column's rules. */
export function resolveNaive(wall: Fragment, rule: NaiveRule, repeated?: Fragment): Fragment {
	const zone = rule.zone;
	const offsetNear = (x: Fragment) =>
		sql`((${x} AT TIME ZONE ${zone}) - (${x} AT TIME ZONE 'UTC'))`;
	const ambiguous = {
		earlier: sql`least(c1, c2)`,
		later: sql`greatest(c1, c2)`,
		exclude: sql`NULL`,
	};
	const gap = rule.nonexistent === "exclude" ? sql`NULL` : sql`c1`;
	return sql`(SELECT CASE WHEN v1 AND v2 AND c1 <> c2 THEN ${repeated ?? ambiguous[rule.ambiguous]}
			WHEN v1 THEN c1 WHEN v2 THEN c2 ELSE ${gap} END
		FROM (SELECT c1, c2, (c1 AT TIME ZONE ${zone}) = w AS v1, (c2 AT TIME ZONE ${zone}) = w AS v2
			FROM (SELECT w, x - ${offsetNear(sql`(x - interval '1 day')`)} AS c1,
					x - ${offsetNear(sql`(x + interval '1 day')`)} AS c2
				FROM (SELECT ${wall} AS w, ${wall} AT TIME ZONE 'UTC' AS x) AS s0) AS s1) AS s2)`;
}
