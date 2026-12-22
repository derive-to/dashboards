import type { Bucket, Grain } from "@derive-to/dashboards-charts";
import type { TimeBucket } from "@derive-to/dashboards-core";
import { formatBucket } from "@derive-to/dashboards-react";

// A time bucket's whole name, for the tooltip, the summary and the table: the dashboards' own
// name for it (`formatBucket`), which a dashboard table gives the same bucket. A date is the
// point's own name, with its year where the answer crosses one; an hour, whose label is an
// instant, is named in the answer's zone, the hour a clock change repeats with its zone's short
// name ("1:00 AM PDT", "1:00 AM PST").

/** A placed bucket: as the answer gives it, as the charts read it, and its point's own name. */
export type PlacedBucket = { given: TimeBucket; bucket: Bucket; name: string };

/** How buckets are named: by their grain, in the reader's locale and the answer's zone. */
type NameAt = {
	grain: Grain;
	locale?: string | undefined;
	weekOf?: ((date: string) => string) | undefined;
	zone?: string | undefined;
};

/** Every bucket's whole name, in the order given. */
export function titlesOf(placed: readonly PlacedBucket[], at: NameAt): string[] {
	const years = placed[0]?.given.label.slice(0, 4) !== placed.at(-1)?.given.label.slice(0, 4);
	const dated = years && (at.grain === "day" || at.grain === "week");
	const bucketAt = { timeZone: at.zone, withYear: years };
	return placed.map((point) => {
		const date =
			at.grain === "minute" || at.grain === "hour" || dated
				? formatBucket(point.given.label, at.grain, at.locale, bucketAt)
				: point.name;
		return at.grain === "week" ? (at.weekOf?.(date) ?? `Week of ${date}`) : date;
	});
}
