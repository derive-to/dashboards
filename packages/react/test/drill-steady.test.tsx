import type { DrillBody, DrillState } from "@derive-to/dashboards-core";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { DashboardsProvider, DrillPanel } from "../src/index";
import { fakeClient } from "./fake";

afterEach(cleanup);

const state: DrillState = {
	origin: { kind: "dashboard", dashboardId: "default:acme", widgetId: "byStatus", picks: {} },
	execution: "exec",
	path: ["status#0"],
	view: { by: "breakdown", member: "task.team.name" },
};

/** A client whose answer to a search never comes, as a slow read would not yet. */
function slowSearch() {
	const real = fakeClient([]);
	return {
		...real,
		drill: (body: DrillBody, signal?: AbortSignal) =>
			body.state.view.by === "breakdown" && body.state.view.search !== undefined
				? new Promise<never>(() => {
						// It never answers.
					})
				: real.drill(body, signal),
	};
}

describe("a drill loading a new view of the same step", () => {
	it("keeps the last view and its controls on screen, marked busy, so typing goes on", async () => {
		const ignore = () => {
			// The host keeps its state.
		};
		const client = slowSearch();
		const { rerender } = render(
			<DashboardsProvider client={client} locale="en-US">
				<DrillPanel state={state} onStateChange={ignore} title="By status" />
			</DashboardsProvider>,
		);
		// The field drawn is the pressed one of the buttons Breakdown offers.
		expect(await screen.findByRole("button", { name: "Team", pressed: true })).toBeTruthy();
		const searched = { ...state, view: { ...state.view, search: "Co" } };
		act(() => {
			rerender(
				<DashboardsProvider client={client} locale="en-US">
					<DrillPanel state={searched} onStateChange={ignore} title="By status" />
				</DashboardsProvider>,
			);
		});
		expect(screen.getByRole("button", { name: "Team", pressed: true })).toBeTruthy();
		expect(document.querySelector(".dd-drill-body[aria-busy=true]")).not.toBeNull();
		expect(document.querySelector(".dd-drill-skeleton")).toBeNull();
	});
});
