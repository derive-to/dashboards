import type { DrillItemsView } from "@derive-to/dashboards-core";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { DashboardsProvider } from "../src";
import { Items } from "../src/drill/Items";
import { fakeClient } from "./fake";

const view: DrillItemsView = {
	by: "items",
	source: "task",
	sort: "records",
	title: "task.name",
	columns: [{ member: "task.name", label: "Name", type: "string" }],
	items: [],
};
const items = Array.from({ length: 850 }, (_, i) => ({
	source: "task",
	id: String(i),
	values: { "task.name": `Task ${i + 1}` },
}));
const client = fakeClient([]);
const show = (fields: boolean, length: number) => (
	<DashboardsProvider client={client}>
		<Items
			view={view}
			items={items.slice(0, length)}
			count={() => null}
			options={{}}
			fields={fields}
			switchMode={() => {}}
		/>
	</DashboardsProvider>
);

it("bounds both record layouts, keeps the page on a view switch, and reveals appended rows", () => {
	const r = render(show(false, 800));
	expect(r.container.querySelectorAll("li")).toHaveLength(100);
	fireEvent.click(screen.getByRole("button", { name: "Next page" }));
	expect(screen.getByText("Task 101")).toBeTruthy();
	r.rerender(show(true, 800));
	expect(r.container.querySelectorAll("tbody tr")).toHaveLength(100);
	expect(screen.getByRole("rowheader", { name: "Task 101" })).toBeTruthy();
	r.rerender(show(true, 850));
	expect(r.container.querySelectorAll("tbody tr")).toHaveLength(50);
	expect(screen.getByRole("rowheader", { name: "Task 850" })).toBeTruthy();
	fireEvent.click(screen.getByRole("button", { name: "Previous page" }));
	expect(screen.getByRole("rowheader", { name: "Task 701" })).toBeTruthy();
});

it.each([false, true])(
	"focuses the first appended record in either layout (fields %s)",
	(fields) => {
		const r = render(show(fields, 50));
		for (const length of [100, 150]) {
			r.rerender(show(fields, length));
			expect(document.activeElement?.textContent).toBe(`Task ${length - 49}`);
		}
	},
);
