import type { DrillBody, DrillState } from "@derive-to/dashboards-core";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { DashboardsProvider, type DrillController, useDrill } from "../src/index";
import { fakeClient } from "./fake";

afterEach(cleanup);

const items: DrillState = {
	origin: { kind: "dashboard", dashboardId: "default:acme", widgetId: "byStatus", picks: {} },
	execution: "exec",
	path: ["status#0"],
	view: { by: "items" },
};

describe("Refresh on a drill", () => {
	it("reads the summary again with the rows, never pairing new rows with an old count", async () => {
		const asked: DrillBody[] = [];
		const held: { d?: DrillController } = {};
		function Probe({ state }: { state: DrillState }) {
			held.d = useDrill({
				state,
				onStateChange: () => {
					// The host keeps its state.
				},
			});
			return null;
		}
		const client = fakeClient([], asked);
		const { rerender } = render(
			<DashboardsProvider client={client} locale="en-US">
				<Probe state={{ ...items, view: { by: "breakdown", member: "task.team.name" } }} />
			</DashboardsProvider>,
		);
		await waitFor(() => {
			expect(asked).toHaveLength(1);
		});
		rerender(
			<DashboardsProvider client={client} locale="en-US">
				<Probe state={items} />
			</DashboardsProvider>,
		);
		await waitFor(() => {
			expect(asked).toHaveLength(2);
		});
		// Another view of a known step skips its summary...
		expect(asked[1]?.summary).toBe(false);
		act(() => {
			held.d?.retry();
		});
		await waitFor(() => {
			expect(asked).toHaveLength(3);
		});
		// ...but Refresh reads it again.
		expect(asked[2]?.summary).toBeUndefined();
	});
});
