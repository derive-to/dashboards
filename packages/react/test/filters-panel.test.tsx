import { type Doc, reduceAll, type StoredQuery } from "@derive-to/dashboards-core";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Dashboard, DashboardsProvider } from "../src/index";
import { doc } from "./fake";
import { draftClient } from "./fake-draft";
import { META } from "./fixtures";

afterEach(cleanup);

// What a whole dashboard is narrowed by, set while it is edited: the bar its viewers have, its
// dates and its zone.

const count: StoredQuery = {
	kind: "aggregate",
	source: "task",
	measures: [{ id: "n", measure: "task.count" }],
};
const start: Doc = {
	...doc,
	scope: { ...doc.scope, bySource: {} },
	controls: [
		{
			id: "status",
			label: "Status",
			kind: "filter",
			member: "task.status",
			ops: ["equals"],
			values: "lookup",
			multi: true,
		},
	],
	widgets: { n: { kind: "number", title: "Tasks", queries: { main: count } } },
	tabs: [{ id: "main", title: "Main", layout: [{ widget: "n", x: 0, y: 0, w: 4, h: 2 }] }],
};

async function panel() {
	const fake = draftClient(start);
	render(
		<DashboardsProvider
			client={{ ...fake.client, meta: () => Promise.resolve(META) }}
			locale="en-US"
		>
			<Dashboard id="default:acme" startEditing />
		</DashboardsProvider>,
	);
	fireEvent.click(await screen.findByRole("button", { name: "More" }));
	fireEvent.click(await screen.findByRole("menuitem", { name: "Filters and dates" }));
	const side = await screen.findByRole("complementary", { name: "Filters and dates" });
	const now = async (steps: number) => {
		await waitFor(() => {
			expect(fake.applied).toHaveLength(steps);
		});
		const outcome = reduceAll(start, fake.applied.flat());
		if (!outcome.ok) throw new Error(outcome.issue.message);
		return outcome.doc;
	};
	return { side: within(side), now };
}

/** The button that adds to a section of the panel. */
const add = (section: string) => {
	const found = screen.getByRole("heading", { name: section }).closest("section");
	if (found === null) throw new Error(`No section ${section}`);
	return within(found).getByRole("button", { name: "+ Add" });
};

describe("a dashboard's own filters", () => {
	it("get one more on the bar from a field, and lose one", async () => {
		const { side, now } = await panel();
		fireEvent.click(add("Filter bar"));
		fireEvent.mouseDown(await side.findByRole("option", { name: /Name/u }));
		expect((await now(1)).controls.map((c) => c.label)).toEqual(["Status", "Assignee › Name"]);
		fireEvent.click(side.getByRole("button", { name: /Remove.*Status/u }));
		expect((await now(2)).controls.map((c) => c.label)).toEqual(["Assignee › Name"]);
	});

	it("are given a time zone every tile reads in", async () => {
		const { side, now } = await panel();
		fireEvent.click(add("Time zone"));
		fireEvent.change(await side.findByRole("combobox"), { target: { value: "Tokyo" } });
		fireEvent.mouseDown(await side.findByRole("option", { name: /Tokyo/u }));
		expect((await now(1)).scope.timezone).toBe("Asia/Tokyo");
	});
});
