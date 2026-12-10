// Local answers, part four: a tile answered in the browser as the server answers it. The tile is
// composed as the server composes it (`composeTile`), read from its slice, and shaped by the
// same owner (`shapeAnswer`) on the columns the server gave for it.

import type { Doc } from "../document/types";
import type { Model } from "../model/types";
import type { CompositionPolicy } from "../query/compose";
import { composeTile } from "../query/compose-tile";
import { isBound } from "../query/filter";
import type { Picks } from "../query/types";
import { shapeAnswer } from "../result/shape";
import type { Receipt, ResultColumn, ResultRows } from "../result/types";
import type { Moment } from "../time/temporal";
import type { TileAnswer } from "../types/api";
import { answerLocally, type SliceRows } from "./slice";

/** What a client holds of one slice: its rows, its fields' value labels, and the receipt it was read with. */
export type HeldSlice = SliceRows & {
	labels: Readonly<Record<string, Readonly<Record<string, string>>>>;
	receipt: Receipt;
};

/** The values a result's rows hold in one column, its comparison's and whole's too. */
function valuesAt(rows: readonly (ResultRows | undefined)[], at: number): Set<string> {
	const seen = new Set<string>();
	for (const set of rows)
		for (const row of set ?? []) {
			const cell = row[at];
			if (typeof cell === "string" || typeof cell === "number" || typeof cell === "boolean")
				seen.add(String(cell));
		}
	return seen;
}

/**
 * A tile answered from its slice, as the server's tile answer reads, with no drill (the server
 * issues those): undefined where the slice cannot answer it, and the server answers it then.
 * `model` is the client's (`localModel`); `columns` the tile's as the server gave them.
 */
export async function localTile(a: {
	model: Model;
	doc: Doc;
	widgetId: string;
	picks: Picks;
	slice: HeldSlice;
	columns: readonly ResultColumn[];
	/** The instant the slices were read at (`SlicesResponse.now`): a range up to now ends there. */
	now: Moment;
	/** How the server composes and cuts a tile (`SlicesResponse`), so the answer is the server's. */
	policy?: CompositionPolicy;
	maxRows?: number;
}): Promise<TileAnswer | undefined> {
	let composed: ReturnType<typeof composeTile>;
	try {
		const policy = a.policy === undefined ? {} : { policy: a.policy };
		composed = composeTile({
			...policy,
			model: a.model,
			doc: a.doc,
			widgetId: a.widgetId,
			picks: a.picks,
		});
	} catch {
		return undefined;
	}
	const ran = await answerLocally({
		model: a.model,
		slice: a.slice,
		query: composed.unpicked,
		picked: composed.picked,
		now: a.now,
		...(a.maxRows === undefined ? {} : { maxRows: a.maxRows }),
	});
	if (ran === undefined) return undefined;
	const { calendar } = a.slice;
	const bare = { query: composed.query, answer: ran.answer, range: ran.range, calendar };
	const shaped = shapeAnswer({ ...bare, columns: a.columns });
	// Each dimension's labels, for the values the answer holds, as the server labels them.
	const sets = [shaped.rows, shaped.compare?.rows, shaped.whole?.rows];
	const columns = a.columns.map((c, i) => {
		const named = c.member === undefined ? undefined : a.slice.labels[c.member];
		if (named === undefined || c.role !== "dimension") return c;
		const held = valuesAt(sets, i);
		return { ...c, labels: Object.fromEntries(Object.entries(named).filter(([v]) => held.has(v))) };
	});
	// The slice's read time and duration: the rows are as of then, and nothing else was read.
	const receipt: Receipt = {
		...a.slice.receipt,
		answeredBy: "local",
		...(ran.range === undefined ? {} : { range: ran.range }),
		// The slice's filters (its own, the lock's, the required ones) and the picks it read here.
		filter: { all: [a.slice.receipt.filter, ...composed.picked.filter(isBound)] },
		coverage: composed.coverage,
		rowsReturned: shaped.rows.length,
		warnings: [],
	};
	return { widgetId: a.widgetId, columns, ...shaped, receipt };
}
