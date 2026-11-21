import { checkStored } from "./nan";
import { layoutOf, read } from "./read";
import type { LevelRead, OrderBy } from "./reader";
import { type Decoded, decodeRow } from "./shape";
import { ident, join, sql } from "./sql";
import type { SqlPass } from "./sql-pass";
import { keyFill, orderSql } from "./statement";
import { positions } from "./two-step";

/** Rank just the keys, then aggregate the named groups, the remainder and the total in one pass. */
function partitionSql({ b, p }: SqlPass, order: readonly OrderBy[], limit: number) {
	const keys = p.keys.map((_, i) => ident("kept", `k${i}`));
	const names = p.keys.map((k, i) => sql`${k.sql} AS ${ident(`k${i}`)}`);
	const ranked = sql`SELECT ${join(names)}, TRUE AS named FROM ${p.keyed} WHERE ${p.where}
        ${positions(keys.length)} ORDER BY ${join(order.map((o) => orderSql(p, o)))} LIMIT ${limit}`;
	// Separate null from its filler so a missing key can rank in its own right. Both
	// comparisons are equalities, allowing a hash join even for composite nullable keys.
	const matches = p.keys.map((k, i) => {
		const key = ident("kept", `k${i}`);
		const fill = keyFill(b, k.type);
		return sql`((${key} IS NULL) = (${k.sql} IS NULL) AND COALESCE(${key}, ${fill}) = COALESCE(${k.sql}, ${fill}))`;
	});
	const group = [ident("kept", "named"), ...keys];
	const cells = [
		...group,
		...p.keys.flatMap((k) => (k.label === undefined ? [] : [k.label])),
		...p.measures.flatMap((m) => m.sql),
	];
	if (p.nan !== undefined) cells.push(p.nan.agg);
	return sql`SELECT GROUPING(kept.named), ${join(cells)} FROM ${p.keyed}
        LEFT JOIN (${ranked}) AS kept ON ${join(matches, sql` AND `)}
        WHERE ${p.where} GROUP BY GROUPING SETS ((${join(group)}), ()) HAVING ${p.count} > 0`;
}

export async function readPartition(pass: SqlPass, order: readonly OrderBy[], limit: number) {
	const result: LevelRead & { other?: Decoded } = { rows: [] };
	const layout = layoutOf(pass, pass.p, { keys: true, bucket: false });
	for (const raw of await read(pass, partitionSql(pass, order, limit))) {
		if (pass.p.nan !== undefined) checkStored(raw.at(-1), pass.seen);
		const group = decodeRow(layout, raw.slice(2, pass.p.nan === undefined ? undefined : -1));
		if (Number(raw[0]) === 1) result.total = group;
		else if (raw[1] === null) result.other = group;
		else result.rows.push(group);
	}
	return result;
}
