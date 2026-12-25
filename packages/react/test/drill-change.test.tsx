import type { DrillGroupedView, ResultCell, ResultColumn } from "@derive-to/dashboards-core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { signedChange } from "../src/change-text";
import { Bars } from "../src/drill/Bars";
import { DashboardsProvider, ENGLISH } from "../src/index";
import { fakeClient, receipt } from "./fake";

afterEach(cleanup);

// A Breakdown of the change says each group now, what it was, and how it moved. How it moved
// is written as the line itself is: a rate's change in points (the difference of two percents
// is no percent of anything, and no fraction either), an amount's as an amount. It read
// "7.6%, was 12%, −0.041".

const dimension: ResultColumn = { id: "d1", role: "dimension", label: "Reason", type: "string" };
const before = (type: ResultColumn["type"]): ResultColumn => ({
	id: "c1",
	role: "calc",
	label: "Before",
	type,
	signed: true,
});
const change = (type: ResultColumn["type"]): ResultColumn => ({
	id: "c2",
	role: "calc",
	label: "Change",
	type,
	signed: true,
});

/** A Breakdown of the change of one line, with its total row. */
const view = (line: ResultColumn, rows: ResultCell[][]): DrillGroupedView => ({
	by: "breakdown",
	member: "choice.reason",
	offered: [],
	drill: { answer: "a", closed: [] },
	change: true,
	answer: {
		columns: [dimension, line, before(line.type), change(line.type)],
		rows,
		status: "complete",
		receipt,
	},
});

const draw = (line: ResultColumn, rows: ResultCell[][]) =>
	render(
		<DashboardsProvider client={fakeClient([])} locale="en-US">
			<Bars view={view(line, rows)} entry="m1" onOpen={() => {}} />
		</DashboardsProvider>,
	);

/** Each group's row of the table, now, before and the change, as its cells read; then the total's. */
const rowsOf = (selector: string) =>
	[...document.querySelectorAll(selector)].map((row) =>
		[...row.querySelectorAll(".dd-drill-cell")].map((cell) => cell.textContent).join(" | "),
	);
const values = () => rowsOf(".dd-drill-change tbody tr");
const totals = () => rowsOf(".dd-drill-change tfoot tr");

describe("a Breakdown of the change", () => {
	it("writes a rate's change in points, whichever way its column holds a rate", () => {
		const share: ResultColumn = {
			id: "m1",
			role: "measure",
			label: "Acceptance rate",
			type: "float",
			format: "percent",
			fraction: true,
		};
		draw(share, [
			["Technical issues", 0.076, 0.117, -0.041],
			["Only needed it for a project", 0.28, 0.248, 0.032],
			["Too expensive", 0.25, 0.2496, 0.0004],
			[{ mark: "all" }, 0.246, 0.2508, -0.0048],
		]);
		// A rate and what it was keep the decimals their change is written to, so a row
		// adds up: "7.6%, was 12%, −4.1 pts" left the reader at 4.4.
		expect(values()).toEqual([
			"7.6% | 11.7% | −4.1 pts",
			"28% | 24.8% | +3.2 pts",
			// A move under a twentieth of a point is written to the figures that show it.
			"25% | 24.96% | +0.04 pts",
		]);
		expect(totals()).toEqual(["24.6% | 25.08% | −0.48 pts"]);
		// Each column says which period it is: the field, now, before, the change.
		expect(screen.getAllByRole("columnheader").map((s) => s.textContent?.trim())).toEqual([
			"Reason",
			"Now",
			"Before",
			"Change · largest move first",
		]);
		expect(
			screen.getByRole("columnheader", { name: /largest move first/u }).getAttribute("aria-sort"),
		).toBe("other");
		fireEvent.click(screen.getByRole("button", { name: "Now" }));
		expect(values()[0]).toContain("28% |");
		expect(screen.getByRole("columnheader", { name: "Now" }).getAttribute("aria-sort")).toBe(
			"descending",
		);
		cleanup();
		const { fraction: _fraction, ...points } = share;
		draw(points, [["Technical issues", 7.6, 11.7, -4.1]]);
		expect(values()).toEqual(["7.6% | 11.7% | −4.1 pts"]);
	});

	it("writes an amount's change as an amount, with its sign", () => {
		const revenue: ResultColumn = {
			id: "m1",
			role: "measure",
			label: "Revenue",
			type: "decimal",
			unit: "USD",
		};
		const usd = (v: string): ResultCell => ({ t: "decimal", v });
		draw(revenue, [
			["Discount", usd("821.50"), usd("700"), usd("121.50")],
			["Pause", usd("183"), usd("200.25"), usd("-17.25")],
			[{ mark: "all" }, usd("1004.50"), usd("900.25"), usd("104.25")],
		]);
		expect(values()).toEqual(["$821.50 | $700 | +$121.50", "$183 | $200.25 | −$17.25"]);
		expect(totals()).toEqual(["$1,004.50 | $900.25 | +$104.25"]);
	});

	it.each([
		["not a number", Number.NaN],
		["without end", Number.POSITIVE_INFINITY],
		["without end below nothing", Number.NEGATIVE_INFINITY],
	])("writes a rate's change that is %s as no value, never as points", (_what, size) => {
		// A float engine can answer a change of no number: it read "−NaN pts" and "+∞ pts".
		const rate: ResultColumn = { ...change("float"), format: "percent", fraction: true };
		expect(signedChange(size, rate, { locale: "en-US", messages: ENGLISH })).toBe("–");
	});

	it("writes a rate's change to the decimals the host asks of a percent", () => {
		const rate: ResultColumn = { ...change("float"), format: "percent", fraction: true };
		const said = (size: number, percentPlaces?: number) =>
			signedChange(size, rate, { locale: "en-US", messages: ENGLISH, percentPlaces });
		expect([said(0.02), said(0.02, 1), said(0.0004), said(0.0004, 1)]).toEqual([
			"+2 pts",
			"+2.0 pts",
			"+0.04 pts",
			"+0.04 pts",
		]);
	});

	it.each([
		[Number.NaN, 0.25, "+25 pts"],
		[-1, 0.25, "+25 pts"],
		[7, 0.25, "+25.000000 pts"],
		[7, 4e-9, "+0.0000004 pts"],
	])("takes %d decimals as the nearest count it can write", (percentPlaces, size, said) => {
		const rate: ResultColumn = { ...change("float"), format: "percent", fraction: true };
		const format = { locale: "en-US", messages: ENGLISH, percentPlaces };
		expect(signedChange(size, rate, format)).toBe(said);
	});

	it("keeps the comparison and its total when the displayed groups are new", () => {
		const deals: ResultColumn = { id: "m1", role: "measure", label: "Deals", type: "int" };
		draw(deals, [
			["New", 8, null, null],
			[{ mark: "all" }, 8, 12, -4],
		]);
		expect(values()).toEqual(["8 | – | –"]);
		expect(totals()).toEqual(["8 | 12 | −4"]);
	});

	it("writes a count's change as before", () => {
		const deals: ResultColumn = { id: "m1", role: "measure", label: "Deals", type: "int" };
		draw(deals, [["Ada", 9, 3, 6]]);
		expect(values()).toEqual(["9 | 3 | +6"]);
	});
});
