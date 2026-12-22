// The provider contract: what the library asks a host that answers whole queries itself, and
// what the host answers. Plain data both ways. Unlike a custom source, which is asked one
// grouped read at a time in columns, a provider is asked one query once, in the model's own
// member ids, and answers every level of it.

import type { LockEntry } from "../../query/compose";
import type { BoundFilter } from "../../query/filter";
import type { Calendar, WireQuery } from "../../query/types";
import type { IsoInstant, Primitive, SourceName } from "../../types/primitives";
import type { Principal } from "../../types/viewer";
import type { HostRows, ReadContext } from "../custom/request";
import type { ListCan } from "../record-layout";

/** A resolved range: at or after `from`, before `to`. */
export type ProviderRange = { from: IsoInstant; to: IsoInstant };

/**
 * Which levels the answer must carry besides its rows. Each is decided by the query alone, so
 * a provider that does not set `combines` may read them from the query itself; they are spelled
 * out so none is missed. A provider that sets `combines` reads them here: a combined read carries
 * no calculations, so its query alone does not say which levels its reads want.
 */
export type ProviderWants = {
	/** The measures over every group: one row per bucket with a grain, else one row. */
	totals: boolean;
	/** The measures over the whole range, one row: asked when a formula reads it and the query has a grain. */
	whole: boolean;
	/** The measures over the groups the limit left out: one row per bucket with a grain, else one row. */
	other: boolean;
};

/**
 * The one request a provider answers: `query` on its `source`, for `principal`.
 *
 * `query` is bound: no viewer reference is left in it, its members are the model's ids, and
 * its filters, order, limit and Other are the provider's to apply. An order that names a
 * calculation never reaches it: the library asks for every group then, and ranks and cuts them
 * itself, as it works out the calculations. `lock` and `required` are
 * filters the viewer cannot remove; every one applies on its own, on the source it names.
 * The tenant and the row rules of `principal` are the provider's to apply too: on this path
 * the host owns safety, as it does with a custom source.
 */
export type ProviderRead = {
	source: SourceName;
	/** The viewer's tenant by the model's tenant keys; `{}` in an app of one tenant. */
	tenant: Readonly<Record<string, string>>;
	principal: Principal;
	calendar: Calendar;
	query: WireQuery;
	/** The range `query.time` resolves to at this request's now; absent without a time. */
	range?: ProviderRange;
	/** The comparison period's range, when `query.time.compare` asks for one. */
	compare?: ProviderRange;
	lock: readonly LockEntry<BoundFilter>[];
	required: readonly { on: SourceName; filter: BoundFilter }[];
	wants: ProviderWants;
	/** The most groups the rows may hold; past it, answer the first ones and say `truncated`. */
	maxRows: number;
};

/**
 * One period's levels. Cells are a custom source's (`HostCell`): a count a whole number, an
 * exact sum decimal text, any other measure a number, a bucket its label, a dimension its
 * value, no value null. A measure is one cell, already computed: an average is the average.
 *
 * - `rows`: `[bucket?, ...dimensions, ...measures]`, one per group, in the query's order,
 *   after its limit.
 * - `totals`, `other`: `[bucket?, ...measures]`; an `other` with no row when the limit left
 *   no group out.
 * - `whole`: `[...measures]`, one row.
 */
export type ProviderLevels = {
	rows: HostRows;
	totals?: HostRows;
	whole?: HostRows;
	other?: HostRows;
};

/** A provider's answer: the period asked and, when the request has `compare`, that period. */
export type ProviderAnswer = ProviderLevels & {
	compare?: Omit<ProviderLevels, "other">;
	/** Set when the rows were cut at `maxRows`. */
	truncated?: boolean;
};

/**
 * A page of the rows behind `query`: one row per record matching its filters, range, locks,
 * required filters and the viewer's row rules, with one cell per `columns` entry (model
 * dimension ids), in `order`. `after` is the `next` an earlier page of the same read gave.
 *
 * `search` is a text the rows must hold, as the host searches them. `measure` is the measure of
 * `query` the rows are listed for (`m1`), where one was asked for: a host whose rows depend on
 * the measure lists that one's. A reader's own order arrives in `order`, as the model's does.
 */
export type ProviderRecordsRead = Omit<ProviderRead, "wants" | "compare" | "maxRows"> & {
	columns: readonly string[];
	order: readonly { member: string; dir: "asc" | "desc" }[];
	limit: number;
	after?: string;
	search?: string;
	measure?: string;
};

/**
 * A records page: up to `limit` rows, a cell per column (a time as text time with its offset),
 * each row's key values when the source has a key the drill opens items by, and `next` when
 * more rows follow. `can` says what this read can be asked: a search or a reader's own order it
 * does not name is refused, so a host that ignores one is never taken to have applied it.
 * `truncated` says more rows match than the host pages through.
 */
export type ProviderRecords = {
	rows: HostRows;
	keys?: readonly (readonly Primitive[])[];
	next?: string;
	can?: ListCan;
	truncated?: true;
};

/** A host's own query engine for the sources on one connection. */
export type QueryProvider = {
	readonly kind: "provider";
	readonly answer: (request: ProviderRead, context: ReadContext) => Promise<ProviderAnswer>;
	/** The rows behind an answer; without it, a tile's records and a drill's items are refused. */
	readonly records?: (
		request: ProviderRecordsRead,
		context: ReadContext,
	) => Promise<ProviderRecords>;
	/**
	 * `false` when the host cannot add up the groups a limit leaves out (its groups may overlap,
	 * or its measures may not add up). It is then never asked for Other: a query's top groups are
	 * answered without it, and an answer with more groups than its limit says `truncated`.
	 */
	readonly other?: false;
	/**
	 * The most groups one read of the host's takes, the time bucket among them, where it takes
	 * fewer than a query may give. A slice a client answers tiles from is grouped by no more.
	 */
	readonly groups?: number;
	/**
	 * `true` when the host answers a read that is several reads merged as it answers each alone
	 * (`queryProvider`'s `combines`). The library may then ask reads that differ only in their
	 * measures as one: their measures once each, renamed `m1..mn`, no labels and no calculations,
	 * `wants` the union. The host promises that a measure's cells, and the rows (which groups,
	 * their order, the cut at `limit` and `maxRows`, `truncated`), do not depend on the other
	 * measures a read carries, that a measure's own filter never changes which rows there are, and
	 * that `answer` only reads: a merged read that fails is followed by each of its reads asked
	 * once alone.
	 */
	readonly combines?: boolean;
	/**
	 * Several reads in one call, in DataLoader's batch contract: one entry per read, in order, a
	 * read's answer or an `Error` that fails that read alone (`queryProvider`'s `answerMany`). It
	 * only reads: a call that fails whole is followed by each of its reads asked once alone.
	 */
	readonly answerMany?: (
		reads: readonly ProviderRead[],
		context: ReadContext,
	) => Promise<readonly (ProviderAnswer | Error)[]>;
};
