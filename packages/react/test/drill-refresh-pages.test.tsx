import type { DrillAnswer, DrillBody, DrillState } from "@derive-to/dashboards-core";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { DashboardsProvider, type DrillController, useDrill } from "../src/index";
import { fakeClient } from "./fake";

afterEach(cleanup);

const state: DrillState = {
	origin: { kind: "dashboard", dashboardId: "default:acme", widgetId: "byStatus", picks: {} },
	execution: "exec",
	path: ["status#0"],
	view: { by: "items" },
};

/** A server whose first page is sealed anew on each read: page cursors name their generation. */
function server(holdOldPage = false) {
	let generation = 0;
	const release: (() => void)[] = [];
	const page = (id: string, next?: string): DrillAnswer => ({
		state,
		path: [],
		view: {
			by: "items",
			source: "task",
			columns: [],
			items: [{ source: "task", id, values: {} }],
			sort: "records",
			...(next === undefined ? {} : { next }),
		},
	});
	const drill = (body: DrillBody): Promise<DrillAnswer> => {
		const after = body.page?.after;
		if (after === undefined) {
			generation += 1;
			return Promise.resolve(page(`g${String(generation)}-1`, `g${String(generation)}`));
		}
		const answer = page(`${after}-2`);
		// The first generation's page two waits until the test lets it go.
		if (after === "g1" && holdOldPage)
			return new Promise((resolve) => {
				release.push(() => {
					resolve(answer);
				});
			});
		return Promise.resolve(answer);
	};
	return { client: { ...fakeClient([]), drill }, release };
}

describe("Show more after Refresh", () => {
	it("drops the old pages and reads the new chain's page two", async () => {
		const held: { d?: DrillController } = {};
		function Probe() {
			held.d = useDrill({
				state,
				onStateChange: () => {
					// The host keeps its state.
				},
			});
			return null;
		}
		const { client } = server();
		render(
			<DashboardsProvider client={client} locale="en-US">
				<Probe />
			</DashboardsProvider>,
		);
		const ids = () => held.d?.items.items.map((i) => i.id);
		await waitFor(() => {
			expect(ids()).toEqual(["g1-1"]);
		});
		await act(() => held.d?.items.more());
		expect(ids()).toEqual(["g1-1", "g1-2"]);
		act(() => {
			held.d?.retry();
		});
		await waitFor(() => {
			expect(ids()).toEqual(["g2-1"]);
		});
		await act(() => held.d?.items.more());
		expect(ids()).toEqual(["g2-1", "g2-2"]);
	});

	it("ignores a page of the old chain that lands after the refresh", async () => {
		const held: { d?: DrillController } = {};
		function Probe() {
			held.d = useDrill({
				state,
				onStateChange: () => {
					// The host keeps its state.
				},
			});
			return null;
		}
		const { client, release } = server(true);
		render(
			<DashboardsProvider client={client} locale="en-US">
				<Probe />
			</DashboardsProvider>,
		);
		const ids = () => held.d?.items.items.map((i) => i.id);
		await waitFor(() => {
			expect(ids()).toEqual(["g1-1"]);
		});
		// Page two is in flight when Refresh starts. Its transport returns even after abort.
		let late: Promise<void> | undefined;
		act(() => {
			late = held.d?.items.more();
		});
		expect(release).toHaveLength(1);
		act(() => {
			held.d?.retry();
		});
		await waitFor(() => {
			expect(ids()).toEqual(["g2-1"]);
		});
		await act(async () => {
			release[0]?.();
			await late;
		});
		expect(ids()).toEqual(["g2-1"]);
		expect(held.d?.items.loadingMore).toBe(false);
		await act(() => held.d?.items.more());
		expect(ids()).toEqual(["g2-1", "g2-2"]);
	});
});

it("opening all record fields and going back preserves the loaded pages", async () => {
	const held: { d?: DrillController } = {};
	function Probe() {
		const [current, set] = useState<DrillState | undefined>(state);
		held.d = useDrill({ state: current, onStateChange: set });
		return null;
	}
	const { client } = server();
	render(
		<DashboardsProvider client={client} locale="en-US">
			<Probe />
		</DashboardsProvider>,
	);
	const ids = () => held.d?.items.items.map((i) => i.id);
	await waitFor(() => {
		expect(ids()).toEqual(["g1-1"]);
	});
	await act(() => held.d?.items.more());
	act(() => {
		held.d?.setView({ by: "items", fields: true }, "push");
	});
	expect(held.d?.view).toEqual({ by: "items", fields: true });
	expect(ids()).toEqual(["g1-1", "g1-2"]);
	act(() => {
		held.d?.back();
	});
	expect(held.d?.state).toEqual(state);
	expect(ids()).toEqual(["g1-1", "g1-2"]);
});
