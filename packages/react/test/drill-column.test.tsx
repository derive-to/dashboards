import type { DrillState } from "@derive-to/dashboards-core";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DrillColumn, type InModal } from "../src/drill/modal-context";
import { DashboardsProvider, DrillPanel } from "../src/index";
import { fakeClient } from "./fake";

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

// What the dashboard's modal gives the panel inside it (`DrillColumn`): the tile's chart to
// draw over the details, where the arrows along the marks sit, a way to say an answer is on its
// way, and a way to put the column at its top. Each is the panel's to use as the window's
// design says, whatever the modal around it decides.

const placed: DrillState = {
	origin: { kind: "dashboard", dashboardId: "default:acme", widgetId: "byStatus", picks: {} },
	execution: "exec",
	path: ["status#0"],
	view: { by: "breakdown", member: "task.team.name" },
};

function column() {
	return {
		top: <div className="the-chart" />,
		marksAbove: true,
		busy: vi.fn<(busy: boolean) => void>(),
		toTop: vi.fn<() => void>(),
	} satisfies InModal;
}

function show(state: DrillState, value: InModal) {
	const client = fakeClient([]);
	const panel = (at: DrillState) => (
		<DashboardsProvider client={client} locale="en-US">
			<DrillColumn.Provider value={value}>
				<DrillPanel state={at} onStateChange={() => {}} title="By status" />
			</DrillColumn.Provider>
		</DashboardsProvider>
	);
	const drawn = render(panel(state));
	return {
		again: (at: DrillState) => {
			drawn.rerender(panel(at));
		},
	};
}

/** The class of each of the panel's own parts, in the order they are drawn. */
const order = () =>
	[...(document.querySelector(".dd-drill")?.children ?? [])].map((el) => el.classList[0]);

describe("the tile's chart, given by the modal", () => {
	it("is drawn between the top row and the subject, for a step of a mark", async () => {
		show(placed, column());
		await screen.findByRole("heading", { name: "open" });
		expect(order().slice(0, 3)).toEqual(["dd-panel-head", "dd-drill-ontop", "dd-drill-subject"]);
		expect(document.querySelector(".dd-drill-ontop > .the-chart")).not.toBeNull();
	});

	it("is drawn for the whole tile's own step too, under a top row that leaves the title to the name", async () => {
		show({ ...placed, path: [], view: { by: "items" } }, column());
		await screen.findByRole("heading", { name: "By status" });
		expect(order().slice(0, 3)).toEqual(["dd-panel-head", "dd-drill-ontop", "dd-drill-subject"]);
		expect(document.querySelector(".dd-drill-head .dd-drill-source")).toBeNull();
	});

	it("is not drawn for a view that takes the width", async () => {
		show({ ...placed, view: { by: "items", fields: true } }, column());
		await screen.findByRole("heading", { name: "open" });
		expect(document.querySelector(".dd-drill-ontop")).toBeNull();
	});
});

describe("the panel inside the modal", () => {
	it("says an answer is on its way, and that it has landed", async () => {
		const value = column();
		show(placed, value);
		await screen.findByRole("heading", { name: "open" });
		await waitFor(() => {
			expect(value.busy.mock.calls.map(([busy]) => busy)).toEqual([true, false]);
		});
	});

	it("puts the column at its top for a new step, and not for another view of the same step", async () => {
		const value = column();
		const { again } = show(placed, value);
		await screen.findByRole("heading", { name: "open" });
		expect(value.toTop).not.toHaveBeenCalled();
		again({ ...placed, view: { by: "items" } });
		expect(value.toTop).not.toHaveBeenCalled();
		again({ ...placed, path: ["status#0", "team#1"] });
		expect(value.toTop).toHaveBeenCalledTimes(1);
	});

	it("puts the arrows along the marks in the top row where the modal says, and the field's label alone over the name", async () => {
		show(placed, column());
		const name = await screen.findByRole("heading", { name: "open" });
		expect(name.previousElementSibling?.textContent).toBe("Status");
		expect(document.querySelector(".dd-drill-over .dd-drill-beside")).toBeNull();
	});
});
