import {
	type Cell,
	type DrillItem,
	type DrillItemsView,
	isMark,
	type RecordColumn,
	type ResultCell,
	recordColumns,
	resolveDimension,
	type WireQuery,
} from "@derive-to/dashboards-core";
import { distinctQuery, EngineError } from "@derive-to/dashboards-core/engine";
import { openCursor, sealCursor } from "./cursor-seal";
import { drillRead } from "./drill-access";
import { itemId, keyHidden, linked } from "./drill-item-id";
import type { Opened } from "./drill-open";

const ITEMS_LIMIT = 50;

/** A result cell as a value: a mark has none. */
const cellOf = (cell: ResultCell | undefined): Cell =>
	cell === undefined || isMark(cell) ? null : cell;

/**
 * The source and key a distinct value names, when its column is a join's own key to one row of
 * another source the viewer may list: the value then links to that row's page.
 */
function joinedKey(o: Opened, field: string) {
	const { model } = o.x.rt.options;
	const { source } = o.x.query;
	const dim = resolveDimension(model, source, field)?.dimension;
	const column = dim !== undefined && "column" in dim ? dim.column : undefined;
	const join = Object.values(model.sources[source]?.joins ?? {}).find(
		(j) => j.relationship !== "one_to_many" && j.on.length === 1 && j.on[0]?.[0] === column,
	);
	return join === undefined ? join : keyOfTarget(model, join);
}

/** The join's target and its key, when the join reads exactly that one-column key and it is shown. */
function keyOfTarget(
	model: Opened["x"]["rt"]["options"]["model"],
	join: { to: string; on: readonly (readonly string[])[] },
) {
	const name = join.on[0]?.[1];
	const target = model.sources[join.to];
	const keyed =
		name !== undefined &&
		target?.key.length === 1 &&
		target.key[0] === name &&
		!keyHidden(model, join.to);
	return keyed ? { source: join.to, name } : undefined;
}

/** How far a distinct list has read, sealed to its population and viewer. */
async function distinctPage(o: Opened, rows: WireQuery, after: string | undefined) {
	if (after === undefined) return 0;
	const at = { principal: o.scope.principal, on: { distinct: rows } };
	const skip = Number(await openCursor(await o.x.rt.cursorKey, after, at));
	if (!Number.isSafeInteger(skip) || skip < 0)
		throw new EngineError("CURSOR_INVALID", "The list's cursor is not one this view gave.");
	return skip;
}

/** A distinct count's items, one page: its distinct values (never "not set"), each with its row count, a value linked to its own page when it is a join's key. */
export async function distinctItems(
	o: Opened,
	rows: WireQuery,
	field: string,
	page: { after?: string; limit?: number },
): Promise<DrillItemsView> {
	const { model } = o.x.rt.options;
	const source = rows.source;
	const take = page.limit ?? ITEMS_LIMIT;
	const skip = await distinctPage(o, rows, page.after);
	const answer = await drillRead(o, distinctQuery(rows, field, { skip, take }), [field]);
	const [column] = recordColumns(model, source, [field]);
	const columns: RecordColumn[] = [
		...(column === undefined ? [] : [column]),
		{ member: "count", label: "Rows", type: "int" },
	];
	const target = joinedKey(o, field);
	const read = answer.rows.filter((row) => !row.some((c) => isMark(c)));
	const items = await Promise.all(
		read.slice(skip, skip + take).map(async (row) => {
			const value = cellOf(row[0]);
			const values = { [field]: value, count: cellOf(row[1]) };
			const plain = typeof value === "object" ? null : value;
			if (target === undefined) return { source, id: JSON.stringify(value), values };
			const item: DrillItem = {
				source: target.source,
				id: await itemId(o, target.source, [plain], false),
				key: { [target.name]: plain },
				values,
			};
			return linked(o, item);
		}),
	);
	const more = read.length > skip + take;
	const at = { principal: o.scope.principal, on: { distinct: rows } };
	const next = more ? await sealCursor(await o.x.rt.cursorKey, String(skip + take), at) : undefined;
	return {
		by: "items",
		source,
		columns,
		items,
		value: field,
		sort: "count",
		...(next === undefined ? {} : { next }),
		...(answer.status === "truncated" ? { truncated: true as const } : {}),
	};
}
