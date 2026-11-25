import type { DrillBody, DrillState } from "@derive-to/dashboards-core";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { StrictMode, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	Dashboard,
	type DashboardsClient,
	DashboardsProvider,
	type DrillEvent,
	DrillPanel,
	useDrill,
} from "../src/index";
import { fakeClient } from "./fake";

afterEach(cleanup);

/** A host that keeps its drill where it is. */
const ignore = () => {
	// The drill stays where it is.
};

/** The dashboard with the fake client; `drills` collects what each drill asked the server. */
function show(props: Partial<Parameters<typeof Dashboard>[0]> = {}) {
	const drills: DrillBody[] = [];
	render(
		<DashboardsProvider client={fakeClient([], drills)} locale="en-US">
			<Dashboard id="default:acme" {...props} />
		</DashboardsProvider>,
	);
	return drills;
}

const openRow = async () => {
	const row = await screen.findByRole("button", { name: /^open, 3\. Open what is behind it\.$/u });
	fireEvent.click(row);
	return screen.findByRole("dialog", { name: "By status" });
};

describe("<Dashboard> drills as is", () => {
	it("opens a table row's drill over the dashboard, titled by the tile and its value", async () => {
		const drills = show();
		const panel = await openRow();
		expect(within(panel).queryByRole("complementary")).toBeNull();
		// The step's value is the panel's heading, under its field.
		expect((await within(panel).findByRole("heading", { name: "open" })).textContent).toBe("open");
		expect(drills[0]?.state.path).toEqual(["status#0"]);
		expect(await within(panel).findByText("Core")).toBeTruthy();
		// One read for the step. Where the modal has a side for the step over time it reads that
		// beside it, without asking for the summary it already has; this page's window has no
		// width, so the details stand alone and nothing more is read.
		const beside = drills.filter((d) => d.state.view.by === "trend");
		expect(drills.length - beside.length).toBe(1);
		expect(beside.every((d) => d.summary === false)).toBe(true);
	});

	it("opens Records directly when a phone user chooses Rows", async () => {
		vi.stubGlobal("matchMedia", (query: string) => ({
			matches: query === "(max-width: 640px)",
			addEventListener: () => {},
			removeEventListener: () => {},
		}));
		try {
			show();
			fireEvent.click(await screen.findByRole("button", { name: "Rows behind By status" }));
			expect(await screen.findByText("Fix login")).toBeTruthy();
			expect(screen.queryByRole("button", { name: "View details" })).toBeNull();
		} finally {
			vi.unstubAllGlobals();
		}
	});

	it("dismisses the drawer from its backdrop and keeps a press that started inside it", async () => {
		show();
		const panel = await openRow();
		const drawer = screen.getByRole("dialog", { name: "By status" });
		fireEvent.pointerDown(await within(panel).findByRole("heading", { name: "open" }));
		fireEvent.pointerUp(drawer);
		expect(drawer.isConnected).toBe(true);
		fireEvent.pointerDown(drawer);
		fireEvent.pointerUp(drawer);
		// It goes back into its tile first, then it is gone.
		await waitFor(() => {
			expect(screen.queryByRole("dialog")).toBeNull();
		});
	});

	it("loads under Strict Mode, whose quick unmount and mount does not abort the read", async () => {
		const base = fakeClient([], []);
		// A drill that takes a moment and honors its abort signal, as a real request does.
		const client: DashboardsClient = {
			...base,
			drill: (body, signal) =>
				new Promise((resolve, reject) => {
					signal?.addEventListener("abort", () => {
						reject(new DOMException("Aborted", "AbortError"));
					});
					setTimeout(() => {
						resolve(base.drill(body));
					}, 20);
				}),
		};
		render(
			<StrictMode>
				<DashboardsProvider client={client} locale="en-US">
					<Dashboard id="default:acme" />
				</DashboardsProvider>
			</StrictMode>,
		);
		const panel = await openRow();
		expect(await within(panel).findByText("Core")).toBeTruthy();
		expect(within(panel).queryByText(/Couldn't load/u)).toBeNull();
	});

	it("opens a number at the root of its tile, with Enter as with a click", async () => {
		const drills = show();
		const number = await screen.findByRole("button", { name: /^Open 1,234\. Open/u });
		fireEvent.keyDown(number, { key: "Enter" });
		expect(await screen.findByRole("dialog", { name: "Open tasks" })).toBeTruthy();
		expect(drills[0]?.state.path).toEqual(["num#0"]);
	});

	it("goes a step deeper from a Breakdown bar; Back walks up to the view it left and Close returns to the board", async () => {
		const changes: string[] = [];
		show({
			onViewChange: (view, { history }) => {
				changes.push(`${history}:${String(view.drill?.path.length)}`);
			},
		});
		const panel = await openRow();
		fireEvent.click(await within(panel).findByRole("button", { name: /Core/u }));
		expect(await within(panel).findByText("Fix login")).toBeTruthy();
		fireEvent.click(within(panel).getByRole("button", { name: "Back" }));
		fireEvent.click(within(panel).getByRole("button", { name: "Close" }));
		// The host hears the drill is closed once the modal has gone back into its tile.
		await waitFor(() => {
			expect(changes).toEqual([
				"push:1",
				"replace:1",
				"push:2",
				"replace:2",
				"push:1",
				"push:undefined",
			]);
		});
	});

	it("opens a number's period before in that period, and says when some marks do not open", async () => {
		const drills = show();
		fireEvent.click(await screen.findByRole("button", { name: / from 1,000\. Open/u }));
		await expect.poll(() => drills.at(-1)?.state.path).toEqual(["before#p0"]);
		expect(screen.getByText(/Only the first rows of this answer open/u)).toBeTruthy();
	});

	it("is off with drill={false}: no mark opens and no Rows button", async () => {
		show({ drill: false });
		expect(await screen.findByText("1,234")).toBeTruthy();
		expect(screen.queryByRole("button", { name: /Open what is behind it/u })).toBeNull();
		expect(screen.queryByRole("button", { name: "Rows behind Open tasks" })).toBeNull();
	});

	it("links items with itemHref, and onItem takes a plain click", async () => {
		const onItem = vi.fn<(item: unknown, context: unknown) => void>();
		show({ itemHref: (item) => `/tasks/${item.id}`, onItem });
		const panel = await openRow();
		fireEvent.click(within(panel).getByRole("tab", { name: "Tasks 3" }));
		const link = await within(panel).findByRole("link", { name: /Fix login/u });
		expect(link.getAttribute("href")).toBe("/tasks/t1");
		fireEvent.click(link, { button: 0 });
		expect(onItem).toHaveBeenCalledWith(expect.objectContaining({ id: "t1" }), expect.anything());
	});
});

describe("placing the parts", () => {
	it("hands a drill to the host when it takes it, and its own DrillPanel opens it", async () => {
		function Host() {
			const [drill, setDrill] = useState<DrillState>();
			return (
				<>
					<Dashboard
						id="default:acme"
						onDrill={(event: DrillEvent) => {
							event.preventDefault();
							setDrill(event.state);
						}}
					/>
					<div data-testid="drawer">
						<DrillPanel
							state={drill}
							title="Drawer"
							onStateChange={(next) => {
								setDrill(next);
							}}
						/>
					</div>
				</>
			);
		}
		render(
			<DashboardsProvider client={fakeClient([])} locale="en-US">
				<Host />
			</DashboardsProvider>,
		);
		fireEvent.click(await screen.findByRole("button", { name: /^open, 3\. Open/u }));
		const drawer = screen.getByTestId("drawer");
		expect(await within(drawer).findByRole("complementary", { name: "Drawer" })).toBeTruthy();
		expect(screen.queryByRole("dialog", { name: "By status" })).toBeNull();
	});

	it("drives a drill headless with useDrill", async () => {
		const state: DrillState = {
			origin: { kind: "dashboard", dashboardId: "default:acme", widgetId: "byStatus", picks: {} },
			execution: "exec",
			path: ["status#0"],
			view: { by: "items" },
		};
		function Mine() {
			const d = useDrill({ state, onStateChange: ignore });
			return <p>{`${String(d.items.items.length)} of ${String(d.summary?.noun?.other)}`}</p>;
		}
		render(
			<DashboardsProvider client={fakeClient([])} locale="en-US">
				<Mine />
			</DashboardsProvider>,
		);
		expect(await screen.findByText("1 of tasks")).toBeTruthy();
	});

	it("draws a DrillPanel over a controller the host holds, with no state of its own", async () => {
		const state: DrillState = {
			origin: { kind: "dashboard", dashboardId: "default:acme", widgetId: "byStatus", picks: {} },
			execution: "exec",
			path: ["status#0"],
			view: { by: "items" },
		};
		function Mine() {
			const d = useDrill({ state, onStateChange: ignore });
			return <DrillPanel controller={d} title="Mine" />;
		}
		render(
			<DashboardsProvider client={fakeClient([])} locale="en-US">
				<Mine />
			</DashboardsProvider>,
		);
		expect(await screen.findByRole("complementary", { name: "Mine" })).toBeTruthy();
	});
});
