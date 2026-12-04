import type { BoundPolicy } from "../query/compose";
import type { Calendar, Cell, ResolvedRange } from "../query/types";
import type { ResultColumn } from "../result/types";
import type { IsoInstant } from "./primitives";
import type { Principal } from "./viewer";

/** What every provider call is told about the request. */
export type QueryCtx = {
	principal: Principal;
	policy: BoundPolicy;
	requestId: string;
	now: IsoInstant;
	calendar: Calendar;
};

export type RunOptions = { signal: AbortSignal; deadline: number; maxRows: number };

/** Row sets as the engine computed them. Each level is computed by the database. */
export type RawLevels = {
	rows: readonly (readonly Cell[])[];
	totals?: readonly (readonly Cell[])[];
	other?: readonly (readonly Cell[])[];
};

export type RawResult = {
	columns: readonly ResultColumn[];
	levels: RawLevels;
	compare?: { levels: RawLevels; range: ResolvedRange };
	complete: boolean;
	dataThrough: IsoInstant;
};

/** What a provider can answer about, without tables, columns or expressions. */
export type Catalog = {
	sources: Record<
		string,
		{
			label?: string;
			measures: Record<string, { label?: string; type: ResultColumn["type"] }>;
			dimensions: Record<string, { label?: string; type: ResultColumn["type"] }>;
		}
	>;
};

export type PageRequest = { limit: number; cursor?: string };
export type RecordPage = {
	columns: readonly ResultColumn[];
	rows: readonly (readonly Cell[])[];
	nextCursor?: string;
};
export type Explanation = { statements: readonly string[]; notes: readonly string[] };
