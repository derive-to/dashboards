import {
	type Cell,
	canonical,
	type DrillItem,
	type DrillItemsView,
	isMark,
	type RecordColumn,
	type ResultCell,
	recordColumns,
	resolveDimension,
	type WireQuery,
} from "@derive-to/dashboards-core";
import { EngineError } from "@derive-to/dashboards-core/engine";
import { distinctQuery } from "@derive-to/dashboards-core/internal";
import { openCursor, sealCursor } from "./cursor-seal";
import { drillRead, running } from "./drill-access";
import { fingerprint } from "./drill-identity";
import { itemId, keyHidden, linked } from "./drill-item-id";
import type { Opened } from "./drill-open";
import { mayLink, visibleTargets } from "./drill-targets";
import { bind } from "./execute";

/** A page of Items, distinct values or rows. */
export const ITEMS_LIMIT = 50;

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

/**
 * What a distinct list's cursor is bound to, as a records cursor is: the population and field,
 * the lock and required filters it read under, and who asked (their access fingerprint), so a
 * cursor never continues another viewer's list or one read under another policy.
 */
async function distinctAt(o: Opened, rows: WireQuery, field: string) {
	const bound = await bind(running(o.x, rows));
	const by = await fingerprint(o.x.rt, o.scope.principal);
	return {
		principal: o.scope.principal,
		on: { distinct: rows, field, lock: bound.lock, required: bound.required, by },
	};
}

/** How far a distinct list has read, from its sealed cursor. */
async function distinctPage(o: Opened, rows: WireQuery, field: string, after: string | undefined) {
	if (after === undefined) return 0;
	const at = await distinctAt(o, rows, field);
	const skip = Number(await openCursor(await o.x.rt.cursorKey, after, at));
	if (!Number.isSafeInteger(skip) || skip < 0)
		throw new EngineError("CURSOR_INVALID", "The list's cursor is not one this view gave.");
	return skip;
}

/** One distinct value as an item: a link to its own row when the field is a join's key. */
async function distinctItem(
	o: Opened,
	at: { source: string; field: string; target: ReturnType<typeof joinedKey> },
	row: readonly ResultCell[],
): Promise<DrillItem> {
	const value = cellOf(row[0]);
	const values = { [at.field]: value, count: cellOf(row[1]) };
	const { target } = at;
	if (target === undefined) return { source: at.source, id: JSON.stringify(value), values };
	const plain = typeof value === "object" ? null : value;
	return linked(o, {
		source: target.source,
		id: await itemId(o, target.source, [plain], false),
		key: { [target.name]: plain },
		values,
	});
}

/**
 * The row each distinct value links to: only when the field is a join's key, the viewer may view
 * that source and list its rows, and their own row rules let them see that row (one read for the page).
 */
async function linkedTargets(o: Opened, field: string, shown: readonly (readonly ResultCell[])[]) {
	const joined = joinedKey(o, field);
	const target = joined !== undefined && (await mayLink(o, joined.source)) ? joined : undefined;
	const plain = shown.flatMap((row) => {
		const v = cellOf(row[0]);
		return typeof v === "object" || v === null ? [] : [v];
	});
	const visible = target === undefined ? new Set<string>() : await visibleTargets(o, target, plain);
	return (row: readonly ResultCell[]) =>
		visible.has(canonical(cellOf(row[0]))) ? target : undefined;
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
	const skip = await distinctPage(o, rows, field, page.after);
	const answer = await drillRead(o, distinctQuery(rows, field, { skip, take }), [field]);
	const [column] = recordColumns(model, source, [field]);
	const columns: RecordColumn[] = [
		...(column === undefined ? [] : [column]),
		{ member: "count", label: "Rows", type: "int" },
	];
	const read = answer.rows.filter((row) => !row.some((c) => isMark(c)));
	const shown = read.slice(skip, skip + take);
	const targetOf = await linkedTargets(o, field, shown);
	const items = await Promise.all(
		shown.map((row) => distinctItem(o, { source, field, target: targetOf(row) }, row)),
	);
	const more = read.length > skip + take;
	const next = more
		? await sealCursor(
				await o.x.rt.cursorKey,
				String(skip + take),
				await distinctAt(o, rows, field),
			)
		: undefined;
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
