import { EngineError } from "../../error/refusal";
import type { Model } from "../../model/types";
import type { Cell, WireQuery } from "../../query/types";
import type { Key } from "../../result/order";
import type { Primitive } from "../../types/primitives";
import { decodedFrom, inColumn, plainOf } from "../custom/cells";
import type { HostCell, HostRows } from "../custom/request";
import { type MeasureCell, measureCells } from "./cells";
import type { ProviderAnswer, ProviderLevels } from "./request";

/** A row of groups as read: its bucket (null without a grain), its key and its measure cells. */
export type Row = { bucket: Primitive; key: Key; cells: Cell[] };

/** One period's levels, read: its rows, and the measure cells of its other levels by bucket. */
export type Levels = {
	rows: Row[];
	totals?: Row[];
	whole?: Cell[];
	other?: Row[];
};

/** How a query's rows are laid out: whether a bucket leads, how many keys, each measure's reader. */
type Layout = { query: WireQuery; bucket: boolean; keys: number; measures: MeasureCell[] };

const invalid = (message: string) => new EngineError("ANSWER_INVALID", message);

/** A level as a list of rows, each a list; anything else is a bug in the provider. */
function listed(level: unknown, name: string): HostRows {
	const ok = Array.isArray(level) && level.every((row) => Array.isArray(row));
	if (!ok)
		throw invalid(`The provider answered "${name}" with something that is not a list of rows.`);
	// Checked above: a list whose every entry is a list.
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion
	return level as HostRows;
}

/** One row read by a layout with `keys` leading keys, its width checked first. */
function rowOf(layout: Layout, keys: number, raw: readonly HostCell[], name: string): Row {
	const lead = layout.bucket ? 1 : 0;
	const width = lead + keys + layout.measures.length;
	if (raw.length !== width)
		throw invalid(
			`The provider answered a row of "${name}" with ${raw.length} cells, not ${width}.`,
		);
	const cells = layout.measures.map((read, i) =>
		inColumn(layout.query.measures[i]?.measure ?? `measure ${i + 1}`, () =>
			read(raw[lead + keys + i]),
		),
	);
	return {
		bucket: layout.bucket ? plainOf(raw[0]) : null,
		key: raw.slice(lead, lead + keys).map((cell) => plainOf(cell)),
		cells,
	};
}

/** A level's rows, read with `keys` leading keys. */
const rowsOf = (layout: Layout, keys: number, level: unknown, name: string): Row[] =>
	listed(level, name).map((raw) => rowOf(layout, keys, raw, name));

/** The one row of `whole`, as its measure cells. */
function wholeOf(layout: Layout, level: unknown): Cell[] | undefined {
	const [only] = rowsOf({ ...layout, bucket: false }, 0, level, "whole");
	return only?.cells;
}

function levelsOf(layout: Layout, given: ProviderLevels): Levels {
	const whole = given.whole === undefined ? undefined : wholeOf(layout, given.whole);
	return {
		rows: rowsOf(layout, layout.keys, given.rows, "rows"),
		...(given.totals === undefined ? {} : { totals: rowsOf(layout, 0, given.totals, "totals") }),
		...(whole === undefined ? {} : { whole }),
		...(given.other === undefined ? {} : { other: rowsOf(layout, 0, given.other, "other") }),
	};
}

/** A provider's answer, read: the period asked and its comparison period. */
export type Read = { now: Levels; before?: Levels };

/** Reads a provider's answer to `query`, refusing anything that is not what the contract says. */
export function readAnswer(model: Model, query: WireQuery, answered: ProviderAnswer): Read {
	const layout: Layout = {
		query,
		bucket: query.time?.grain !== undefined,
		keys: (query.dimensions ?? []).length,
		measures: measureCells(model, query),
	};
	return decodedFrom(query.source, "query", () => ({
		now: levelsOf(layout, answered),
		...(answered.compare === undefined ? {} : { before: levelsOf(layout, answered.compare) }),
	}));
}
