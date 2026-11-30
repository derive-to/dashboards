import {
	type Bucket,
	type TimeTable,
	timeBuckets,
	type ValueIn,
} from "@derive-to/dashboards-charts";
import { parseTextTime, type TileAnswer } from "@derive-to/dashboards-core";
import type { Drawn } from "@derive-to/dashboards-react";
import { valueAt } from "./answer-cells";
import { bucketOf, type Keyed } from "./from-answer";

/** The first and last local days touched by the half-open receipt range. The calendar
 * fills interior gaps as it draws, so even a long range needs at most two extra buckets. */
function edgeBuckets(answer: TileAnswer): readonly Bucket[] {
	const { range, calendar } = answer.receipt;
	if (range === undefined) return [];
	const from = parseTextTime(range.from);
	const to = parseTextTime(range.to);
	if (from === undefined || to === undefined || to <= from) return [];
	const dates = new Intl.DateTimeFormat("en-CA", {
		timeZone: calendar.timezone,
		year: "numeric",
		month: "2-digit",
		day: "2-digit",
	});
	const localDay = (instant: bigint) =>
		dates.format(Number(instant >= 0n ? instant / 1000n : (instant - 999n) / 1000n));
	const labels = new Set([localDay(from), localDay(to - 1n)]);
	return [...labels].flatMap(
		(label) => timeBuckets(label, { grain: "day", count: 1, timezone: calendar.timezone }).buckets,
	);
}

/** Keep row links only on observed days and carry driver decimals through to the total. */
export function calendarTable(
	answer: TileAnswer,
	drawn: Drawn,
	timed: Keyed<TimeTable>,
): TimeTable<ValueIn> {
	const { x, series } = timed.data;
	const places = new Map(x.buckets.map((bucket, i) => [bucket.label, i]));
	const buckets = new Map(edgeBuckets(answer).map((b) => [b.label, b]));
	for (const b of [answer.time?.buckets[0], answer.time?.buckets.at(-1)]) {
		const bucket = bucketOf(b);
		if (bucket !== undefined) buckets.set(bucket.label, bucket);
	}
	for (const b of x.buckets) buckets.set(b.label, b);
	const days = [...buckets.values()].toSorted((a, b) => a.from - b.from);
	const column = drawn.series[0]?.column;
	return {
		x: { ...x, buckets: days, titles: days.map((day) => x.titles?.[places.get(day.label) ?? -1]) },
		series: series.map((s) => ({
			...s,
			values: days.map((day) => {
				const point = timed.pointOf.get(day.label);
				const row = point === undefined ? undefined : drawn.rowAt(point, s.key);
				return row !== undefined && column !== undefined
					? valueAt(answer, row, column)
					: (s.values[places.get(day.label) ?? -1] ?? null);
			}),
			texts: days.map((day) => s.texts?.[places.get(day.label) ?? -1]),
		})),
	};
}
