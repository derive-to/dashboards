import type { ViewState } from "@derive-to/dashboards-core";
import { decodeView } from "@derive-to/dashboards-core/schema";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { Dashboard, type DashboardsClient, DashboardsProvider } from "../src/index";
import { fakeClient } from "./fake";

afterEach(cleanup);

// A tile of three statuses, each a row that opens, and a server that names a drill's first
// step by the status it is of. Two things ride on that name and the tile's rows: the mark of a
// drill opened from a link, which no click here made, and the marks beside a drill's own, which
// a reader steps along without going back to the tile.

const STATUSES = ["open", "done", "blocked"];
const rowOf = (step: string) => Number(step.split("#")[1]);

function threeStatuses(): DashboardsClient {
	const base = fakeClient([]);
	return {
		...base,
		async *tiles(request) {
			for await (const part of base.tiles(request)) {
				yield "result" in part && part.result.widgetId === "byStatus"
					? {
							...part,
							result: {
								...part.result,
								rows: STATUSES.map((status, i) => [status, { t: "int", v: String(i + 1) }]),
							},
						}
					: part;
			}
		},
		drill: async (body) => {
			const answer = await base.drill(body);
			return {
				...answer,
				path: body.state.path.map((step) => ({
					label: "Status",
					value: STATUSES[rowOf(step)] ?? null,
					kind: "group" as const,
				})),
			};
		},
	};
}

/** What a page keeps of the dashboard: its view, and a way to set it as a link does. */
type Page = { view?: ViewState; go?: (view: ViewState) => void };

function Host({ page, start }: { page: Page; start?: ViewState }) {
	const [view, setView] = useState<ViewState>(start ?? decodeView([]).view);
	page.view = view;
	page.go = setView;
	return <Dashboard id="default:acme" view={view} onViewChange={setView} />;
}

function show(page: Page, start?: ViewState) {
	return render(
		<DashboardsProvider client={threeStatuses()} locale="en-US">
			<Host page={page} {...(start === undefined ? {} : { start })} />
		</DashboardsProvider>,
	);
}

/** The text of the row marked as the one the drill is of; "" when none is. */
const marked = () => document.querySelector("tr[data-open]")?.textContent ?? "";
const modal = () => screen.findByRole("dialog", { name: "By status" });
const openRow = async (status: string) => {
	fireEvent.click(
		await screen.findByRole("button", { name: new RegExp(`^${status}, \\d\\. Open`, "u") }),
	);
	return modal();
};

describe("a drill opened from a link", () => {
	it("marks the row its first step names, though no click here opened it", async () => {
		const first: Page = {};
		show(first);
		await openRow("done");
		await waitFor(() => {
			expect(first.view?.drill?.path).toEqual(["status#1"]);
		});
		const link = first.view;
		cleanup();
		// The same view on a page that has never been clicked: what a link opens.
		show({}, link);
		await modal();
		await waitFor(() => {
			expect(marked()).toContain("done");
		});
	});

	it("marks the row of a drill moved to by the page's address, and the first again on the way back", async () => {
		const page: Page = {};
		show(page);
		await openRow("open");
		await waitFor(() => {
			expect(marked()).toContain("open");
		});
		const clicked = page.view;
		act(() => {
			page.go?.(moved(clicked, ["status#2"]));
		});
		await waitFor(() => {
			expect(marked()).toContain("blocked");
		});
		act(() => {
			page.go?.(moved(clicked, ["status#0"]));
		});
		await waitFor(() => {
			expect(marked()).toContain("open");
		});
	});
});

/** A view with its drill moved to another first step, as another address holds it. */
function moved(at: ViewState | undefined, path: string[]): ViewState {
	const view = at ?? decodeView([]).view;
	return view.drill === undefined ? view : { ...view, drill: { ...view.drill, path } };
}

describe("the marks beside a drill's own", () => {
	it("are counted in the top row, with the way to the one before and after", async () => {
		const page: Page = {};
		show(page);
		const dialog = await openRow("done");
		expect((await within(dialog).findByText("2 of 3")).closest(".dd-drill-head")).not.toBeNull();
		fireEvent.click(within(dialog).getByRole("button", { name: "Next" }));
		await within(dialog).findByText("3 of 3");
		expect(page.view?.drill?.path).toEqual(["status#2"]);
		expect(marked()).toContain("blocked");
		// At the last there is no next.
		expect(within(dialog).getByRole<HTMLButtonElement>("button", { name: "Next" }).disabled).toBe(
			true,
		);
		fireEvent.click(within(dialog).getByRole("button", { name: "Previous" }));
		await within(dialog).findByText("2 of 3");
		expect(marked()).toContain("done");
	});

	it("are stepped along by the arrow keys, from the panel's heading", async () => {
		const page: Page = {};
		show(page);
		const dialog = await openRow("open");
		await within(dialog).findByText("1 of 3");
		const heading = within(dialog).getByRole("heading", { level: 3 });
		fireEvent.keyDown(heading, { key: "ArrowRight" });
		await within(dialog).findByText("2 of 3");
		fireEvent.keyDown(within(dialog).getByRole("heading", { level: 3 }), { key: "ArrowLeft" });
		await within(dialog).findByText("1 of 3");
		// Before the first there is none: the key does nothing.
		fireEvent.keyDown(within(dialog).getByRole("heading", { level: 3 }), { key: "ArrowLeft" });
		expect(page.view?.drill?.path).toEqual(["status#0"]);
	});

	it("leave a chart its own arrow keys", async () => {
		const page: Page = {};
		show(page);
		const dialog = await openRow("open");
		await within(dialog).findByText("1 of 3");
		const chart = document.createElement("div");
		chart.className = "dd-tile";
		chart.tabIndex = 0;
		dialog.querySelector(".dd-drill-subject")?.before(chart);
		fireEvent.keyDown(chart, { key: "ArrowRight" });
		expect(page.view?.drill?.path).toEqual(["status#0"]);
		chart.remove();
	});

	it("leave a row of tabs its own arrow keys", async () => {
		const page: Page = {};
		show(page);
		const dialog = await openRow("open");
		await within(dialog).findByText("1 of 3");
		fireEvent.keyDown(within(dialog).getByRole("tab", { selected: true }), { key: "ArrowRight" });
		expect(page.view?.drill?.path).toEqual(["status#0"]);
	});

	it("are one step of history: Back leaves the drill, however many were stepped through", async () => {
		const page: Page = {};
		const changes: string[] = [];
		render(
			<DashboardsProvider client={threeStatuses()} locale="en-US">
				<Recording page={page} changes={changes} />
			</DashboardsProvider>,
		);
		const dialog = await openRow("open");
		await within(dialog).findByText("1 of 3");
		const before = changes.length;
		fireEvent.click(within(dialog).getByRole("button", { name: "Next" }));
		await within(dialog).findByText("2 of 3");
		expect(changes.slice(before)).not.toContain("push");
	});
});

/** A host that also keeps how each change of view asked to be written to history. */
function Recording({ page, changes }: { page: Page; changes: string[] }) {
	const [view, setView] = useState<ViewState>(decodeView([]).view);
	page.view = view;
	return (
		<Dashboard
			id="default:acme"
			view={view}
			onViewChange={(next, change) => {
				changes.push(change.history);
				setView(next);
			}}
		/>
	);
}
