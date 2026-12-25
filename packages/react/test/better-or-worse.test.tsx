import type { ResultCell, ResultColumn, TileAnswer } from "@derive-to/dashboards-core";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { wentFor } from "../src/change-text";
import { tileDrill } from "../src/drill/props";
import { ENGLISH, NumberTile } from "../src/index";
import { TableTile } from "../src/renderers/index";
import { receipt } from "./fake";
import { theme } from "./stylesheet";

afterEach(cleanup);

// A change against the period before is for the better or the worse only where the model or
// the query says which way is better for it: more revenue is better, more churn is worse, and
// the library never guesses. Where it is said, the change is coloured and said in words too, so
// colour is never the only carrier; where it is not, everything is as it was.

const REVENUE: ResultColumn = { id: "m1", role: "measure", label: "Revenue", type: "decimal" };
const CHURN: ResultColumn = { ...REVENUE, label: "Churned", type: "int", better: "lower" };
const SALES: ResultColumn = { ...REVENUE, label: "Sales", better: "higher" };
const decimal = (v: string): ResultCell => ({ t: "decimal", v });

describe("which way a change went for", () => {
	it.each([
		["higher", "up", "better"],
		["higher", "down", "worse"],
		["lower", "up", "worse"],
		["lower", "down", "better"],
	] as const)("with better %s, %s is %s", (better, way, went) => {
		expect(wentFor({ better }, way)).toBe(went);
	});

	it("is nothing where the column says nothing", () => {
		expect(wentFor({}, "up")).toBeUndefined();
		expect(wentFor(undefined, "down")).toBeUndefined();
	});
});

/** A number tile answer with the period before, opening its marks. */
const answer = (column: ResultColumn, now: ResultCell, was: ResultCell) =>
	({
		columns: [column],
		rows: [[now]],
		receipt,
		compare: { rows: [[was]] },
		status: "complete",
		drill: { execution: "exec", answer: "now", previous: { answer: "then" } },
	}) as unknown as TileAnswer;

/** The number tile of an answer, its marks open, and its change line. */
function line(column: ResultColumn, now: ResultCell, was: ResultCell) {
	const given = answer(column, now, was);
	const drill = tileDrill({
		answer: given,
		format: { messages: ENGLISH, locale: "en-US" },
		origin: { kind: "dashboard", dashboardId: "work", widgetId: "w", picks: {} },
		onDrill: () => {},
	});
	const { container } = render(
		<NumberTile
			answer={given}
			widget={{ kind: "number", title: column.label, queries: {} }}
			locale="en-US"
			messages={ENGLISH}
			{...(drill === undefined ? {} : { drill })}
		/>,
	);
	const before = container.querySelector<HTMLElement>(".dd-number-before");
	return {
		before,
		way: before?.querySelector<HTMLElement>(".dd-number-way"),
		moved: before?.querySelector<HTMLElement>(".dd-number-moved"),
	};
}

describe("a number tile's change", () => {
	it("is marked better where it rose and higher is better, the arrow titled so", () => {
		const { way, moved, before } = line(SALES, decimal("3651"), decimal("3189"));
		expect(way?.dataset["better"]).toBe("true");
		expect(moved?.dataset["better"]).toBe("true");
		expect(way?.getAttribute("title")).toBe("better");
		expect(before?.getAttribute("aria-label")).toBe(
			"Sales up 14.49% (+462, better) from 3,189. Open what is behind it.",
		);
	});

	it("is marked worse where it rose and lower is better, said with no exact change where the size is it", () => {
		const { way, moved, before } = line(CHURN, 17, 0);
		expect(way?.dataset["better"]).toBe("false");
		expect(moved?.dataset["better"]).toBe("false");
		expect(way?.getAttribute("title")).toBe("worse");
		expect(before?.getAttribute("aria-label")).toBe(
			"Churned up 17 (worse) from none. Open what is behind it.",
		);
	});

	it("says a float's change aloud as the headline writes it, and keeps it exact a pointer away", () => {
		const CSAT: ResultColumn = { ...SALES, label: "CSAT", type: "float" };
		const { moved, before } = line(CSAT, 4.043873079693, 3.87);
		expect(before?.getAttribute("aria-label")).toBe(
			"CSAT up 4.49% (+0.17, better) from 3.87. Open what is behind it.",
		);
		expect(moved?.getAttribute("title")).toBe("+0.173873079693");
	});

	it("is marked better where it fell and lower is better", () => {
		const { way, before } = line(CHURN, 12, 20);
		expect(way?.dataset["better"]).toBe("true");
		expect(before?.textContent).toBe("↓ down 40% from 20 (better)");
	});

	it("is as it was where the column says nothing: no mark, no title, no word", () => {
		const { way, moved, before } = line(REVENUE, decimal("3651"), decimal("3189"));
		expect(way?.dataset["better"]).toBeUndefined();
		expect(moved?.dataset["better"]).toBeUndefined();
		expect(way?.hasAttribute("title")).toBe(false);
		expect(before?.textContent).toBe("↑ up 14.49% from 3,189");
		expect(before?.getAttribute("aria-label")).toBe(
			"Revenue up 14.49% (+462) from 3,189. Open what is behind it.",
		);
	});

	it("says nothing of better or worse where the number did not move", () => {
		const { before } = line(SALES, decimal("12.5"), decimal("12.50"));
		expect(before?.querySelector("[data-better]")).toBeNull();
		expect(before?.textContent).toBe("No change from 12.5");
	});
});

const CHANGE: ResultColumn = {
	id: "c1",
	role: "calc",
	label: "Churn change",
	type: "decimal",
	signed: true,
	better: "lower",
};
const columns: ResultColumn[] = [
	{ id: "d1", role: "dimension", label: "Plan", type: "string" },
	CHANGE,
];

/** Each body row's change cell, after drawing a table of rows. */
function changeCells(column: ResultColumn, values: readonly ResultCell[]) {
	render(
		<TableTile
			answer={
				{ columns: [columns[0], column], rows: values.map((v, i) => [`p${String(i)}`, v]) } as never
			}
			widget={{ kind: "table", queries: {}, display: {} } as never}
			messages={ENGLISH}
			locale="en-US"
		/>,
	);
	return [...screen.getByRole("table").querySelectorAll("tbody tr")].map(
		(row) => row.children[1] as HTMLElement,
	);
}

describe("a table's column of changes", () => {
	it("marks each cell by its own value's sign, and says it in words after the value", () => {
		const cells = changeCells(CHANGE, [-3, 5, 0, null]);
		expect(cells.map((c) => c.dataset["better"])).toEqual(["true", "false", undefined, undefined]);
		expect(cells.map((c) => c.querySelector(".dd-sr-only")?.textContent)).toEqual([
			"better",
			"worse",
			undefined,
			undefined,
		]);
		// The text a reader sees is the value as it was written before.
		expect(cells[0]?.textContent).toBe("−3better");
	});

	it("marks nothing in a column that says no way is better, or is no change", () => {
		const { better: _better, ...plain } = CHANGE;
		expect(changeCells(plain, [-3, 5]).map((c) => c.dataset["better"])).toEqual([
			undefined,
			undefined,
		]);
		cleanup();
		const { signed: _signed, ...level } = CHANGE;
		expect(changeCells(level, [-3, 5]).map((c) => c.dataset["better"])).toEqual([
			undefined,
			undefined,
		]);
	});
});

describe("the theme", () => {
	it("draws better in the good colour and worse in the danger colour, on the number line and the table", () => {
		const good = /\[data-better="true"\][^{]*\{[^}]*color: var\(--dd-good\)/u;
		const bad = /\[data-better="false"\][^{]*\{[^}]*color: var\(--dd-danger\)/u;
		expect(theme).toMatch(good);
		expect(theme).toMatch(bad);
		for (const part of [".dd-number-way", ".dd-number-moved", ".dd-table td"])
			expect(theme).toContain(`${part}[data-better="true"]`);
	});
});
