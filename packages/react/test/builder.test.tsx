import type {
	MetaResponse,
	QueryAnswer,
	Receipt,
	Widget,
	WireQuery,
} from "@derive-to/dashboards-core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	type DashboardsClient,
	DashboardsError,
	DashboardsProvider,
	WidgetBuilder,
} from "../src/index";
import { META } from "./fixtures";

afterEach(cleanup);

const noop = (): void => {};

/** The nth element found, which the test expects to be there. */
function nth(found: readonly HTMLElement[], n: number): HTMLElement {
	const element = found[n];
	if (element === undefined) throw new Error(`Expected at least ${n + 1} elements.`);
	return element;
}

const receipt = {} as Receipt;

/** Answers every query with one row per group, so the preview has something to draw. */
function client(runs: WireQuery[]): DashboardsClient {
	const answer = (query: WireQuery): QueryAnswer => {
		const grouped = (query.dimensions ?? []).length > 0;
		const columns = [
			...(query.dimensions ?? []).map((d) => ({
				id: d.id,
				label: d.member,
				type: "string" as const,
			})),
			...query.measures.map((m) => ({ id: m.id, label: m.measure, type: "int" as const })),
			...(query.calc ?? []).map((c) => ({
				id: c.id,
				label: c.label ?? c.id,
				type: "decimal" as const,
				...(c.format === undefined ? {} : { format: c.format }),
			})),
		];
		const values = [
			...query.measures.map(() => ({ t: "int" as const, v: "7" })),
			...(query.calc ?? []).map(() => ({ t: "decimal" as const, v: "50.000000" })),
		];
		const rows = grouped
			? [
					["done", ...values],
					["open", ...values],
				]
			: [values];
		return { columns, rows, status: "complete", receipt };
	};
	return {
		meta: () => Promise.resolve(META),
		schemas: () => Promise.reject(new Error("Not in this test.")),
		queryRun: (query) => {
			runs.push(query);
			return Promise.resolve(answer(query));
		},
		memberValues: () => Promise.resolve({ values: ["done", "open"], more: false }),
		getDashboard: () => Promise.reject(new Error("unused")),
		tiles: () => ({
			[Symbol.asyncIterator]: () => ({
				next: () => Promise.resolve({ done: true, value: undefined }),
			}),
		}),
		controlValues: () => Promise.resolve({ values: [], more: false }),
		records: () => Promise.reject(new Error("unused")),
		drill: () => Promise.reject(new Error("unused")),
		undoDraft: () => Promise.reject(new Error("unused")),
		previewDraft: () => Promise.reject(new Error("unused")),
		rebaseDraft: () => Promise.reject(new Error("unused")),
		version: () => Promise.reject(new Error("unused")),
		startDraft: () => Promise.reject(new Error("unused")),
		newDashboard: () => Promise.reject(new Error("unused")),
		applyDraft: () => Promise.reject(new Error("unused")),
		publishDraft: () => Promise.reject(new Error("unused")),
		discardDraft: () => Promise.reject(new Error("unused")),
		listDashboards: () => Promise.resolve({ dashboards: [], can: { create: false } }),
		versions: () => Promise.resolve({ versions: [] }),
		restore: () => Promise.reject(new Error("Not in this test.")),
	};
}

function open(runs: WireQuery[], onSave: (w: Widget) => void) {
	render(
		<DashboardsProvider client={client(runs)} locale="en-US" renderers={{ pie: () => null }}>
			<WidgetBuilder backLabel="Team overview" onSave={onSave} onCancel={noop} />
		</DashboardsProvider>,
	);
}

describe("<DashboardsProvider>", () => {
	it("keeps one cache per viewer: a new viewer reads the meta again", async () => {
		const meta = vi.fn<() => Promise<MetaResponse>>(() => Promise.resolve(META));
		const base = { ...client([]), meta };
		const tree = (viewer: string) => (
			<DashboardsProvider client={base} viewerKey={viewer}>
				<WidgetBuilder onSave={noop} onCancel={noop} />
			</DashboardsProvider>
		);
		const { rerender } = render(tree("ada"));
		await screen.findByText("Hours logged");
		rerender(tree("grace"));
		await screen.findByText("Hours logged");
		expect(meta).toHaveBeenCalledTimes(2);
	});
});

describe("<WidgetBuilder>", () => {
	it("never throws away unsaved work on Escape: a picker takes it, then focus goes to Cancel", async () => {
		const onCancel = vi.fn<() => void>();
		render(
			<DashboardsProvider client={client([])} locale="en-US">
				<WidgetBuilder onSave={noop} onCancel={onCancel} />
			</DashboardsProvider>,
		);
		const search = await screen.findByRole("combobox");
		await screen.findByText("Hours logged");
		fireEvent.change(search, { target: { value: "hou" } });
		fireEvent.keyDown(search, { key: "Enter" });
		fireEvent.click(nth(screen.getAllByRole("button", { name: "+ Add" }), 1));
		fireEvent.keyDown(await screen.findByRole("combobox"), { key: "Escape" });
		expect(screen.queryByRole("combobox")).toBeNull();
		fireEvent.keyDown(document.body, { key: "Escape" });
		expect(onCancel).not.toHaveBeenCalled();
		expect(document.activeElement?.textContent).toBe("Cancel");
	});

	it("picks a measure by search and keyboard, groups, adds a share, and saves the widget", async () => {
		const runs: WireQuery[] = [];
		const onSave = vi.fn<(w: Widget) => void>();
		open(runs, onSave);
		expect(screen.getByText("Pick a measure to see a chart")).toBeTruthy();
		const search = await screen.findByRole("combobox");
		await screen.findByText("Hours logged");
		fireEvent.change(search, { target: { value: "hou" } });
		fireEvent.keyDown(search, { key: "Enter" });
		expect(screen.getByLabelText<HTMLInputElement>("Widget title").value).toBe("Hours logged");
		await expect.poll(() => runs.at(-1)?.measures.map((m) => m.measure)).toEqual(["task.hours"]);

		fireEvent.click(nth(screen.getAllByRole("button", { name: "+ Add" }), 1));
		fireEvent.mouseDown(await screen.findByText("Status"));
		fireEvent.click(screen.getByRole("button", { name: "Share of total" }));
		await expect.poll(() => runs.at(-1)?.calc?.length).toBe(1);
		expect(await screen.findAllByText("50.00%")).not.toHaveLength(0);

		const kinds = screen.getByRole("group", { name: "Chart" });
		expect([...kinds.querySelectorAll("button")].map((k) => k.textContent)).toEqual([
			"Number",
			"Table",
			"List",
			"pie",
		]);
		fireEvent.click(screen.getByRole("button", { name: "Save" }));
		const saved = onSave.mock.calls[0]?.[0];
		expect(saved).toMatchObject({ kind: "table", title: "Hours logged by status" });
		expect(saved?.queries["main"]).toMatchObject({
			source: "task",
			measures: [{ id: "hours", measure: "task.hours" }],
			dimensions: [{ id: "status", member: "task.status", limit: 10, other: true }],
			total: true,
			calc: [{ id: "share", label: "Share of hours logged", format: "percent" }],
		});
	});

	it("filters by a field's values, read from what the viewer can see", async () => {
		const runs: WireQuery[] = [];
		open(runs, noop);
		const search = await screen.findByRole("combobox");
		await screen.findByText("Tasks");
		fireEvent.keyDown(search, { key: "Enter" });
		fireEvent.click(nth(screen.getAllByRole("button", { name: "+ Add" }), 2));
		fireEvent.mouseDown(await screen.findByText("Status"));
		fireEvent.click(screen.getByRole("button", { name: "is not" }));
		fireEvent.click(await screen.findByRole("button", { name: "done" }));
		fireEvent.click(screen.getByRole("button", { name: "Add filter" }));
		await expect
			.poll(() => runs.at(-1)?.filters)
			.toEqual({
				all: [{ member: "task.status", op: "notIn", values: ["done"] }],
			});
	});

	it("says what to do when the server refuses the chart, not the server's sentence", async () => {
		const refusing = {
			...client([]),
			queryRun: () =>
				Promise.reject(new DashboardsError(403, { code: "FORBIDDEN", message: "Forbidden." })),
		};
		render(
			<DashboardsProvider client={refusing} locale="en-US">
				<WidgetBuilder onSave={noop} onCancel={noop} />
			</DashboardsProvider>,
		);
		const search = await screen.findByRole("combobox");
		await screen.findByText("Hours logged");
		fireEvent.change(search, { target: { value: "hou" } });
		fireEvent.keyDown(search, { key: "Enter" });
		expect(
			await screen.findByText(/You can't read one of the fields this chart uses/u),
		).toBeTruthy();
	});
});
