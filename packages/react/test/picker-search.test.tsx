import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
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
});
