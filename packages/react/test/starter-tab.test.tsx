import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { Dashboard, DashboardsProvider, type SelectProps } from "../src/index";
import { doc } from "./fake";
import { draftClient } from "./fake-draft";
import { META } from "./fixtures";

afterEach(cleanup);

function HostSelect({ label: fieldLabel, chosen, items, onPick }: SelectProps) {
	return (
		<select
			aria-label={fieldLabel}
			value={chosen}
			data-host="picker"
			onChange={(event) => {
				onPick(event.target.value);
			}}
		>
			{items.map(({ id, label }) => (
				<option value={id} key={id}>
					{label}
				</option>
			))}
		</select>
	);
}

it("lets an author preview a different measure, add its tiles together, and undo once", async () => {
	const { client, applied } = draftClient({
		...doc,
		tabs: [{ id: "first", title: "First", layout: [] }],
		widgets: {},
	});
	render(
		<DashboardsProvider
			client={{ ...client, meta: () => Promise.resolve(META) }}
			locale="en-US"
			components={{ Select: HostSelect }}
			messages={{
				fittingTitle: ({ measures, grain }) => [...measures, grain].filter(Boolean).join("/"),
			}}
		>
			<Dashboard id="default:acme" startEditing />
		</DashboardsProvider>,
	);
	const picker = await screen.findByRole("combobox", { name: "Measure" });
	expect(picker.dataset["host"]).toBe("picker");
	fireEvent.change(picker, { target: { value: "invoice.revenue" } });
	expect(screen.getByText("Revenue/day")).toBeTruthy();
	expect(applied).toHaveLength(0);
	fireEvent.click(screen.getByRole("button", { name: "Add starter layout" }));
	await waitFor(() => {
		expect(applied).toHaveLength(1);
	});
	expect(applied[0]).toMatchObject([
		{ type: "widget.add", tab: "first", widget: { kind: "number", title: "Revenue" } },
		{ type: "widget.add", tab: "first", widget: { kind: "table", title: "Revenue/day" } },
	]);
	await waitFor(() => {
		expect(document.activeElement?.classList.contains("dd-tile-edit")).toBe(true);
	});
	fireEvent.click(await screen.findByRole("button", { name: /undo/iu }));
	await waitFor(() => {
		expect(applied).toHaveLength(0);
	});
	expect(await screen.findByText("Undid: 2 changes")).toBeTruthy();
	const restored = await screen.findByRole<HTMLSelectElement>("combobox", { name: "Measure" });
	expect(restored.value).toBe("invoice.revenue");
});
