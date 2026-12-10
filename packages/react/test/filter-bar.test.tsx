import type { Picks, SourceFilters } from "@derive-to/dashboards-core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DashboardsProvider, FilterBar } from "../src/index";
import { fakeClient } from "./fake";
import { CONTROLS, draw, list, option } from "./filter-fixtures";

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

describe("the filter bar", () => {
	it("turns a pick into a chip that reads as a sentence, and Undo brings a removal back", async () => {
		const seen = draw();
		fireEvent.click(screen.getByRole("button", { name: "Filter by Status" }));
		fireEvent.click(await option("review"));
		fireEvent.click(await option("done"));
		expect(seen.at(-1)).toEqual({ status: { op: "in", values: ["review", "done"] } });
		fireEvent.keyDown(screen.getByRole("combobox", { name: "Search status…" }), { key: "Escape" });
		expect(screen.getByRole("group", { name: "Status is any of review, done" })).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "Remove Status filter" }));
		expect(seen.at(-1)).toEqual({});
		expect((await screen.findByRole("status", { name: "" })).textContent).toContain(
			"Status filter removed",
		);
		fireEvent.click(screen.getByRole("button", { name: "Undo" }));
		expect(seen.at(-1)).toEqual({ status: { op: "in", values: ["review", "done"] } });
	});

	it("draws no chip for a host's filter for each source, and keeps its pick", () => {
		const where: SourceFilters = {
			bySource: { task: { member: "task.status", op: "equals", values: ["done"] } },
		};
		const seen: Picks[] = [];
		render(
			<DashboardsProvider client={fakeClient([])} locale="en-US">
				<FilterBar
					controls={[...CONTROLS, { id: "where", label: "Filters", kind: "filters" }]}
					picks={{ where, team: { op: "equals", values: ["growth"] } }}
					onChange={(next) => {
						seen.push(next);
					}}
				/>
			</DashboardsProvider>,
		);
		expect(screen.queryByRole("group", { name: /^Filters/u })).toBeNull();
		fireEvent.click(screen.getByRole("button", { name: "Remove Team filter" }));
		expect(seen.at(-1)).toEqual({ where });
	});

	it("offers no Reset while the only pick is a host's, and Undo keeps the host's pick as it is now", () => {
		const where: SourceFilters = {
			bySource: { task: { member: "task.status", op: "equals", values: ["done"] } },
		};
		const controls = [...CONTROLS, { id: "where", label: "Filters", kind: "filters" } as const];
		const seen: Picks[] = [];
		const onChange = (next: Picks) => {
			seen.push(next);
		};
		const client = fakeClient([]);
		const { rerender } = render(
			<DashboardsProvider client={client} locale="en-US">
				<FilterBar controls={controls} picks={{ where }} onChange={onChange} />
			</DashboardsProvider>,
		);
		expect(screen.queryByRole("button", { name: "Reset" })).toBeNull();
		rerender(
			<DashboardsProvider client={client} locale="en-US">
				<FilterBar
					controls={controls}
					picks={{ where, team: { op: "equals", values: ["growth"] } }}
					onChange={onChange}
				/>
			</DashboardsProvider>,
		);
		fireEvent.click(screen.getByRole("button", { name: "Remove Team filter" }));
		// The host changes its own filter meanwhile; Undo puts the team back and keeps it.
		const later: SourceFilters = {
			bySource: { task: { member: "task.status", op: "equals", values: ["open"] } },
		};
		rerender(
			<DashboardsProvider client={client} locale="en-US">
				<FilterBar controls={controls} picks={{ where: later }} onChange={onChange} />
			</DashboardsProvider>,
		);
		fireEvent.click(screen.getByRole("button", { name: "Undo" }));
		expect(seen.at(-1)).toEqual({ where: later, team: { op: "equals", values: ["growth"] } });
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
		fireEvent.click(await option("growth"));
		expect(seen.at(-1)).toEqual({ team: { op: "equals", values: ["growth"] } });
		expect(screen.queryByRole("dialog", { name: "Team" })).toBeNull();
	});

	it("lists no dates among the Filter menu's fields until they are typed for: they have their own control beside it", async () => {
		draw();
		fireEvent.keyDown(document.body, { key: "f" });
		const search = await screen.findByRole("combobox", { name: "Filter" });
		const fields = () => screen.getAllByRole("option").map((o) => o.textContent);
		expect(fields()).not.toContain("Created");
		expect(fields()).toContain("Status");
		fireEvent.change(search, { target: { value: "crea" } });
		expect(fields()).toContain("Created");
	});

	it("keeps unset filters past `pinned` in the Filter menu, and F with typed words sets one", async () => {
		const seen = draw({ pinned: 2 });
		expect(screen.queryByRole("button", { name: "Filter by Project" })).toBeNull();
		// Its face says Filter and no more. How many wait in it, and the key that opens it, are
		// said to the ear in its name and to a pointer in its title.
		const filter = screen.getByRole("button", { name: "Filter, 3 more filters" });
		expect(filter.textContent).toBe("+Filter");
		expect(filter.getAttribute("title")).toBe("Filter, 3 more filters (F)");
		fireEvent.keyDown(document.body, { key: "f" });
		const search = await screen.findByRole("combobox", { name: "Filter" });
		fireEvent.change(search, { target: { value: "proj beta" } });
		fireEvent.keyDown(search, { key: "Enter" });
		expect(seen.at(-1)).toEqual({ project: { op: "equals", values: ["beta"] } });
		expect(await screen.findByRole("group", { name: "Project is beta" })).toBeTruthy();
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
					onChange={(p) => {
						seen.push(p);
					}}
					timezone="America/New_York"
				/>
			</DashboardsProvider>,
		);
		fireEvent.click(screen.getByRole("button", { name: "Change Created: Dashboard default" }));
		expect(await screen.findByText("Days in America/New York")).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "Last 7 days" }));
		expect(seen.at(-1)).toEqual({ range: { last: 7, unit: "day", includeCurrent: true } });
	});

	it("shows the operator as text where the control cannot say is not", () => {
		const onlyIs = list("kind", "Kind", ["bug"], { ops: ["equals", "in"] });
		render(
			<DashboardsProvider client={fakeClient([])} locale="en-US">
				<FilterBar
					controls={[onlyIs]}
					picks={{ kind: { op: "equals", values: ["bug"] } }}
					onChange={() => {}}
				/>
			</DashboardsProvider>,
		);
		expect(screen.queryByRole("button", { name: /Kind operator/u })).toBeNull();
		expect(screen.getByRole("group", { name: "Kind is bug" }).textContent).toContain("is");
	});

	it("moves through the operator menu with the arrow keys", async () => {
		draw();
		fireEvent.click(screen.getByRole("button", { name: "Filter by Status" }));
		fireEvent.click(await option("done"));
		fireEvent.click(screen.getByRole("button", { name: /Status operator/u }));
		const is = await screen.findByRole("menuitemradio", { name: "is" });
		await vi.waitFor(() => {
			expect(document.activeElement).toBe(is);
		});
		fireEvent.keyDown(is, { key: "ArrowDown" });
		expect(document.activeElement).toBe(screen.getByRole("menuitemradio", { name: "is not" }));
	});

	it("keeps an exact number exact where the control also takes ranges", async () => {
		const hours = {
			id: "hours",
			label: "Hours",
			kind: "filter",
			member: "task.hours",
			ops: ["equals", "gte", "between"],
			multi: false,
		} as const;
		const seen: unknown[] = [];
		render(
			<DashboardsProvider client={fakeClient([])} locale="en-US">
				<FilterBar
					controls={[hours]}
					picks={{ hours: { op: "equals", values: [4] } }}
					onChange={(p) => {
						seen.push(p);
					}}
				/>
			</DashboardsProvider>,
		);
		fireEvent.click(screen.getByRole("button", { name: /^Change Hours/u }));
		const box = await screen.findByRole("textbox", { name: "Value hours" });
		fireEvent.click(screen.getByRole("button", { name: "Apply" }));
		expect(seen.at(-1)).toEqual({ hours: { op: "equals", values: [4] } });
		fireEvent.click(screen.getByRole("button", { name: /^Change Hours/u }));
		fireEvent.change(await screen.findByRole("textbox", { name: "Value hours" }), {
			target: { value: "6" },
		});
		fireEvent.click(screen.getByRole("button", { name: "Apply" }));
		expect(seen.at(-1)).toEqual({ hours: { op: "equals", values: [6] } });
		expect(box).toBeTruthy();
	});
});

describe("the filter bar's keys, on a page with keys of its own", () => {
	const page = (shortcuts?: boolean) =>
		render(
			<DashboardsProvider client={fakeClient([])} locale="en-US">
				<FilterBar
					controls={CONTROLS}
					picks={{}}
					onChange={() => {}}
					{...(shortcuts === undefined ? {} : { shortcuts })}
				/>
			</DashboardsProvider>,
		);

	it("are on unless the host turns them off: F opens the Filter menu, and the button's title names the key", () => {
		page();
		const filter = screen.getByRole("button", { name: /^Filter(,|$)/u });
		expect(filter.getAttribute("aria-keyshortcuts")).toBe("F");
		expect(filter.getAttribute("title")).toMatch(/ \(F\)$/u);
		fireEvent.keyDown(document.body, { key: "f" });
		expect(screen.getByRole("dialog", { name: "Filter" })).toBeTruthy();
	});

	it("turned off, F is the page's own key again, and the button shows none", () => {
		page(false);
		const filter = screen.getByRole("button", { name: /^Filter(,|$)/u });
		expect(filter.getAttribute("aria-keyshortcuts")).toBeNull();
		expect(filter.getAttribute("title")).not.toContain("(F)");
		fireEvent.keyDown(document.body, { key: "f" });
		expect(screen.queryByRole("dialog", { name: "Filter" })).toBeNull();
	});
});
