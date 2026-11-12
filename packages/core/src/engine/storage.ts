import { EngineError } from "../error/refusal";
import { decimalColumns } from "../model/storage";
import { type Pass, read } from "./read";
import { ident, join, sql } from "./sql";

/**
 * Refuses before any level runs when a decimal column the measures read holds NaN in the
 * query's filtered rows, so no answer, ranked or not, is built on a value that is not a number.
 */
export async function checkStorage(pass: Pass): Promise<void> {
	const { b, p } = pass;
	const columns = decimalColumns(b.model, pass.query);
	if (columns.length === 0) return;
	const nan = join(
		columns.map((c) => b.dialect.notFinite(ident("f", c))),
		sql` OR `,
	);
	const [row] = await read(pass, sql`SELECT count(*) FROM ${p.from} WHERE ${p.where} AND (${nan})`);
	if (Number(row?.[0] ?? 0) > 0) {
		throw new EngineError(
			"NUMERIC_STORAGE",
			"A decimal column this query reads holds NaN, which is not an exact number.",
		);
	}
}
