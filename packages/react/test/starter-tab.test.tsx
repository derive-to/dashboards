import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { Dashboard, DashboardsProvider } from "../src/index";
import { doc } from "./fake";
import { draftClient } from "./fake-draft";
import { META } from "./fixtures";

afterEach(cleanup);

it("lets an author preview a different measure, add its tiles together, and undo once", async () => {
	const { client, applied } = draftClient({
		...doc,
		tabs: [{ id: "first", title: "First", layout: [] }],
		widgets: {},
	});
	render(
		<DashboardsProvider client={{ ...client, meta: () => Promise.resolve(META) }} locale="en-US">
			<Dashboard id="default:acme" startEditing />
		</DashboardsProvider>,
	);
	const picker = await screen.findByRole("combobox", { name: "Measure" });
	fireEvent.change(picker, { target: { value: "invoice.revenue" } });
	expect(screen.getByText("Revenue · Issued on")).toBeTruthy();
	expect(applied).toHaveLength(0);
	fireEvent.click(screen.getByRole("button", { name: "Add starter layout" }));
	await waitFor(() => {
		expect(applied).toHaveLength(1);
	});
	expect(applied[0]).toMatchObject([
		{ type: "widget.add", tab: "first", widget: { kind: "number", title: "Revenue" } },
		{ type: "widget.add", tab: "first", widget: { kind: "table", title: "Revenue · Issued on" } },
	]);
	await waitFor(() => {
		expect(document.activeElement?.classList.contains("dd-tile-edit")).toBe(true);
	});
	fireEvent.click(await screen.findByRole("button", { name: /undo/iu }));
	await waitFor(() => {
		expect(applied).toHaveLength(0);
	});
	expect(await screen.findByRole("button", { name: "Add starter layout" })).toBeTruthy();
});
