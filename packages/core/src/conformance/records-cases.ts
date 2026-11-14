import { customReader } from "../engine/custom/reader";
import type { CustomSource } from "../engine/custom/request";
import { readRecords } from "../engine/records";
import type { EngineInput } from "../engine/types";
import { evaluate } from "../oracle/segmented";
import { canonical } from "../value/canonical";
import type { KitCase } from "./cases";
import { inputOf, type Mismatch, type Run, same, settled } from "./check";
import { DATASET, tablesOf } from "./dataset";
import { memorySource } from "./memory/source";

/** Past this many rows, a host's pages never end: it is not starting after the place given. */
const MOST_ROWS = 10_000;

/** Every records page of `size` rows, read one after another until there is no next page. */
async function allPages(input: EngineInput, source: CustomSource, run: Run, size: number) {
	const rows: unknown[] = [];
	let after: string | undefined;
	do {
		// oxlint-disable-next-line no-await-in-loop -- each page starts where the last one ended
		const page = await readRecords(
			input,
			{ limit: size, ...(after === undefined ? {} : { after }) },
			customReader(source, run.context),
		);
		rows.push(...page.rows);
		after = page.next;
	} while (after !== undefined && rows.length <= MOST_ROWS);
	return rows;
}

/**
 * The records in order, page by page: two at a time through the host, against one read of the
 * reference source. A host that ignores the order, the place to start after (`after`) or the
 * limit differs here.
 */
export async function pagingCase(c: KitCase, run: Run): Promise<Mismatch | undefined> {
	const input = inputOf(c, run.now);
	const reference = memorySource(tablesOf(DATASET.model, DATASET.rows));
	const expected = await settled(() => allPages(input, reference, run, 1000));
	const got = await settled(() => allPages(input, run.source, run, 2));
	const { name, ...shape } = c;
	return same(expected, got)
		? undefined
		: { name: `records pages: ${name}`, case: shape, expected, got };
}

/** The records behind a count by status: each status's records, counted, are the oracle's count. */
export async function recordsCase(c: KitCase, run: Run): Promise<Mismatch | undefined> {
	const input = inputOf(c, run.now);
	const expected = await settled(() =>
		Object.fromEntries(
			evaluate({ ...input, data: DATASET.rows }).rows.map((row) => [canonical(row[0]), row[1]]),
		),
	);
	const got = await settled(async () => {
		const page = await readRecords(input, { limit: 1000 }, customReader(run.source, run.context));
		const at = page.columns.indexOf(`${c.query.source}.status`);
		const counts = new Map<string, number>();
		for (const row of page.rows)
			counts.set(canonical(row[at]), (counts.get(canonical(row[at])) ?? 0) + 1);
		return Object.fromEntries([...counts].map(([k, n]) => [k, { t: "int", v: String(n) }]));
	});
	const { name, ...shape } = c;
	return same(expected, got) ? undefined : { name: `records: ${name}`, case: shape, expected, got };
}
