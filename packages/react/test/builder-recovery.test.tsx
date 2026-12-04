import type { QueryAnswer } from "@derive-to/dashboards-core";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	builderState,
	type DashboardsClient,
	DashboardsProvider,
	ENGLISH,
	WidgetBuilder,
} from "../src/index";
import { client } from "./builder-client";
import { META } from "./fixtures";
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

type Source = (typeof META.sources)[number];

/** Status as a field whose values are ids, each shown by its name. */
const LABELLED = new Map([["task.status", { labelled: true as const }]]);
const withLabelledStatus = (source: Source): Source => ({
	...source,
	dimensions: source.dimensions.map((d) => ({ ...d, ...LABELLED.get(d.id) })),
});

/** Two people by id: the whole list, a search that finds only Grace, and names read by key. */
const PEOPLE: Readonly<Record<string, string>> = { u1: "Ada", u2: "Grace" };
const namedPeople: DashboardsClient["memberValues"] = ({ search, keys }) => {
	const found = keys ?? (search === undefined ? ["u1", "u2"] : ["u2"]);
	const labels = Object.fromEntries(found.map((k) => [k, PEOPLE[k] ?? k]));
	return Promise.resolve({ values: [...found], labels, more: false });
};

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

	it("shows a value that is an id by its name, in the list and in the filter it makes", async () => {
		const meta = { sources: META.sources.map(withLabelledStatus) };
		const values = vi
			.fn<DashboardsClient["memberValues"]>()
			.mockResolvedValue({ values: ["s1"], more: false, labels: { s1: "Done" } });
		open({ ...client([]), meta: () => Promise.resolve(meta), memberValues: values });
		await filterOnStatus();
		fireEvent.click(await screen.findByRole("button", { name: "Done" }));
		fireEvent.click(screen.getByRole("button", { name: "Add filter" }));
		expect(await screen.findByText(/is Done/u)).toBeTruthy();
		expect(values).toHaveBeenCalledWith({ member: "task.status", keys: ["s1"], limit: 1 });
	});

	it("shows a measure's own condition by the value's name too, not its id", async () => {
		const meta = { sources: META.sources.map(withLabelledStatus) };
		const values = vi
			.fn<DashboardsClient["memberValues"]>()
			.mockResolvedValue({ values: ["s1"], more: false, labels: { s1: "Done" } });
		open({ ...client([]), meta: () => Promise.resolve(meta), memberValues: values });
		const search = await screen.findByRole("combobox");
		await screen.findByText("Tasks");
		fireEvent.keyDown(search, { key: "Enter" });
		fireEvent.click(await screen.findByRole("button", { name: /^Tasks/u }));
		fireEvent.click(screen.getByRole("button", { name: "+ Filter" }));
		fireEvent.mouseDown(await screen.findByText("Status"));
		fireEvent.click(await screen.findByRole("button", { name: "Done" }));
		fireEvent.click(screen.getByRole("button", { name: "Add filter" }));
		expect(await screen.findByText(/is Done/u)).toBeTruthy();
	});

	it("keeps a condition on a field the listing does not hold as written, never as a raw id", async () => {
		const state = builderState({
			kind: "number",
			title: "Tasks",
			queries: {
				main: {
					kind: "aggregate",
					source: "task",
					measures: [{ id: "n", measure: "task.count" }],
					filters: {
						id: "filters",
						all: [
							{ id: "f1", member: "task.kept_out", op: "equals", values: ["raw-value"] },
							{ id: "f2", member: "task.status", op: "in", values: ["done"] },
						],
					},
				},
			},
		});
		render(
			<DashboardsProvider client={client([])} locale="en-US">
				<WidgetBuilder state={state} onStateChange={noop} />
			</DashboardsProvider>,
		);
		fireEvent.click(await screen.findByRole("button", { name: /^Filters/u }));
		expect(await screen.findByText("Built in")).toBeTruthy();
		expect(screen.queryByText(/raw-value/u)).toBeNull();
		expect(screen.getByText(/is done/u)).toBeTruthy();
	});

	it("judges each condition of a group by itself: one kept, the one beside it editable", async () => {
		const state = builderState({
			kind: "number",
			title: "Tasks",
			queries: {
				main: {
					kind: "aggregate",
					source: "task",
					measures: [{ id: "n", measure: "task.count" }],
					// A top written elsewhere: each of its conditions is judged by itself.
					filters: {
						id: "own",
						all: [
							{ id: "f1", member: "task.kept_out", op: "equals", values: ["raw-value"] },
							{ id: "f2", member: "task.status", op: "in", values: ["done"] },
						],
					},
				},
			},
		});
		render(
			<DashboardsProvider client={client([])} locale="en-US">
				<WidgetBuilder state={state} onStateChange={noop} />
			</DashboardsProvider>,
		);
		fireEvent.click(await screen.findByRole("button", { name: /^Filters/u }));
		expect(await screen.findByText("Built in")).toBeTruthy();
		expect(screen.queryByText(/raw-value/u)).toBeNull();
		expect(screen.getByText(/is done/u)).toBeTruthy();
	});

	it("locks a kept part where the host says so: no remove, no change of how the parts match, and tells each answer", async () => {
		const told = vi.fn<(answer: QueryAnswer) => void>();
		const state = builderState({
			kind: "number",
			title: "Tasks",
			queries: {
				main: {
					kind: "aggregate",
					source: "task",
					measures: [{ id: "n", measure: "task.count" }],
					// A top written elsewhere: each of its conditions is judged by itself.
					filters: {
						id: "own",
						all: [
							{ id: "f1", member: "task.kept_out", op: "equals", values: ["raw-value"] },
							{ id: "f2", member: "task.status", op: "in", values: ["done"] },
						],
					},
				},
			},
		});
		render(
			<DashboardsProvider client={client([])} locale="en-US">
				<WidgetBuilder state={state} onStateChange={noop} keptLocked onResult={told} />
			</DashboardsProvider>,
		);
		fireEvent.click(await screen.findByRole("button", { name: /^Filters/u }));
		expect(await screen.findByText("Built in")).toBeTruthy();
		expect(screen.queryByRole("button", { name: "Remove Built in" })).toBeNull();
		expect(screen.getByRole("button", { name: "Remove Status" })).toBeTruthy();
		expect(screen.queryByText("Match")).toBeNull();
		await waitFor(() => {
			expect(told).toHaveBeenCalled();
		});
	});

	it("takes no more conditions inside a locked group that matches by any", async () => {
		const state = builderState({
			kind: "number",
			title: "Tasks",
			queries: {
				main: {
					kind: "aggregate",
					source: "task",
					measures: [{ id: "n", measure: "task.count" }],
					filters: {
						id: "own",
						all: [
							{
								id: "g1",
								any: [
									{ id: "f1", member: "task.kept_out", op: "equals", values: ["raw-value"] },
									{ id: "f2", member: "task.status", op: "in", values: ["done"] },
								],
							},
							{ id: "f3", member: "task.status", op: "in", values: ["open"] },
						],
					},
				},
			},
		});
		render(
			<DashboardsProvider client={client([])} locale="en-US">
				<WidgetBuilder state={state} onStateChange={noop} keptLocked />
			</DashboardsProvider>,
		);
		fireEvent.click(await screen.findByRole("button", { name: /^Filters/u }));
		expect(await screen.findByText("Built in")).toBeTruthy();
		expect(screen.queryByRole("button", { name: "+ Add to this group" })).toBeNull();
		expect(screen.queryByRole("button", { name: "Remove group" })).toBeNull();
	});

	it("keeps a chosen value in the list, checked and by its name, when a search no longer lists it", async () => {
		const values = vi.fn<DashboardsClient["memberValues"]>().mockImplementation(namedPeople);
		open({ ...client([]), memberValues: values });
		await filterOnStatus();
		fireEvent.click(await screen.findByRole("button", { name: "Ada" }));
		fireEvent.change(screen.getByPlaceholderText("Search values"), { target: { value: "gr" } });
		await waitFor(() => {
			expect(values).toHaveBeenCalledWith(expect.objectContaining({ search: "gr" }));
		});
		const rows = within(await screen.findByRole("group", { name: "Search values" })).getAllByRole(
			"button",
		);
		expect(rows.map((r) => [r.textContent, r.getAttribute("aria-pressed")])).toEqual([
			["Ada", "true"],
			["Grace", "false"],
		]);
	});

	it("says when the field has no values to pick", async () => {
		open({ ...client([]), memberValues: () => Promise.resolve({ values: [], more: false }) });
		await filterOnStatus();
		expect(await screen.findByText("No values.")).toBeTruthy();
	});

	it("says nothing under a page of values that is not the whole list: the search finds the rest", async () => {
		open({ ...client([]), memberValues: () => Promise.resolve({ values: ["done"], more: true }) });
		await filterOnStatus();
		expect(await screen.findByRole("button", { name: "done" })).toBeTruthy();
		expect(screen.queryByText(/Try a longer search/u)).toBeNull();
	});

	it("says a cut list was not all searched, never that the value does not exist", async () => {
		open({ ...client([]), memberValues: () => Promise.resolve({ values: [], more: true }) });
		await filterOnStatus();
		expect(await screen.findByText(/Try a longer search/u)).toBeTruthy();
		expect(screen.queryByText("No values.")).toBeNull();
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

describe("two builders on one page", () => {
	/** Two builders side by side, each with its own Cancel spy. */
	async function two() {
		const first = vi.fn<() => void>();
		const second = vi.fn<() => void>();
		render(
			<>
				<DashboardsProvider client={client([])} locale="en-US">
					<WidgetBuilder onSave={noop} onCancel={first} />
				</DashboardsProvider>
				<DashboardsProvider client={client([])} locale="en-US">
					<WidgetBuilder onSave={noop} onCancel={second} />
				</DashboardsProvider>
			</>,
		);
		await screen.findAllByText("Tasks");
		const [a, b] = [...document.querySelectorAll<HTMLElement>(".dd-builder")];
		if (a === undefined || b === undefined) throw new Error("Expected two builders.");
		return { first, second, a, b };
	}

	it("each answers only its own Escape, and one sent to the page goes to the last one used", async () => {
		const { first, second, a, b } = await two();
		const title = within(a).getByLabelText("Widget title");
		fireEvent.keyDown(title, { key: "Escape" });
		expect([first.mock.calls.length, second.mock.calls.length]).toEqual([1, 0]);
		fireEvent.focusIn(within(b).getByLabelText("Widget title"));
		fireEvent.keyDown(document.body, { key: "Escape" });
		expect([first.mock.calls.length, second.mock.calls.length]).toEqual([1, 1]);
	});

	it("with unsaved work, Escape moves focus to that builder's own Cancel", async () => {
		const { first, second, b } = await two();
		const search = within(b).getByRole("combobox");
		fireEvent.keyDown(search, { key: "Enter" });
		fireEvent.keyDown(within(b).getByRole("button", { name: "Save" }), { key: "Escape" });
		expect(document.activeElement?.closest(".dd-builder")).toBe(b);
		expect(document.activeElement?.textContent).toBe("Cancel");
		expect([first.mock.calls.length, second.mock.calls.length]).toEqual([0, 0]);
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

	it("says when an earlier page fails, and Try again reads it", async () => {
		const newest = { versions: [{ version: 2, createdAt: "2026-11-12T10:00:00Z" }], next: 2 };
		const earlier = { versions: [{ version: 1, createdAt: "2026-11-11T10:00:00Z" }] };
		// The first page, then the earlier one fails; Try again reads both again.
		const versions = vi
			.fn<() => Promise<{ versions: typeof earlier.versions; next?: number }>>()
			.mockResolvedValueOnce(newest)
			.mockRejectedValueOnce(new Error("down"))
			.mockResolvedValueOnce(newest)
			.mockResolvedValue(earlier);
		show({ ...editable({}), versions });
		fireEvent.click(await screen.findByRole("button", { name: "History" }));
		const panel = await screen.findByRole("complementary", { name: "History" });
		fireEvent.click(await within(panel).findByRole("button", { name: ENGLISH.showEarlier }));
		const alert = await within(panel).findByRole("alert");
		fireEvent.click(within(alert).getByRole("button", { name: "Try again" }));
		expect(await within(panel).findByText(/Version 1/u)).toBeTruthy();
	});
});
