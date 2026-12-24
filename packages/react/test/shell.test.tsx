import {
	type DrillBody,
	type DrillState,
	defineKind,
	type TilesRequest,
} from "@derive-to/dashboards-core";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import {
	Dashboard,
	type DashboardShell,
	type DashboardsClient,
	DashboardsProvider,
	kindView,
} from "../src/index";
import { doc, fakeClient } from "./fake";

afterEach(cleanup);

/** The fake dashboard's tabs and tiles, as a host that already holds them would give them. */
const shell: DashboardShell = {
	tabs: doc.tabs,
	widgets: Object.fromEntries(
		Object.entries(doc.widgets).map(([id, w]) => [id, { kind: w.kind, title: w.title }]),
	),
};

/** A client whose dashboard read waits until `answer` is called. */
function heldClient() {
	const calls: TilesRequest[] = [];
	const drills: DrillBody[] = [];
	const base = fakeClient(calls, drills);
	let answer = (): void => {};
	const read = new Promise<void>((resolve) => {
		answer = resolve;
	});
	const client: DashboardsClient = {
		...base,
		getDashboard: async (id) => {
			await read;
			return base.getDashboard(id);
		},
	};
	return {
		client,
		calls,
		drills,
		answer: () => {
			answer();
		},
	};
}

/** A link's drill into the open tile, as an address names it. */
const linked: DrillState = {
	origin: { kind: "dashboard", dashboardId: "acme", widgetId: "open", picks: {} },
	execution: "exec",
	entry: "m1",
	path: [],
	view: { by: "items" },
};

describe("a dashboard's shell", () => {
	it("draws the host's tabs and tiles while the document is read, and asks for no tile until then", async () => {
		const { client, calls, answer } = heldClient();
		render(
			<DashboardsProvider client={client} locale="en-US">
				<Dashboard id="acme" editable={false} shell={shell} />
			</DashboardsProvider>,
		);
		expect(await screen.findByText("Open tasks")).toBeTruthy();
		expect(screen.getByText("By status")).toBeTruthy();
		// The board says it is loading, once, while no tile is asked.
		expect(screen.getAllByRole("status").map((node) => node.textContent)).toContain("Loading");
		expect(document.querySelector(".dd-board")?.getAttribute("aria-busy")).toBe("true");
		// The shell's status is outside the busy board, so it is announced while the board is busy.
		const status = document.querySelector('p.dd-sr[role="status"]');
		expect(status?.textContent).toBe("Loading");
		expect(status?.closest(".dd-board")).toBeNull();
		await new Promise((resolve) => {
			setTimeout(resolve, 30);
		});
		expect(calls).toHaveLength(0);
		answer();
		await expect.poll(() => calls.length).toBeGreaterThan(0);
		expect(screen.getByText("Open tasks")).toBeTruthy();
		expect(document.querySelector(".dd-board")?.getAttribute("aria-busy")).toBe("false");
	});

	it("keeps the link's filters while it shows the shell, which has none of the dashboard's", async () => {
		const { client, calls, answer } = heldClient();
		const picks = { range: { last: 7, unit: "day", includeCurrent: true } } as const;
		render(
			<DashboardsProvider client={client} locale="en-US">
				<Dashboard
					id="acme"
					editable={false}
					shell={shell}
					view={{ picks }}
					onViewChange={() => {}}
				/>
			</DashboardsProvider>,
		);
		expect(await screen.findByText("Open tasks")).toBeTruthy();
		expect(screen.queryByText(/This link asked for/u)).toBeNull();
		answer();
		await expect.poll(() => calls.length).toBeGreaterThan(0);
		expect(calls[0]?.picks).toEqual(picks);
		expect(screen.queryByText(/This link asked for/u)).toBeNull();
	});

	it("opens a linked drill once the dashboard is read, never from the shell", async () => {
		const { client, drills, answer } = heldClient();
		render(
			<DashboardsProvider client={client} locale="en-US">
				<Dashboard
					id="acme"
					editable={false}
					shell={shell}
					view={{ picks: {}, drill: linked }}
					onViewChange={() => {}}
				/>
			</DashboardsProvider>,
		);
		expect(await screen.findByText("Open tasks")).toBeTruthy();
		await new Promise((resolve) => {
			setTimeout(resolve, 30);
		});
		expect(screen.queryByRole("dialog")).toBeNull();
		expect(drills).toHaveLength(0);
		answer();
		expect(await screen.findByRole("dialog")).toBeTruthy();
	});

	it("draws a tile whose queries come with the document as loading, and one with none at once", async () => {
		const { client, answer } = heldClient();
		const chart = kindView(
			defineKind("chart", {
				label: "Chart",
				options: z.object({}),
				queries: { main: "required" },
				start: () => ({ options: {}, size: { w: 4, h: 3 } }),
			}),
			{ Tile: () => <p>Drawn</p> },
		);
		const note = kindView(
			defineKind("note", {
				label: "Note",
				options: z.object({}),
				queries: {},
				start: () => ({ options: {}, size: { w: 4, h: 3 } }),
			}),
			{ Tile: () => <p>Read me first</p> },
		);
		const [first = "", second = ""] = Object.keys(shell.widgets);
		const widgets = {
			...shell.widgets,
			[first]: { kind: "chart", title: "A chart" },
			[second]: { kind: "note", title: "A note", display: { chart: {} } },
		};
		render(
			<DashboardsProvider client={client} locale="en-US" kinds={[chart, note]}>
				<Dashboard id="acme" editable={false} shell={{ ...shell, widgets }} />
			</DashboardsProvider>,
		);
		expect(await screen.findByText("A chart")).toBeTruthy();
		expect(screen.queryByText(/Missing query/u)).toBeNull();
		expect(screen.getByText("Read me first")).toBeTruthy();
		answer();
		expect(await screen.findByText("Open tasks")).toBeTruthy();
	});

	it("draws the loading board when the host gives no shell", async () => {
		const { client, calls } = heldClient();
		render(
			<DashboardsProvider client={client} locale="en-US">
				<Dashboard id="acme" editable={false} />
			</DashboardsProvider>,
		);
		await new Promise((resolve) => {
			setTimeout(resolve, 30);
		});
		expect(screen.queryByText("Open tasks")).toBeNull();
		expect(calls).toHaveLength(0);
	});
});
