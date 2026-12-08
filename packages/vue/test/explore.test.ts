import type { Widget } from "@derive-to/dashboards-core";
import { afterEach, describe, expect, it } from "vitest";
import { h } from "vue";
import { DashboardsProvider, Explore } from "../src/index";
import { fakeClient, nothingAsked } from "./fake";
import { found, mount } from "./mounted";

const open: (() => void)[] = [];
afterEach(() => {
	for (const unmount of open.splice(0)) unmount();
});

const chart: Widget = {
	kind: "number",
	title: "Open tasks",
	queries: {
		main: { kind: "aggregate", source: "task", measures: [{ id: "n", measure: "task.count" }] },
	},
};

describe("<Explore> in a Vue app", () => {
	it("draws the React page on the host's chart, with its actions", async () => {
		const mounted = mount(() =>
			h(DashboardsProvider, { client: fakeClient(nothingAsked()), locale: "en-US" }, () =>
				h(Explore, {
					chart,
					onStateChange: () => {},
					onOpenDashboard: () => {},
				}),
			),
		);
		open.push(mounted.unmount);
		const { el } = mounted;
		await expect.poll(() => el.querySelector(".dd-explore") !== null).toBe(true);
		expect(found(el, ".dd-explore-title-input")).toHaveProperty("value", "Open tasks");
		expect(found(el, ".dd-explore-question").textContent).toContain("Show");
		const actions = found(el, ".dd-explore-actions").textContent;
		expect(actions).toContain("Add to dashboard");
		expect(actions).toContain("Copy link");
		expect(actions).toContain("Start over");
		expect(found(el, "[data-dd-island]").dataset.ddIsland).toBe("drawn");
	});

	it("offers the host's charts to start from, and opens the one pressed", async () => {
		const mounted = mount(() =>
			h(DashboardsProvider, { client: fakeClient(nothingAsked()), locale: "en-US" }, () =>
				h(Explore, { starts: [chart], onOpenDashboard: () => {} }),
			),
		);
		open.push(mounted.unmount);
		const { el } = mounted;
		await expect.poll(() => el.querySelector(".dd-explore-starts") !== null).toBe(true);
		const start = [...el.querySelectorAll<HTMLButtonElement>(".dd-explore-starts button")];
		expect(start.map((b) => b.textContent)).toEqual(["Open tasks"]);
		start[0]?.click();
		await expect
			.poll(() => el.querySelector<HTMLInputElement>(".dd-explore-title-input")?.value)
			.toBe("Open tasks");
	});
});
