import { DATASET, memorySource, tablesOf } from "@derive-to/dashboards-core/conformance";
import {
	customReader,
	type EngineInput,
	readRecords,
	sqlReader,
} from "@derive-to/dashboards-core/engine";
import { evaluate } from "@derive-to/dashboards-core/oracle";
import { afterAll, beforeAll, expect, it } from "vitest";
import { drillKitCases, kitCases } from "../../core/src/conformance/cases";
import { inputOf, settled } from "../../core/src/conformance/check";
import { readAnswer, runOptions, world } from "./duckdb-world";

let database: Awaited<ReturnType<typeof world>>;
beforeAll(async () => {
	database = await world(DATASET.model, DATASET.rows);
});
afterAll(() => {
	database.db.closeSync();
});
it.each([...kitCases(), ...drillKitCases()].map((c) => [c.name, c] as const))(
	"%s",
	async (_name, c) => {
		const input = inputOf(c, DATASET.now);
		const expected = await settled(() => {
			const { columns: _columns, ...answer } = evaluate({ ...input, data: database.stored });
			return answer;
		});
		expect(await settled(() => readAnswer(database.connection, input))).toEqual(expected);
	},
);

async function pages(input: EngineInput, reader: ReturnType<typeof sqlReader>, limit: number) {
	const rows: unknown[] = [];
	let after: string | undefined;
	do {
		// oxlint-disable-next-line no-await-in-loop -- the previous page supplies the cursor
		const page = await readRecords(
			input,
			{ limit, ...(after === undefined ? {} : { after }) },
			reader,
		);
		rows.push(...page.rows);
		after = page.next;
		if (rows.length > 100) throw new Error("fixture cursor did not advance");
	} while (after !== undefined);
	return rows;
}
it.each(drillKitCases().map((c) => [c.name, c] as const))("records pages: %s", async (_name, c) => {
	const input = inputOf(c, DATASET.now);
	const memory = memorySource(tablesOf(DATASET.model, database.stored));
	const expected = await settled(() => pages(input, customReader(memory, runOptions()), 100));
	const actual = await settled(
		async () =>
			(
				await database.connection.session(runOptions(), (s) =>
					pages(input, sqlReader(s, database.connection.dialect), 2),
				)
			).value,
	);
	expect(actual).toEqual(expected);
});
