import { PGlite } from "@electric-sql/pglite";
import { createTables } from "derive-dashboards";
import type { ResultCell, TileAnswer } from "derive-dashboards/core";
import { foldFunctionSql } from "derive-dashboards/core/engine";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { acmeDashboards, acmeStore } from "../src/app.ts";
import { CHARTS } from "../src/dashboards/charts.ts";
import { seed } from "../src/seed.ts";

/**
 * The Charts dashboard answers in the shape each of its kinds draws: every tile runs for Ada, and
 * each answer has the fields, values and levels its kind reads. What each kind then draws of an
 * answer of that shape is the chart packages' own tests; this checks the sample asks for it.
 */
const NOW = new Date(Date.UTC(2026, 10, 11, 12));
const db = new PGlite();
const dashboards = acmeDashboards(db, () => NOW);

beforeAll(async () => {
	await db.exec(foldFunctionSql());
	await seed(db, NOW.getTime());
	await createTables(acmeStore(db));
});
afterAll(() => db.close());

async function tile(widgetId: string): Promise<TileAnswer> {
	const response = await dashboards.handler(
		new Request("http://acme.test/api/dashboards/dashboards/tile", {
			method: "POST",
			headers: { cookie: "acme_person=ada", "content-type": "application/json" },
			body: JSON.stringify({ dashboardId: "default:charts", widgetId }),
		}),
	);
	if (!response.ok) throw new Error(`tile ${widgetId} failed: ${await response.text()}`);
	return (await response.json()) as TileAnswer;
}

/** The roles of an answer's columns, in order. */
const roles = (answer: TileAnswer) => answer.columns.map((column) => column.role);

/** The cells of one column of an answer, by its label. */
function cellsOf(answer: TileAnswer, label: string): ResultCell[] {
	const at = answer.columns.findIndex((column) => column.label === label);
	if (at === -1)
		throw new Error(`No column ${label}: ${answer.columns.map((c) => c.label).join(", ")}`);
	return answer.rows.map((row) => row[at] ?? null);
}

/** A cell as a number. */
const numberOf = (cell: ResultCell) =>
	typeof cell === "number"
		? cell
		: typeof cell === "object" && cell !== null && "v" in cell
			? Number(cell.v)
			: Number.NaN;

/** Every tile of the dashboard, tab by tab. */
const TILES = (CHARTS.document.tabs ?? []).flatMap((tab) => tab.layout.map((item) => item.widget));

/** Whether an answer has the same value in every row of a column. */
const oneValue = (cells: readonly ResultCell[]) =>
	new Set(cells.map((cell) => numberOf(cell))).size === 1;

/** Whether each value lies between the low and the high of its row. */
const between = (values: readonly number[], low: readonly number[], high: readonly number[]) =>
	values.every(
		(value, row) => (low[row] ?? Number.NaN) <= value && value <= (high[row] ?? Number.NaN),
	);

/** Whether a cell is a picture's address that a chart draws. */
const picture = (cell: ResultCell) => typeof cell === "string" && cell.startsWith("data:image/");

describe("the Charts dashboard", () => {
	it("lays out every widget it defines", () => {
		expect(TILES.toSorted()).toEqual(Object.keys(CHARTS.document.widgets).toSorted());
	});

	it.each(TILES)("answers its %s tile with rows", async (id) => {
		expect((await tile(id)).rows.length).toBeGreaterThan(0);
	});

	it("gives the calendar a row for every day of its range", async () => {
		const answer = await tile("calendar");
		expect([answer.time?.grain, answer.rows.length]).toEqual(["day", 90]);
	});

	it.each(["loom", "chord"])("gives the %s one row for each pair of from and to", async (id) => {
		const answer = await tile(id);
		const pairs = answer.rows.map((row) => JSON.stringify(row.slice(0, 2)));
		expect([roles(answer), new Set(pairs).size]).toEqual([
			["dimension", "dimension", "measure"],
			pairs.length,
		]);
	});

	it.each([
		["closedGoal", "Goal"],
		["teamGoal", "Goal"],
		["openWork", "A month's capacity"],
		["personAround", "Everyone"],
		["closedAround", "Weekly goal"],
		["people", "Goal"],
		["people", "Everyone"],
	])("reads %s's %s as one value in every row", async (id, label) => {
		expect(oneValue(cellsOf(await tile(id), label))).toBe(true);
	});

	it.each(["density", "estimates"])("gives the %s one row a task", async (id) => {
		const tasks = cellsOf(await tile(id), "Task");
		expect(new Set(tasks).size).toBe(tasks.length);
		expect(tasks.length).toBeGreaterThan(100);
	});

	it("gives each person's picture as a data: address the scatter draws", async () => {
		const faces = cellsOf(await tile("people"), "Assignee avatar");
		expect(faces.length).toBeGreaterThan(5);
		expect(faces.every((face) => picture(face))).toBe(true);
	});

	it("keeps each open project's likely hours between its best and worst case", async () => {
		const answer = await tile("openWork");
		const [likely = [], low = [], high = []] = ["Hours estimated", "Best case", "Worst case"].map(
			(label) => cellsOf(answer, label).map((cell) => numberOf(cell)),
		);
		expect(between(likely, low, high)).toBe(true);
	});

	it.each(["slope", "change", "openedBefore"])(
		"compares the %s tile's period with the one before",
		async (id) => {
			expect((await tile(id)).compare?.rows.length).toBeGreaterThan(0);
		},
	);
});
