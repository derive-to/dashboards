import type { DrillState, TileAnswer } from "@derive-to/dashboards-core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { OpenedMark } from "../src/drill/props";
import { tileDrill } from "../src/drill/props";
import { Dashboard, DashboardsProvider } from "../src/index";
import { ENGLISH } from "../src/messages";
import { fakeClient, receipt } from "./fake";

afterEach(cleanup);

const answer: TileAnswer = {
	widgetId: "w",
	columns: [
		{ id: "d1", role: "dimension", label: "Status", type: "string" },
		{ id: "m1", role: "measure", label: "Tasks", type: "int" },
	],
	rows: [
		["open", { t: "int", v: "3" }],
		["done", { t: "int", v: "5" }],
	],
	status: "complete",
	receipt,
	drill: { execution: "exec", answer: "status" },
};
const origin = { kind: "dashboard", dashboardId: "d", widgetId: "w", picks: {} } as const;
const format = { locale: "en-US", messages: ENGLISH };

describe("the mark a tile's drill opened from", () => {
	it("is told to the host with the drill, as the row's place in the answer", () => {
		const told: [DrillState, OpenedMark | undefined][] = [];
		const drill = tileDrill({
			answer,
			origin,
			format,
			onDrill: (state, from) => {
				told.push([state, from]);
			},
		});
		drill?.open(answer.rows[1], "m1");
		drill?.openAll();
		expect(told.map(([state, from]) => [state.path, from])).toEqual([
			[["status#1"], { row: 1, entry: "m1" }],
			[[], undefined],
		]);
	});

	it("is the only row that says it is open, by its place or by the row itself", () => {
		const drill = tileDrill({ answer, origin, format, onDrill: () => {}, opened: { row: 1 } });
		expect([0, 1].map((row) => drill?.isOpen?.(row))).toEqual([false, true]);
		expect(answer.rows.map((row) => drill?.isOpen?.(row))).toEqual([false, true]);
	});

	it("is no row while no drill of the tile is open", () => {
		const drill = tileDrill({ answer, origin, format, onDrill: () => {} });
		expect(answer.rows.map((row) => drill?.isOpen?.(row))).toEqual([false, false]);
	});

	it("is one line of a row, where the tile has several", () => {
		const drill = tileDrill({
			answer,
			origin,
			format,
			onDrill: () => {},
			opened: { row: 0, entry: "m1" },
		});
		expect([drill?.isOpen?.(0, "m1"), drill?.isOpen?.(0, "m2")]).toEqual([true, false]);
	});
});

describe("a dashboard's table", () => {
	it("keeps the row a drill opened from marked while the drill is open, and no row after", async () => {
		render(
			<DashboardsProvider client={fakeClient([])} locale="en-US">
				<Dashboard id="default:acme" />
			</DashboardsProvider>,
		);
		const mark = await screen.findByRole("button", {
			name: /^open, 3\. Open what is behind it\.$/u,
		});
		expect(document.querySelector("tr[data-open]")).toBeNull();
		fireEvent.click(mark);
		await screen.findByRole("dialog", { name: "By status" });
		expect(document.querySelector("tr[data-open]")?.textContent).toContain("open");
	});
});
