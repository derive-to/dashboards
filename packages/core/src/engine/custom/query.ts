import type { WireQuery } from "../../query/types";
import type { Span } from "../../time/range";
import { queryTime } from "../time";
import { type Asking, tenantOf } from "./ask";
import { fieldOf, sourceOf } from "./fields";
import { type Planned, planMeasures } from "./measures";
import type { GroupedRead, ReadField, ReadMeasure } from "./request";
import { seen } from "./seen";
import { factWhere } from "./where";

/** What every level of one query asks: its rows, its fields, its bucket and its measures. */
export type Query = {
	base: Pick<GroupedRead, "source" | "tenant" | "calendar" | "where" | "bucket">;
	dims: readonly ReadField[];
	/** For each dimension: whether it compares without case, so its key is its fold. */
	ci: readonly boolean[];
	measures: readonly Planned[];
	aggregates: readonly ReadMeasure[];
};

/** One query's request parts, bound once for all its levels. */
export function queryOf(ask: Asking, query: WireQuery, span: Span | undefined): Query {
	const { at } = ask;
	const time = queryTime(at, query);
	const grain = query.time?.grain;
	const dims = (query.dimensions ?? []).map((d) =>
		fieldOf(at.model, (s) => seen(at, s), query.source, d.member),
	);
	// Other of a limit without a grain is the total less the kept groups, when it can be.
	const counted = query.other === true && query.limit !== undefined && grain === undefined;
	const measures = planMeasures(at, query, counted);
	const bucket =
		time === undefined || grain === undefined || span === undefined
			? {}
			: { bucket: { time: { column: time.column, storage: time.storage }, grain } };
	const base = {
		source: sourceOf(at.model, query.source),
		tenant: tenantOf(ask),
		calendar: ask.input.calendar,
		where: factWhere(at, query, span),
	};
	return {
		base: { ...base, ...bucket },
		dims,
		ci: dims.map((f) => f.value.kind === "string" && f.value.collation === "ci"),
		measures,
		aggregates: measures.flatMap((m) => m.aggregates),
	};
}
