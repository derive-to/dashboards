import type { Control, Picks } from "@derive-to/dashboards-core";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DashboardsProvider, FilterBar, type FilterBarOptions } from "../src/index";
import { fakeClient } from "./fake";

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

const list = (id: string, label: string, values: string[], more: Partial<Control> = {}): Control =>
	({
		id,
		label,
		kind: "filter",
		member: `task.${id}`,
		ops: ["equals", "in", "notEquals", "notIn", "set", "notSet"],
		values,
		multi: true,
		...more,
	}) as Control;

const CONTROLS: Control[] = [
	{
		id: "range",
		label: "Created",
		kind: "date_range",
		presets: [{ last: 7, unit: "day", includeCurrent: true }],
	},
	list("status", "Status", ["todo", "review", "done"]),
	list("priority", "Priority", ["low", "high"]),
	list("team", "Team", ["design", "growth"], { multi: false }),
	list("project", "Project", ["alpha", "beta"]),
	{
		id: "hours",
		label: "Hours",
		kind: "filter",
		member: "task.hours",
		ops: ["between", "gte", "lt"],
		multi: false,
	},
];

/** The bar with its picks in state, as a dashboard holds them; `seen` gets every change. */
function Bar({ seen, ...options }: FilterBarOptions & { seen: Picks[] }) {
	const [picks, setPicks] = useState<Picks>({});
	return (
		<FilterBar
			controls={CONTROLS}
			picks={picks}
			onChange={(next) => {
				seen.push(next);
				setPicks(next);
			}}
			{...options}
		/>
	);
}

function draw(options: FilterBarOptions = {}) {
	const seen: Picks[] = [];
	render(
		<DashboardsProvider client={fakeClient([])} locale="en-US">
			<Bar seen={seen} {...options} />
		</DashboardsProvider>,
	);
	return seen;
}

const option = (name: string) => screen.findByRole("option", { name: new RegExp(name, "u") });

describe("the filter bar", () => {
	it("turns a pick into a chip that reads as a sentence, and Undo brings a removal back", async () => {
		const seen = draw();
		fireEvent.click(screen.getByRole("button", { name: "Filter by Status" }));
		fireEvent.click(await option("Review"));
		fireEvent.click(await option("Done"));
		expect(seen.at(-1)).toEqual({ status: { op: "in", values: ["review", "done"] } });
		fireEvent.keyDown(screen.getByRole("combobox", { name: "Search status…" }), { key: "Escape" });
		expect(screen.getByRole("group", { name: "Status is any of Review, Done" })).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "Remove Status filter" }));
		expect(seen.at(-1)).toEqual({});
		expect((await screen.findByRole("status", { name: "" })).textContent).toContain(
			"Status filter removed",
		);
		fireEvent.click(screen.getByRole("button", { name: "Undo" }));
		expect(seen.at(-1)).toEqual({ status: { op: "in", values: ["review", "done"] } });
	});

	it("flips is to is not, and offers None where the control has the null tests", async () => {
		const seen = draw();
		fireEvent.click(screen.getByRole("button", { name: "Filter by Status" }));
		fireEvent.click(await option("None"));
		expect(seen.at(-1)).toEqual({ status: { op: "notSet", values: [] } });
		fireEvent.click(screen.getByRole("button", { name: /Status operator/u }));
		fireEvent.click(await screen.findByRole("menuitemradio", { name: "is not" }));
		expect(seen.at(-1)).toEqual({ status: { op: "set", values: [] } });
	});

	it("closes a list that takes one value once it has one", async () => {
		const seen = draw();
		fireEvent.click(screen.getByRole("button", { name: "Filter by Team" }));
		fireEvent.click(await option("Growth"));
		expect(seen.at(-1)).toEqual({ team: { op: "equals", values: ["growth"] } });
		expect(screen.queryByRole("dialog", { name: "Team" })).toBeNull();
	});

	it("keeps unset filters past `pinned` in the Filter menu, and F with typed words sets one", async () => {
		const seen = draw({ pinned: 2 });
		expect(screen.queryByRole("button", { name: "Filter by Project" })).toBeNull();
		expect(screen.getByRole("button", { name: "Filter (+3)" })).toBeTruthy();
		fireEvent.keyDown(document.body, { key: "f" });
		const search = await screen.findByRole("combobox", { name: "Filter" });
		fireEvent.change(search, { target: { value: "proj beta" } });
		fireEvent.keyDown(search, { key: "Enter" });
		expect(seen.at(-1)).toEqual({ project: { op: "equals", values: ["beta"] } });
		expect(await screen.findByRole("group", { name: "Project is Beta" })).toBeTruthy();
		fireEvent.keyDown(document.body, { key: "F", shiftKey: true });
		expect(seen.at(-1)).toEqual({});
	});

	it("checks a typed number range before it applies", async () => {
		const seen = draw({ pinned: Number.POSITIVE_INFINITY });
		fireEvent.click(screen.getByRole("button", { name: "Filter by Hours" }));
		fireEvent.change(await screen.findByRole("textbox", { name: "Min hours" }), {
			target: { value: "9" },
		});
		fireEvent.change(screen.getByRole("textbox", { name: "Max hours" }), {
			target: { value: "2" },
		});
		expect(screen.getByRole("alert").textContent).toBe(
			"The minimum must be no more than the maximum.",
		);
		expect(screen.getByRole("button", { name: "Apply" }).hasAttribute("disabled")).toBe(true);
		fireEvent.change(screen.getByRole("textbox", { name: "Max hours" }), {
			target: { value: "12" },
		});
		fireEvent.click(screen.getByRole("button", { name: "Apply" }));
		expect(seen.at(-1)).toEqual({ hours: { op: "between", values: [9, 12] } });
	});

	it("sets a date preset, and shows the zone calendar days are read in", async () => {
		const seen: Picks[] = [];
		render(
			<DashboardsProvider client={fakeClient([])} locale="en-US">
				<FilterBar
					controls={CONTROLS}
					picks={{}}
					onChange={(p) => seen.push(p)}
					timezone="America/New_York"
				/>
			</DashboardsProvider>,
		);
		fireEvent.click(screen.getByRole("button", { name: "Change Created: Each widget's own" }));
		expect(await screen.findByText("Days in America/New York")).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "Last 7 days" }));
		expect(seen.at(-1)).toEqual({ range: { last: 7, unit: "day", includeCurrent: true } });
	});

	it("is one row and a sheet on a phone", async () => {
		vi.stubGlobal("matchMedia", (query: string) => ({
			matches: query.includes("max-width"),
			addEventListener: () => null,
			removeEventListener: () => null,
		}));
		const seen = draw();
		fireEvent.click(screen.getByRole("button", { name: "Filters" }));
		const sheet = await screen.findByRole("dialog", { name: "Filters" });
		fireEvent.click(within(sheet).getByRole("button", { name: /Priority/u }));
		fireEvent.click(await within(sheet).findByRole("option", { name: /High/u }));
		expect(seen.at(-1)).toEqual({ priority: { op: "equals", values: ["high"] } });
		await act(async () => {
			fireEvent.keyDown(document, { key: "Escape" });
			await Promise.resolve();
		});
		expect(screen.queryByRole("dialog", { name: "Filters" })).toBeNull();
		expect(screen.getByRole("button", { name: "Filters · 1" })).toBeTruthy();
	});

	it("takes the host's words", async () => {
		render(
			<DashboardsProvider
				client={fakeClient([])}
				locale="de-DE"
				messages={{ filterBar: { filterBy: (label) => `Nach ${label} filtern`, isWord: "ist" } }}
			>
				<FilterBar
					controls={CONTROLS}
					picks={{ team: { op: "equals", values: ["design"] } }}
					onChange={() => null}
				/>
			</DashboardsProvider>,
		);
		expect(screen.getByRole("button", { name: "Nach Status filtern" })).toBeTruthy();
		expect(await screen.findByRole("group", { name: "Team ist Design" })).toBeTruthy();
	});
});
