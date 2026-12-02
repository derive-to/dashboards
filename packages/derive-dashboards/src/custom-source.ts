import type {
	CustomSource,
	GroupedRead,
	HostRows,
	ReadContext,
	RecordsRead,
} from "@derive-to/dashboards-core";
import { boundedCall } from "./bounded";
import { readAdmission } from "./read-admission";

type Rows = Promise<HostRows>;

/** What a host writes for its own data layer: the grouped read and, optionally, records. */
export type CustomSourceOptions = {
	/** Optional per-instance limit on concurrent grouped and records calls. */
	concurrency?: number;
	/**
	 * One grouped read: the rows of `request.source` passing `request.where`, grouped by the
	 * bucket and dimensions, each measure aggregated. Every access rule is already in `where`:
	 * apply it exactly, or the viewer reads rows they may not.
	 */
	answer: (request: GroupedRead, context: ReadContext) => Rows;
	/** The rows behind a tile. Without it, records of these sources are refused with a reason. */
	records?: (request: RecordsRead, context: ReadContext) => Rows;
};

/**
 * A connection that is the host's own data layer (its SQL, ClickHouse, an API, a cache): the
 * library still does dashboards, editing, caching, the UI, agents, totals, ranking, Other,
 * comparisons and formulas, and asks it only grouped reads and records. The host owns safety
 * on this path: run `derive-dashboards check --conformance` against it.
 */
export function customSource(options: CustomSourceOptions): CustomSource {
	const { answer, records } = options;
	const admit = readAdmission(options.concurrency);
	if (admit === undefined)
		return { kind: "custom", answer, ...(records === undefined ? {} : { records }) };
	return {
		kind: "custom",
		answer: (request, context) => admit(context, () => answer(request, context)),
		...(records === undefined
			? {}
			: {
					records: (request, context) => admit(context, () => records(request, context)),
				}),
	};
}

/** Whether a value is a custom source. */
export function isCustomSource(handle: unknown): handle is CustomSource {
	return (
		typeof handle === "object" &&
		handle !== null &&
		"kind" in handle &&
		handle.kind === "custom" &&
		"answer" in handle &&
		typeof handle.answer === "function"
	);
}

/** A custom source whose every call starts inside the deadline and ends at it or on abort. */
export function boundedSource(source: CustomSource): CustomSource {
	const { records } = source;
	return {
		kind: "custom",
		answer: (request, context) => boundedCall(context, () => source.answer(request, context)),
		...(records === undefined
			? {}
			: {
					records: (request, context) => boundedCall(context, () => records(request, context)),
				}),
	};
}
