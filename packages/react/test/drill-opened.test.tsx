import type { DrillState, TileAnswer, ViewState } from "@derive-to/dashboards-core";
import { decodeView } from "@derive-to/dashboards-core/schema";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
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

	it("marks no row for a drill of another row that no click here opened: Back, a link", async () => {
		const page: Page = {};
		render(
			<DashboardsProvider client={fakeClient([])} locale="en-US">
				<Host page={page} />
			</DashboardsProvider>,
		);
		fireEvent.click(
			await screen.findByRole("button", { name: /^open, 3\. Open what is behind it\.$/u }),
		);
		await screen.findByRole("dialog", { name: "By status" });
		await waitFor(() => {
			expect(marked()).toContain("open");
		});
		const clicked = viewOf(page);
		// The address of a drill into another row of the same tile, read as a page reads it.
		act(() => {
			page.go?.(otherRow(clicked));
		});
		await waitFor(() => {
			expect(pathShown(page)).toEqual(OTHER);
		});
		expect(marked()).toBe("");
		// Back to the drill the click opened: its row is marked again.
		act(() => {
			page.go?.(clicked);
		});
		await waitFor(() => {
			expect(marked()).toContain("open");
		});
	});
});

/** The text of the row marked as the one the drill opened from; "" when none is. */
const marked = () => document.querySelector("tr[data-open]")?.textContent ?? "";

/** What a page keeps of the dashboard: its view, and a way to set it as Back does. */
type Page = { view?: ViewState; go?: (view: ViewState) => void };

const viewOf = (page: Page) => page.view ?? decodeView([]).view;

const OTHER = ["status#1"];
const pathShown = (page: Page) => page.view?.drill?.path;

/** The view with its drill moved to another row of the same tile. */
function otherRow(at: ViewState): ViewState {
	return at.drill === undefined ? at : { ...at, drill: { ...at.drill, path: OTHER } };
}

/** A host that keeps the view, as a page with the view in its address does. */
function Host({ page }: { page: Page }) {
	const [view, setView] = useState<ViewState>(decodeView([]).view);
	page.view = view;
	page.go = setView;
	return (
		<Dashboard
			id="default:acme"
			view={view}
			onViewChange={(next) => {
				setView(next);
			}}
		/>
	);
}
