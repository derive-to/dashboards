import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Picker } from "../src/builder/Picker";
import { createDashboardsClient, DashboardsProvider } from "../src/index";

// A search for a measure by its name finds that measure first, not one that only contains it.

afterEach(() => {
	cleanup();
});

const options = [
	{ id: "a", label: "Total Processing Time per Action", group: "Actions" },
	{ id: "b", label: "Total Processing Touches", group: "Actions" },
	{ id: "c", label: "Total Actions", group: "Actions" },
	{ id: "d", label: "Total Actions Closed", group: "Actions" },
	{ id: "e", label: "Total Actions", group: "Messages" },
];

describe("searching the picker", () => {
	it("lists the label typed in full first, then labels starting with it, in each group", () => {
		const client = createDashboardsClient({ fetch: () => Promise.reject(new Error("unused")) });
		const { getByRole, getAllByRole } = render(
			<DashboardsProvider client={client}>
				<Picker options={options} placeholder="Search" onPick={() => {}} autoFocus />
			</DashboardsProvider>,
		);
		fireEvent.change(getByRole("combobox"), { target: { value: "total actions" } });
		const listed = getAllByRole("option").map((o) => o.textContent);
		// Actions first (its group comes first), the full name, then the one starting with it.
		expect(listed.slice(0, 2)).toEqual(["Total Actions", "Total Actions Closed"]);
		expect(listed.at(-1)).toBe("Total Actions");
	});

	it("finds a measure by an alias it never shows, and ranks an alias typed in full first", () => {
		const client = createDashboardsClient({ fetch: () => Promise.reject(new Error("unused")) });
		const named = [
			{ id: "x", label: "Actions with Likes", group: "Actions" },
			{ id: "y", label: "Actions", group: "Actions", aliases: ["Total Actions", "Count"] },
		];
		const { getByRole, getAllByRole } = render(
			<DashboardsProvider client={client}>
				<Picker options={named} placeholder="Search" onPick={() => {}} autoFocus />
			</DashboardsProvider>,
		);
		fireEvent.change(getByRole("combobox"), { target: { value: "total actions" } });
		expect(getAllByRole("option").map((o) => o.textContent)).toEqual(["Actions"]);
		fireEvent.change(getByRole("combobox"), { target: { value: "count" } });
		expect(getAllByRole("option").map((o) => o.textContent)).toEqual(["Actions"]);
		fireEvent.change(getByRole("combobox"), { target: { value: "actions" } });
		expect(getAllByRole("option").map((o) => o.textContent)).toEqual([
			"Actions",
			"Actions with Likes",
		]);
	});

	it("puts the group with the best match first", () => {
		const client = createDashboardsClient({ fetch: () => Promise.reject(new Error("unused")) });
		const grouped = [
			{ id: "o", label: "Open tasks with a plan", group: "Open tasks" },
			{ id: "p", label: "Plan", group: "Projects" },
		];
		const { getByRole, getAllByRole } = render(
			<DashboardsProvider client={client}>
				<Picker options={grouped} placeholder="Search" onPick={() => {}} autoFocus />
			</DashboardsProvider>,
		);
		fireEvent.change(getByRole("combobox"), { target: { value: "plan" } });
		expect(getAllByRole("option").map((o) => o.textContent)).toEqual([
			"Plan",
			"Open tasks with a plan",
		]);
	});

	it("clears the text on the first Escape and closes on the second", () => {
		const client = createDashboardsClient({ fetch: () => Promise.reject(new Error("unused")) });
		const onClose = vi.fn<() => void>();
		const { getByRole } = render(
			<DashboardsProvider client={client}>
				<Picker
					options={options}
					placeholder="Search"
					onPick={() => {}}
					onClose={onClose}
					autoFocus
				/>
			</DashboardsProvider>,
		);
		const box = getByRole("combobox");
		fireEvent.change(box, { target: { value: "total" } });
		fireEvent.keyDown(box, { key: "Escape" });
		expect([(box as HTMLInputElement).value, onClose.mock.calls.length]).toEqual(["", 0]);
		fireEvent.keyDown(box, { key: "Escape" });
		expect(onClose).toHaveBeenCalledOnce();
	});
});
