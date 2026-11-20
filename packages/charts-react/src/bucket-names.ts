import type { Bucket, Grain } from "@derive-to/dashboards-charts";
import type { TimeBucket } from "@derive-to/dashboards-core";
import { formatBucket, formatInstantAt } from "@derive-to/dashboards-react";

// A time bucket's whole name, for the tooltip, the summary and the table. A date is named as the
// dashboards name it, which is the point's own name; an hour, whose label is an instant, by the
// dashboards' hour namer in the answer's zone, which is the one place an hour is named: it says
// the wall time, and the zone's short name too for the hour a clock change repeats ("1:00 AM
// PDT", "1:00 AM PST"), so core's two buckets for that hour never read alike.

/** A placed bucket: as the answer gives it, as the charts read it, and its point's own name. */
export type PlacedBucket = { given: TimeBucket; bucket: Bucket; name: string };

/** How buckets are named: by their grain, in the reader's locale and the answer's zone. */
type NameAt = { grain: Grain; locale?: string | undefined; zone?: string | undefined };

/** Every bucket's whole name, in the order given. */
export function titlesOf(placed: readonly PlacedBucket[], at: NameAt): string[] {
	if (at.grain === "hour")
		return placed.map((p) => formatInstantAt(p.given.from, "hour", at.locale, at.zone));
	const years = placed[0]?.given.label.slice(0, 4) !== placed.at(-1)?.given.label.slice(0, 4);
	if (years && (at.grain === "day" || at.grain === "week"))
		return placed.map((p) => formatBucket(p.given.label, at.grain, at.locale, true));
	return placed.map((p) => p.name);
}
