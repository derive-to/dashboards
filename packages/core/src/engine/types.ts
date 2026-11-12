import type { Model } from "../model/types";
import type { LockEntry } from "../query/compose";
import type { BoundFilter } from "../query/filter";
import type { Calendar, Cell, WireQuery } from "../query/types";
import type { Micros } from "../time/instant";
import type { SourceName } from "../types/primitives";
import type { Principal } from "../types/viewer";

export type EngineInput = {
	model: Model;
	query: WireQuery;
	principal: Principal;
	/** Every lock entry of the dashboard and of the link, already bound. */
	locks?: readonly LockEntry<BoundFilter>[];
	required?: readonly { on: SourceName; filter: BoundFilter }[];
	now: Micros;
	calendar: Calendar;
};

/** Rows are `[bucket?, ...dimensions, ...measures, ...calcs]`, the layout the oracle uses. */
export type Answer = {
	rows: Cell[][];
	other?: Cell[][];
	totals?: Cell[][];
	compare?: { rows: Cell[][]; totals?: Cell[][]; range: { from: string; to: string } };
};
