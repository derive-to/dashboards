import type { Bucket, Grain } from "@derive-to/dashboards-charts";
import type { TimeBucket } from "@derive-to/dashboards-core";
import { formatBucket, formatInstantAt } from "@derive-to/dashboards-react";

// A time bucket's whole name, for the tooltip, the summary and the table. A date is named as the
// dashboards name it, which is the point's own name; an hour, whose label is an instant, by the
// dashboards' hour namer in the answer's zone. That namer writes the wall time with no offset,
// so the hour a clock change repeats (core makes it two buckets) would read twice alike
// ("Nov 1, 2026, 1:00 AM"). Where two hours of one answer would read alike, each of them also
// says its zone's short name at its instant ("1:00 AM PDT", "1:00 AM PST"); every other hour
// keeps the dashboards' name.

/** A placed bucket: as the answer gives it, as the charts read it, and its point's own name. */
export type PlacedBucket = { given: TimeBucket; bucket: Bucket; name: string };

/** How buckets are named: by their grain, in the reader's locale and the answer's zone. */
type NameAt = { grain: Grain; locale?: string | undefined; zone?: string | undefined };

/** The zone's short name at an instant ("PDT"), in the locale; none when Intl gives none. */
function zoneNamer(at: NameAt) {
	const format = new Intl.DateTimeFormat(at.locale, {
		timeZoneName: "short",
		...(at.zone === undefined ? {} : { timeZone: at.zone }),
	});
	return (from: number) =>
		format.formatToParts(new Date(from)).find((part) => part.type === "timeZoneName")?.value;
}

/** Each hour's name, with its zone's short name where another hour of the list reads alike. */
function hoursApart(placed: readonly PlacedBucket[], at: NameAt): string[] {
	const titles = placed.map((p) => formatInstantAt(p.given.from, "hour", at.locale, at.zone));
	const counts = new Map<string, number>();
	for (const title of titles) counts.set(title, (counts.get(title) ?? 0) + 1);
	const zoneAt = zoneNamer(at);
	return titles.map((title, i) => {
		const from = placed[i]?.bucket.from;
		const zone = from === undefined || (counts.get(title) ?? 0) < 2 ? undefined : zoneAt(from);
		return zone === undefined ? title : `${title} ${zone}`;
	});
}

/** Every bucket's whole name, in the order given. */
export function titlesOf(placed: readonly PlacedBucket[], at: NameAt): string[] {
	if (at.grain === "hour") return hoursApart(placed, at);
	const years = placed[0]?.given.label.slice(0, 4) !== placed.at(-1)?.given.label.slice(0, 4);
	if (years && (at.grain === "day" || at.grain === "week"))
		return placed.map((p) => formatBucket(p.given.label, at.grain, at.locale, true));
	return placed.map((p) => p.name);
}
