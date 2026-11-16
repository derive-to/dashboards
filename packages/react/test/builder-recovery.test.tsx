import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type DashboardsClient, DashboardsProvider, WidgetBuilder } from "../src/index";
import { client } from "./builder-client";
import { editable, show } from "./review-fixture";

afterEach(cleanup);

const noop = (): void => {};

function open(base: DashboardsClient, onCancel: () => void = noop) {
	render(
		<DashboardsProvider client={base} locale="en-US">
			<WidgetBuilder onSave={noop} onCancel={onCancel} />
		</DashboardsProvider>,
	);
}

/** Picks the first measure and opens a new filter on Status. */
async function filterOnStatus() {
	const search = await screen.findByRole("combobox");
	await screen.findByText("Tasks");
	fireEvent.keyDown(search, { key: "Enter" });
	const adds = screen.getAllByRole("button", { name: "+ Add" });
	const add = adds[2];
	if (add === undefined) throw new Error("Expected a third + Add.");
	fireEvent.click(add);
	fireEvent.mouseDown(await screen.findByText("Status"));
}

describe("the builder's value picker", () => {
	it("says the list could not load, and Try again reads it again", async () => {
		const values = vi
			.fn<DashboardsClient["memberValues"]>()
			.mockRejectedValueOnce(new Error("down"))
			.mockResolvedValue({ values: ["done"], more: false });
		open({ ...client([]), memberValues: values });
		await filterOnStatus();
		const alert = await screen.findByRole("alert");
		expect(alert.textContent).toContain("Could not load this list.");
		fireEvent.click(within(alert).getByRole("button", { name: "Try again" }));
		expect(await screen.findByRole("button", { name: "done" })).toBeTruthy();
		expect(screen.queryByRole("alert")).toBeNull();
	});

	it("says when the field has no values to pick", async () => {
		open({ ...client([]), memberValues: () => Promise.resolve({ values: [], more: false }) });
		await filterOnStatus();
		expect(await screen.findByText("No values to pick.")).toBeTruthy();
	});
});

describe("the builder's Copy as JSON", () => {
	it("shows the JSON selected to copy by hand when the clipboard refuses", async () => {
		Object.defineProperty(globalThis.navigator, "clipboard", {
			value: { writeText: () => Promise.reject(new Error("denied")) },
			configurable: true,
		});
		open(client([]));
		const search = await screen.findByRole("combobox");
		await screen.findByText("Tasks");
		fireEvent.keyDown(search, { key: "Enter" });
		fireEvent.click(screen.getByText("Options"));
		fireEvent.click(screen.getByRole("button", { name: "Copy as JSON" }));
		const json = await screen.findByRole<HTMLTextAreaElement>("textbox", { name: "Copy as JSON" });
		expect(JSON.parse(json.value)).toMatchObject({ queries: { main: { source: "task" } } });
		expect(json.readOnly).toBe(true);
	});
});

describe("the builder's Escape", () => {
	it("leaves Escape pressed elsewhere on the page to that part of the page", async () => {
		const onCancel = vi.fn<() => void>();
		const outside = document.createElement("button");
		document.body.append(outside);
		open(client([]), onCancel);
		await screen.findByText("Tasks");
		fireEvent.keyDown(outside, { key: "Escape" });
		expect(onCancel).not.toHaveBeenCalled();
		fireEvent.keyDown(document.body, { key: "Escape" });
		expect(onCancel).toHaveBeenCalledOnce();
		outside.remove();
	});
});

describe("history that could not be read", () => {
	it("says so, and Try again reads it again", async () => {
		const versions = vi
			.fn<() => Promise<{ versions: { version: number; createdAt: string }[] }>>()
			.mockRejectedValueOnce(new Error("down"))
			.mockResolvedValue({ versions: [{ version: 1, createdAt: "2026-11-11T10:00:00Z" }] });
		show({ ...editable({}), versions });
		fireEvent.click(await screen.findByRole("button", { name: "History" }));
		const panel = await screen.findByRole("complementary", { name: "History" });
		const alert = await within(panel).findByRole("alert");
		fireEvent.click(within(alert).getByRole("button", { name: "Try again" }));
		expect(await within(panel).findByText(/Version 1/u)).toBeTruthy();
	});
});
