import type { DrillAnswer, DrillBody, DrillState } from "@derive-to/dashboards-core";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Dashboard, type DashboardsClient, DashboardsProvider, DrillPanel } from "../src/index";
import { fakeClient, receipt } from "./fake";

afterEach(cleanup);

const october = { label: "2026-10-01", from: "2026-10-01T00:00:00Z", to: "2026-11-01T00:00:00Z" };
const november = {
	label: "2026-11-01",
	from: october.to,
	to: "2026-12-01T00:00:00Z",
	partial: "end" as const,
};

/** A step over time: one whole month and the month now running. */
const overTime: DrillAnswer["view"] = {
	by: "trend",
	grain: "month",
	offered: [],
	drill: { answer: "sealed" },
	answer: {
		columns: [
			{ id: "t", type: "time", role: "time", grain: "month", label: "Month" },
			{ id: "m1", role: "measure", type: "int", label: "Tasks" },
		],
		rows: [
			[october.label, 2],
			[november.label, 1],
		],
		time: { grain: "month", buckets: [october, november] },
		receipt,
		status: "complete",
	},
};

/** The fake client, with a step's Over time answered as a server would. */
function client(asked: DrillBody[]): DashboardsClient {
	const base = fakeClient([], asked);
	return {
		...base,
		drill: async (body, signal) => {
			const answer = await base.drill(body, signal);
			return body.state.view.by === "trend"
				? { ...answer, state: body.state, view: overTime }
				: answer;
		},
	};
}

/** That client, its Over time held back until it is let go. */
function heldOverTime(asked: DrillBody[]) {
	const base = client(asked);
	let letGo = () => {};
	const held = new Promise<void>((resolve) => {
		letGo = resolve;
	});
	const slow: DashboardsClient = {
		...base,
		drill: async (body, signal) => {
			if (body.state.view.by === "trend") await held;
			return base.drill(body, signal);
		},
	};
	return {
		slow,
		letGo: () => {
			letGo();
		},
	};
}

const openRow = async () => {
	fireEvent.click(
		await screen.findByRole("button", { name: /^open, 3\. Open what is behind it\.$/u }),
	);
	return screen.findByRole("dialog", { name: "By status" });
};

describe("the step over time at a glance, in the dashboard's modal", () => {
	it("is read beside the step's view, without its summary, and names the last whole period", async () => {
		const asked: DrillBody[] = [];
		render(
			<DashboardsProvider client={client(asked)} locale="en-US">
				<Dashboard id="default:acme" />
			</DashboardsProvider>,
		);
		const panel = await openRow();
		const glance = await within(panel).findByRole("button", { name: "Over time" });
		expect(glance.textContent).toMatch(/Oct.*2/u);
		expect(glance.querySelectorAll(".dd-drill-glance-columns i")).toHaveLength(2);
		expect(asked.map((body) => [body.state.view.by, body.summary])).toEqual([
			["breakdown", undefined],
			["trend", false],
		]);
	});

	it("opens Over time from the answer it already has, asking for nothing more", async () => {
		const asked: DrillBody[] = [];
		render(
			<DashboardsProvider client={client(asked)} locale="en-US">
				<Dashboard id="default:acme" />
			</DashboardsProvider>,
		);
		const panel = await openRow();
		fireEvent.click(await within(panel).findByRole("button", { name: "Over time" }));
		expect(
			await within(panel).findByRole("tab", { name: "Over time", selected: true }),
		).toBeTruthy();
		expect(panel.querySelector(".dd-drill-columns")).not.toBeNull();
		// The header keeps its value: the answer was kept with the step's summary.
		expect(panel.querySelector(".dd-drill-stat")?.textContent).toBe("3");
		expect(asked.filter((body) => body.state.view.by === "trend")).toHaveLength(1);
	});

	it("stays beside Over time as a picture, so the header is the same on every view", async () => {
		render(
			<DashboardsProvider client={client([])} locale="en-US">
				<Dashboard id="default:acme" />
			</DashboardsProvider>,
		);
		const panel = await openRow();
		fireEvent.click(await within(panel).findByRole("button", { name: "Over time" }));
		await within(panel).findByRole("tab", { name: "Over time", selected: true });
		// Nothing to open from where the reader already is: the same columns, not a button.
		expect(within(panel).queryByRole("button", { name: "Over time" })).toBeNull();
		const still = panel.querySelector("div.dd-drill-glance");
		expect(still?.getAttribute("aria-hidden")).toBe("true");
		expect(still?.querySelectorAll(".dd-drill-glance-columns i")).toHaveLength(2);
		// Back on another view it opens Over time again.
		fireEvent.click(within(panel).getByRole("tab", { name: "Breakdown" }));
		expect(await within(panel).findByRole("button", { name: "Over time" })).toBeTruthy();
	});

	it("holds its place while it is read, so the value beside it never changes width", async () => {
		const { slow, letGo } = heldOverTime([]);
		render(
			<DashboardsProvider client={slow} locale="en-US">
				<Dashboard id="default:acme" />
			</DashboardsProvider>,
		);
		const panel = await openRow();
		await waitFor(() => {
			expect(panel.querySelector(".dd-drill-glance[data-loading]")).not.toBeNull();
		});
		// The value is there already; the held place says what is coming and draws nothing yet.
		expect(panel.querySelector(".dd-drill-stat")?.textContent).toBe("3");
		expect(panel.querySelector(".dd-drill-glance")?.textContent).toBe("Over time");
		expect(within(panel).queryByRole("button", { name: "Over time" })).toBeNull();
		letGo();
		expect(await within(panel).findByRole("button", { name: "Over time" })).toBeTruthy();
		expect(panel.querySelector(".dd-drill-glance[data-loading]")).toBeNull();
	});
});

describe("a panel a host places itself", () => {
	it("reads only the view it shows", async () => {
		const asked: DrillBody[] = [];
		const state: DrillState = {
			origin: { kind: "dashboard", dashboardId: "default:acme", widgetId: "byStatus", picks: {} },
			execution: "exec",
			path: ["status#0"],
			view: { by: "breakdown", member: "task.team.name" },
		};
		render(
			<DashboardsProvider client={client(asked)} locale="en-US">
				<DrillPanel state={state} onStateChange={() => {}} title="By status" />
			</DashboardsProvider>,
		);
		expect(await screen.findByRole("button", { name: "Core, 3" })).toBeTruthy();
		expect(asked.map((body) => body.state.view.by)).toEqual(["breakdown"]);
		expect(screen.queryByRole("button", { name: "Over time" })).toBeNull();
	});
});
