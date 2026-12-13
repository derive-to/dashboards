import {
	CONTRACT_VERSION,
	type Command,
	type DashboardListResponse,
	type DateRange,
	type Doc,
	type DraftResponse,
	encodeExplore,
	reduceAll,
	type StoredQuery,
	type Widget,
} from "@derive-to/dashboards-core";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createRef, useState } from "react";
import { afterEach, assert, describe, expect, it, vi } from "vitest";
import type { BuilderState } from "../src/builder/base";
import {
	AddToDashboardPanel,
	builderState,
	createDashboardsClient,
	Dashboard,
	type DashboardsClient,
	DashboardsError,
	DashboardsProvider,
	Explore,
	type ExploreProps,
	type OpenDashboard,
} from "../src/index";
import { client as builderClient } from "./builder-client";
import { draftClient } from "./fake-draft";

afterEach(cleanup);

// Explore's ways to keep a chart, against a client that answers as the server does: Add to
// dashboard and each way it is refused, said beside the dashboard picked with the panel still
// open; New dashboard; Copy link for a chart too large for one; Save to tile.

const chart: Widget = {
	kind: "bar",
	title: "Tasks by status",
	queries: {
		main: {
			kind: "aggregate",
			source: "task",
			measures: [{ id: "count", measure: "task.count" }],
			dimensions: [{ id: "status", member: "task.status" }],
		},
	},
};

const target: Doc = {
	specVersion: 1,
	meta: { title: "Ops" },
	tabs: [{ id: "first", title: "First", layout: [{ widget: "old", x: 0, y: 0, w: 12, h: 4 }] }],
	widgets: { old: chart },
	controls: [],
	scope: { bySource: {} },
};

const listed: DashboardListResponse = {
	dashboards: [
		{ id: "ops", title: "Ops", version: 1 },
		{ id: "sales", title: "Sales", version: 3 },
	],
	can: { create: true },
};

const refusal = (status: number, code: string) =>
	new DashboardsError(status, { code, message: `Refused: ${code}.` });

type Answers = {
	list?: () => Promise<DashboardListResponse>;
	start?: (id: string) => Promise<DraftResponse>;
	apply?: (commands: readonly Command[]) => Promise<void>;
};

/** A client with the builder's answers, a list of dashboards and real drafts of `target` (or `start`). */
function server(answers: Answers = {}, start: Doc = target) {
	let now: Doc = start;
	let revision = 0;
	const applied: Command[][] = [];
	const starts: string[] = [];
	const created: { title: string; requestId?: string }[] = [];
	const draft = (id: string): DraftResponse => ({
		dashboardId: id,
		authorId: "u1",
		generation: 1,
		revision,
		baseVersion: 1,
		doc: now,
		changes: [],
		steps: revision,
	});
	const client: DashboardsClient = {
		...builderClient([]),
		listDashboards: answers.list ?? (() => Promise.resolve(listed)),
		getDashboard: (id) =>
			Promise.resolve({ id, version: 1, document: now, can: { edit: true, manage: false } }),
		startDraft: (id) => {
			starts.push(id);
			return answers.start === undefined ? Promise.resolve(draft(id)) : answers.start(id);
		},
		newDashboard: (body) => {
			created.push(body);
			now = {
				...target,
				meta: { title: body.title },
				tabs: [{ id: "main", title: "Main", layout: [] }],
				widgets: {},
			};
			return Promise.resolve(draft("mine"));
		},
		applyDraft: async (request) => {
			await answers.apply?.(request.commands);
			const outcome = reduceAll(now, request.commands);
			if (!outcome.ok) throw new Error(outcome.issue.message);
			now = outcome.doc;
			revision += 1;
			applied.push([...request.commands]);
			return {
				draft: draft(request.dashboardId),
				acknowledged: request.commands.map((c) => c.commandId),
			};
		},
	};
	return { client, applied, starts, created, doc: () => now };
}

/** The id a `widget.add` gave the chart; none for another command. */
const addedId = (command: Command | undefined) =>
	command?.type === "widget.add" ? command.id : "";

/** An answer that fails the first `times` times with `failure`, then is `then`. */
function failingFirst<T>(times: number, failure: Error, then: () => Promise<T>) {
	let tries = 0;
	return () => {
		tries += 1;
		return tries <= times ? Promise.reject(failure) : then();
	};
}

/** A client's query that answers the first `times` times, then is refused with `failure`. */
function answeringFirst(
	times: number,
	client: DashboardsClient,
	failure: Error,
): DashboardsClient["queryRun"] {
	let asked = 0;
	return (query) => {
		asked += 1;
		return asked <= times ? client.queryRun(query) : Promise.reject(failure);
	};
}

function show(client: DashboardsClient, props: Partial<ExploreProps> = {}) {
	const opened = vi.fn<(id: string, at: { widgetId: string }) => void>();
	// Given a chart, the page holds its own state from it, so a change made on it stays.
	const held = props.chart === undefined ? { state: builderState(chart) } : {};
	render(
		<DashboardsProvider client={client} locale="en-US">
			<Explore {...held} onStateChange={() => {}} onOpenDashboard={opened} {...props} />
		</DashboardsProvider>,
	);
	return opened;
}

/** Opens Add to dashboard and waits for its list. */
async function openPanel() {
	fireEvent.click(await screen.findByRole("button", { name: "Add to dashboard" }));
	return screen.findByRole("dialog", { name: "Add to dashboard" });
}

/** The row of a dashboard in the panel, and what was said beside it. */
const rowOf = async (panel: HTMLElement, title: string) =>
	(await within(panel).findByRole("button", { name: title })).closest("li") as HTMLElement;

it("adds a host widget unchanged without loading a dashboard list until asked", async () => {
	const list = vi.fn<() => Promise<DashboardListResponse>>(() => Promise.resolve(listed));
	const s = server({ list });
	const onOpenDashboard = vi.fn<OpenDashboard>();
	const onClose = vi.fn<() => void>();
	const anchor = createRef<HTMLButtonElement>();
	const widget = { ...chart, display: { keepDateRange: true, keepFilters: true } };
	const host = (open: boolean) => (
		<DashboardsProvider client={s.client}>
			<button ref={anchor} type="button">
				Save chart
			</button>
			<AddToDashboardPanel
				widget={widget}
				open={open}
				anchor={anchor}
				onClose={onClose}
				onOpenDashboard={onOpenDashboard}
			>
				{(busy) => (
					<button type="button" disabled={busy}>
						Other action
					</button>
				)}
			</AddToDashboardPanel>
		</DashboardsProvider>
	);
	const view = render(host(false));
	expect(list).not.toHaveBeenCalled();
	view.rerender(host(true));
	const panel = await screen.findByRole("dialog", { name: "Add to dashboard" });
	expect(within(panel).queryByText(/reads the dashboard's dates/u)).toBeNull();
	expect(within(panel).getByRole("button", { name: "Other action" })).toBeTruthy();
	fireEvent.click(await within(panel).findByRole("button", { name: "Ops" }));
	await waitFor(() => {
		expect(onOpenDashboard).toHaveBeenCalledTimes(1);
	});
	const id = addedId(s.applied[0]?.[0]);
	expect(onOpenDashboard).toHaveBeenCalledWith("ops", { widgetId: id });
	expect(onClose).toHaveBeenCalledTimes(1);
	expect(s.doc().widgets[id]).toEqual(widget);
});

describe("Explore's Add to dashboard", () => {
	it("adds the chart to the first tab of the dashboard's draft, at the edit-mode size, and opens it", async () => {
		const s = server();
		const opened = show(s.client);
		const panel = await openPanel();
		fireEvent.click(await within(panel).findByRole("button", { name: "Ops" }));
		await waitFor(() => {
			expect(opened).toHaveBeenCalledTimes(1);
		});
		const command = s.applied.at(0)?.at(0);
		expect(command).toMatchObject({ type: "widget.add", tab: "first", widget: chart });
		// Below the tile already there, half the grid wide: a chart added in edit mode.
		expect(command).toMatchObject({ at: { x: 0, y: 4, w: 6, h: 4 } });
		const id = addedId(command);
		expect(opened).toHaveBeenCalledWith("ops", { widgetId: id });
		expect(Object.keys(s.doc().widgets)).toContain(id);
	});

	it("makes a new dashboard first, titled as the chart unless the viewer types another", async () => {
		const s = server();
		const opened = show(s.client);
		const panel = await openPanel();
		const items = within(panel).getAllByRole("listitem");
		expect(items[0]?.textContent).toContain("New dashboard");
		fireEvent.click(within(panel).getByRole("button", { name: "New dashboard" }));
		const title = within(panel).getByLabelText("Title of the new dashboard");
		expect(title).toHaveProperty("value", "Tasks by status");
		fireEvent.change(title, { target: { value: "Status work" } });
		fireEvent.click(within(panel).getByRole("button", { name: "Create and add" }));
		await waitFor(() => {
			expect(opened).toHaveBeenCalledTimes(1);
		});
		expect(s.created).toMatchObject([{ title: "Status work" }]);
		expect(s.created[0]?.requestId).toMatch(/.+/u);
		expect(opened.mock.calls[0]?.[0]).toBe("mine");
	});

	it("says before a press that the chart will read the dashboard's dates", async () => {
		show(server().client);
		const panel = await openPanel();
		expect(within(panel).getByText(/reads the dashboard's dates/u)).toBeTruthy();
	});

	it("offers no new dashboard to a viewer who may not make one", async () => {
		const s = server({ list: () => Promise.resolve({ ...listed, can: { create: false } }) });
		show(s.client);
		const panel = await openPanel();
		await within(panel).findByRole("button", { name: "Ops" });
		expect(within(panel).queryByRole("button", { name: "New dashboard" })).toBeNull();
	});

	it("says the list could not be loaded, and loads it on Try again", async () => {
		const s = server({
			list: failingFirst(1, refusal(500, "INTERNAL"), () => Promise.resolve(listed)),
		});
		show(s.client);
		const panel = await openPanel();
		expect((await within(panel).findByRole("alert")).textContent).toContain(
			"The dashboards could not be loaded.",
		);
		fireEvent.click(within(panel).getByRole("button", { name: "Try again" }));
		expect(await within(panel).findByRole("button", { name: "Ops" })).toBeTruthy();
	});

	it.each([
		["FORBIDDEN", 403, "You can't edit this dashboard."],
		["NOT_FOUND", 404, "This dashboard was removed."],
		["STORE_REQUIRED", 409, "This dashboard can't be changed here."],
	])("says %s beside the dashboard picked and keeps the panel open", async (code, status, said) => {
		const s = server({ start: () => Promise.reject(refusal(status, code)) });
		const opened = show(s.client);
		const panel = await openPanel();
		const row = await rowOf(panel, "Ops");
		fireEvent.click(within(row).getByRole("button", { name: "Ops" }));
		expect((await within(row).findByRole("alert")).textContent).toBe(said);
		expect(screen.getByRole("dialog", { name: "Add to dashboard" })).toBe(panel);
		expect(within(await rowOf(panel, "Sales")).queryByRole("alert")).toBeNull();
		expect(opened).not.toHaveBeenCalled();
	});

	it("reads a draft that changed elsewhere and tries once more, under the same command id", async () => {
		const ids: string[] = [];
		const answer = failingFirst(1, refusal(409, "DRAFT_CONFLICT"), () => Promise.resolve());
		const s = server({
			apply: (commands) => {
				ids.push(...commands.map((c) => c.commandId));
				return answer();
			},
		});
		const opened = show(s.client);
		const panel = await openPanel();
		fireEvent.click(await within(panel).findByRole("button", { name: "Ops" }));
		await waitFor(() => {
			expect(opened).toHaveBeenCalledTimes(1);
		});
		expect(s.starts).toEqual(["ops", "ops"]);
		expect(new Set(ids).size).toBe(1);
		expect(s.applied).toHaveLength(1);
	});

	it("says a draft still out of date after one more try is out of date", async () => {
		const s = server({ apply: () => Promise.reject(refusal(409, "DRAFT_CONFLICT")) });
		const opened = show(s.client);
		const panel = await openPanel();
		const row = await rowOf(panel, "Ops");
		fireEvent.click(within(row).getByRole("button", { name: "Ops" }));
		expect((await within(row).findByRole("alert")).textContent).toContain("changed elsewhere");
		expect(s.starts).toEqual(["ops", "ops"]);
		expect(opened).not.toHaveBeenCalled();
	});

	it("adds nothing twice when a press is tried again after its answer was lost", async () => {
		const s = server({
			apply: failingFirst(1, new TypeError("Failed to fetch"), () => Promise.resolve()),
		});
		const opened = show(s.client);
		const panel = await openPanel();
		const row = await rowOf(panel, "Ops");
		fireEvent.click(within(row).getByRole("button", { name: "Ops" }));
		await within(row).findByRole("alert");
		fireEvent.click(within(row).getByRole("button", { name: "Ops" }));
		await waitFor(() => {
			expect(opened).toHaveBeenCalledTimes(1);
		});
		expect(s.applied).toHaveLength(1);
		expect(opened).toHaveBeenCalledWith("ops", { widgetId: addedId(s.applied.at(0)?.at(0)) });
	});

	it("tells the host the viewer is signed out, and says so beside the dashboard", async () => {
		const onSignedOut = vi.fn<() => void>();
		const signedOut = createDashboardsClient({
			fetch: () =>
				Promise.resolve(
					new Response(
						JSON.stringify({ error: { code: "UNAUTHORIZED", message: "Sign in first." } }),
						{
							status: 401,
							headers: { "content-type": "application/json", "dd-contract": CONTRACT_VERSION },
						},
					),
				),
			onSignedOut,
		});
		const s = server({ start: (id) => signedOut.startDraft(id) });
		show(s.client);
		const panel = await openPanel();
		const row = await rowOf(panel, "Ops");
		fireEvent.click(within(row).getByRole("button", { name: "Ops" }));
		expect((await within(row).findByRole("alert")).textContent).toBe("Sign in first.");
		expect(onSignedOut).toHaveBeenCalledTimes(1);
	});

	it("is not offered where the host opens no dashboards", async () => {
		const s = server();
		render(
			<DashboardsProvider client={s.client} locale="en-US">
				<Explore state={builderState(chart)} onStateChange={() => {}} />
			</DashboardsProvider>,
		);
		expect(await screen.findByRole("button", { name: "Copy link" })).toBeTruthy();
		expect(screen.queryByRole("button", { name: "Add to dashboard" })).toBeNull();
	});

	it("finishes the write without navigating if the viewer closes the panel", async () => {
		const s = server();
		const opened = show(s.client);
		const panel = await openPanel();
		fireEvent.click(await within(panel).findByRole("button", { name: "Ops" }));
		fireEvent.keyDown(panel, { key: "Escape" });
		await waitFor(() => {
			expect(s.applied).toHaveLength(1);
		});
		expect(opened).not.toHaveBeenCalled();
	});

	it("closes on Escape and gives focus back to Add to dashboard", async () => {
		const s = server();
		show(s.client);
		const panel = await openPanel();
		await within(panel).findByRole("button", { name: "Ops" });
		fireEvent.keyDown(panel, { key: "Escape" });
		await waitFor(() => {
			expect(screen.queryByRole("dialog", { name: "Add to dashboard" })).toBeNull();
		});
		await waitFor(() => {
			expect(document.activeElement).toBe(screen.getByRole("button", { name: "Add to dashboard" }));
		});
	});
});

describe("Explore's Copy link", () => {
	it("copies the host's link with the chart in it", async () => {
		const writeText = vi.fn<(text: string) => Promise<void>>(() => Promise.resolve());
		Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
		show(server().client, { link: (encoded) => `https://app.test/explore#${encoded}` });
		fireEvent.click(await screen.findByRole("button", { name: "Copy link" }));
		await waitFor(() => {
			expect(writeText).toHaveBeenCalledWith(`https://app.test/explore#${encodeExplore(chart)}`);
		});
		expect(await screen.findByText("Link copied")).toBeTruthy();
	});

	it("says a chart too large for a link is, and to add it to a dashboard", async () => {
		const writeText = vi.fn<(text: string) => Promise<void>>(() => Promise.resolve());
		Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
		const large: Widget = { ...chart, description: "x".repeat(4000), title: "y".repeat(200) };
		const huge: Widget = {
			...large,
			queries: {
				...large.queries,
				...Object.fromEntries(
					Array.from({ length: 6 }, (_, i) => [
						`q${String(i)}`,
						{
							...chart.queries["main"],
							measures: Array.from({ length: 20 }, (__, j) => ({
								id: `m${String(j)}`,
								measure: "task.count",
								label: "z".repeat(40),
							})),
						},
					]),
				),
			},
		} as Widget;
		expect(encodeExplore(huge).length).toBeGreaterThan(8000);
		render(
			<DashboardsProvider client={server().client} locale="en-US">
				<Explore state={builderState(huge)} onStateChange={() => {}} />
			</DashboardsProvider>,
		);
		fireEvent.click(await screen.findByRole("button", { name: "Copy link" }));
		const panel = await screen.findByRole("dialog", { name: "Copy link" });
		expect(panel.textContent).toContain("too large for a link");
		expect(writeText).not.toHaveBeenCalled();
	});
});

describe("Explore's Save to tile", () => {
	it("writes the chart over the tile in one apply and opens the dashboard there", async () => {
		const s = server();
		const opened = show(s.client, {
			state: builderState({ ...chart, kind: "table", title: "Status" }),
			from: { dashboardId: "ops", widgetId: "old" },
		});
		fireEvent.click(await screen.findByRole("button", { name: "Save to tile" }));
		await waitFor(() => {
			expect(opened).toHaveBeenCalledWith("ops", { widgetId: "old" });
		});
		expect(s.applied).toHaveLength(1);
		expect(s.applied[0]).toEqual([
			{ commandId: expect.any(String), type: "widget.update", id: "old", title: "Status" },
			{ commandId: expect.any(String), type: "widget.update", id: "old", kind: "table" },
		]);
		expect(s.doc().widgets["old"]).toMatchObject({ kind: "table", title: "Status" });
		expect(s.doc().widgets["old"]?.queries).toEqual(chart.queries);
	});

	it("a rename keeps a filter and note published since the chart was opened", async () => {
		const table = { ...chart, kind: "table" };
		const main = table.queries.main;
		assert.isDefined(main);
		const published: Widget = {
			...table,
			description: "Only open",
			queries: {
				main: {
					...main,
					filters: { id: "filter", member: "task.status", op: "equals", values: ["open"] },
				},
			},
		};
		const s = server({}, { ...target, widgets: { old: published } });
		const opened = show(s.client, { chart: table, from: { dashboardId: "ops", widgetId: "old" } });
		fireEvent.change(await screen.findByRole("textbox", { name: "Title" }), {
			target: { value: "New title" },
		});
		fireEvent.click(await screen.findByRole("button", { name: "Save to tile" }));
		await waitFor(() => {
			expect(opened).toHaveBeenCalledWith("ops", { widgetId: "old" });
		});
		expect(s.applied[0]).toEqual([
			{ type: "widget.update", commandId: expect.any(String), id: "old", title: "New title" },
		]);
		expect(s.doc().widgets.old).toEqual({ ...published, title: "New title" });
	});

	it.each(["New title", chart.title])(
		"keeps a concurrent filter and note when a controlled builder renames a chart to %s",
		async (title) => {
			const table = { ...chart, kind: "table" };
			const main = table.queries.main;
			assert.isDefined(main);
			const published: Widget = {
				...table,
				description: "Only open",
				queries: {
					main: {
						...main,
						filters: { id: "filter", member: "task.status", op: "equals", values: ["open"] },
					},
				},
			};
			const s = server({}, { ...target, widgets: { old: published } });
			const opened = vi.fn<() => void>();
			function Controlled() {
				const [state, setState] = useState(() => builderState(table));
				return (
					<Explore
						state={state}
						onStateChange={setState}
						onOpenDashboard={opened}
						from={{ dashboardId: "ops", widgetId: "old" }}
					/>
				);
			}
			render(
				<DashboardsProvider client={s.client} locale="en-US">
					<Controlled />
				</DashboardsProvider>,
			);
			fireEvent.change(await screen.findByRole("textbox", { name: "Title" }), {
				target: { value: "Work in progress" },
			});
			fireEvent.change(await screen.findByRole("textbox", { name: "Title" }), {
				target: { value: title },
			});
			fireEvent.click(await screen.findByRole("button", { name: "Save to tile" }));
			await waitFor(() => {
				expect(opened).toHaveBeenCalled();
			});
			expect(s.doc().widgets.old).toEqual({ ...published, title });
		},
	);

	it("keeps a controlled title edit when another tile was edited in between", async () => {
		const a = { ...chart, title: "First" };
		const b = { ...chart, title: "Second" };
		const s = server({}, { ...target, widgets: { old: a } });
		const opened = vi.fn<() => void>();
		function Host() {
			const [id, open] = useState<"old" | "other">("old");
			const [drafts, change] = useState(() => ({ old: builderState(a), other: builderState(b) }));
			return (
				<>
					<Explore
						state={drafts[id]}
						onStateChange={(next) => {
							change({ ...drafts, [id]: next });
						}}
						onOpenDashboard={opened}
						from={{ dashboardId: "ops", widgetId: id }}
					/>
					<button
						type="button"
						onClick={() => {
							open("other");
						}}
					>
						Next
					</button>
					<button
						type="button"
						onClick={() => {
							open("old");
						}}
					>
						Back
					</button>
				</>
			);
		}
		render(
			<DashboardsProvider client={s.client} locale="en-US">
				<Host />
			</DashboardsProvider>,
		);
		const title = () => screen.findByRole("textbox", { name: "Title" });
		fireEvent.change(await title(), { target: { value: "Second" } });
		fireEvent.click(screen.getByText("Next"));
		fireEvent.change(await title(), { target: { value: "Third" } });
		fireEvent.click(screen.getByText("Back"));
		fireEvent.click(await screen.findByRole("button", { name: "Save to tile" }));
		await waitFor(() => {
			expect(opened).toHaveBeenCalledWith("ops", { widgetId: "old" });
		});
		expect(s.doc().widgets.old).toEqual({ ...a, title: "Second" });
	});

	it("preserves an explicit headline when a multi-value number is renamed", async () => {
		const all = { id: "total", measure: "task.count", label: "All tasks" };
		const done = {
			id: "finished",
			measure: "task.count",
			label: "Completed",
			filter: { id: "filter", member: "task.status", op: "equals" as const, values: ["done"] },
		};
		const number: Widget = {
			kind: "number",
			title: "Tasks",
			queries: { main: { kind: "aggregate", source: "task", measures: [all, done] } },
			display: { value: "finished" },
		};
		const s = server({}, { ...target, widgets: { old: number } });
		const opened = show(s.client, { chart: number, from: { dashboardId: "ops", widgetId: "old" } });
		fireEvent.change(await screen.findByRole("textbox", { name: "Title" }), {
			target: { value: "Closed tasks" },
		});
		fireEvent.click(await screen.findByRole("button", { name: "Save to tile" }));
		await waitFor(() => {
			expect(opened).toHaveBeenCalled();
		});
		expect(s.doc().widgets.old).toEqual({ ...number, title: "Closed tasks" });
	});

	it("does not apply a value selection to a different calculation in the same position", async () => {
		const number = (id: string, label: string, lit: number): Widget => ({
			...chart,
			kind: "number",
			queries: {
				main: {
					kind: "aggregate",
					source: "task",
					measures: [{ id: "n", measure: "task.count", label: "All" }],
					calc: [{ id, label, formula: { lit } }],
				},
			},
		});
		const old = number("pending", "Pending", 93);
		const s = server({}, { ...target, widgets: { old } });
		const opened = show(s.client, {
			chart: number("c1", "Completed", 17),
			from: { dashboardId: "ops", widgetId: "old" },
		});
		fireEvent.click(await screen.findByRole("button", { name: "Options" }));
		fireEvent.click(await screen.findByRole("button", { name: /How it looks/u }));
		fireEvent.click(await screen.findByRole("button", { name: /Main number/u }));
		fireEvent.click(await screen.findByRole("menuitemradio", { name: /Completed/u }));
		fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
		fireEvent.click(await screen.findByRole("button", { name: "Save to tile" }));
		expect((await screen.findByRole("alert")).textContent).toContain("changed");
		expect(s.applied).toEqual([]);
		expect(opened).not.toHaveBeenCalled();
		expect(s.doc().widgets.old).toEqual(old);
	});

	it("keeps a description added to the draft while the chart is open for a rename", async () => {
		const table = { ...chart, kind: "table" };
		const s = server({}, { ...target, widgets: { old: table } });
		const opened = show(s.client, { chart: table, from: { dashboardId: "ops", widgetId: "old" } });
		fireEvent.change(await screen.findByRole("textbox", { name: "Title" }), {
			target: { value: "New title" },
		});
		const save = await screen.findByRole("button", { name: "Save to tile" });
		await s.client.applyDraft({
			dashboardId: "ops",
			expectedRevision: 0,
			commands: [{ type: "widget.update", commandId: "note", id: "old", description: "March" }],
		});
		fireEvent.click(save);
		await waitFor(() => {
			expect(opened).toHaveBeenCalledWith("ops", { widgetId: "old" });
		});
		expect(s.doc().widgets.old).toEqual({ ...table, title: "New title", description: "March" });
	});

	it("writes a filter that came from the dashboard once the person has changed it", async () => {
		// The dashboard's pick came along as the chart's own filter, under an id that says so.
		const picked = { id: "from:pick:status", member: "task.status", op: "in", values: ["done"] };
		const explored = {
			...chart,
			queries: { main: { ...chart.queries["main"], filters: { id: "filters", all: [picked] } } },
		} as Widget;
		const s = server();
		const opened = show(s.client, {
			chart: explored,
			from: { dashboardId: "ops", widgetId: "old" },
		});
		fireEvent.click(await screen.findByRole("button", { name: /^Filter: Status/u }));
		const editor = await screen.findByRole("dialog");
		fireEvent.click(await within(editor).findByRole("button", { name: "open" }));
		fireEvent.click(within(editor).getByRole("button", { name: "Update filter" }));
		fireEvent.click(await screen.findByRole("button", { name: "Save to tile" }));
		await waitFor(() => {
			expect(opened).toHaveBeenCalledWith("ops", { widgetId: "old" });
		});
		expect(s.doc().widgets["old"]?.queries["main"]?.filters).toEqual({
			id: "filters",
			all: [{ id: "f1", member: "task.status", op: "in", values: ["done", "open"] }],
		});
	});

	it("leaves a filter that came from the dashboard, and was not changed, off the tile", async () => {
		const picked = { id: "from:pick:status", member: "task.status", op: "in", values: ["done"] };
		const explored = {
			...chart,
			kind: "table",
			queries: { main: { ...chart.queries["main"], filters: { id: "filters", all: [picked] } } },
		} as Widget;
		const s = server();
		const opened = show(s.client, {
			chart: explored,
			from: { dashboardId: "ops", widgetId: "old" },
		});
		fireEvent.click(await screen.findByRole("button", { name: "Save to tile" }));
		await waitFor(() => {
			expect(opened).toHaveBeenCalledWith("ops", { widgetId: "old" });
		});
		expect(s.doc().widgets["old"]?.queries["main"]?.filters).toBeUndefined();
	});

	it("takes an option the chart no longer has off the tile", async () => {
		const stacked: Doc = { ...target, widgets: { old: { ...chart, display: { stacked: true } } } };
		const s = server({}, stacked);
		const opened = show(s.client, {
			state: builderState({ ...chart, kind: "table" }),
			from: { dashboardId: "ops", widgetId: "old" },
		});
		fireEvent.click(await screen.findByRole("button", { name: "Save to tile" }));
		await waitFor(() => {
			expect(opened).toHaveBeenCalledWith("ops", { widgetId: "old" });
		});
		expect(s.doc().widgets["old"]).toMatchObject({ kind: "table" });
		expect(s.doc().widgets["old"]).not.toHaveProperty("display.stacked");
	});

	it("keeps the dashboard's filters narrowing the chart when the person matches any of the parts", async () => {
		const part = (id: string, value: string) => ({
			id,
			member: "task.status",
			op: "equals" as const,
			values: [value],
		});
		const [f1, f2, picked] = [part("f1", "done"), part("f2", "open"), part("from:pick:s", "doing")];
		const query: StoredQuery = {
			kind: "aggregate",
			source: "task",
			measures: [{ id: "count", measure: "task.count" }],
			filters: { id: "filters", all: [f1, f2, picked] },
		};
		const changes: BuilderState[] = [];
		show(server().client, {
			state: builderState({ ...chart, queries: { main: query } }),
			onStateChange: (next) => {
				changes.push(next);
			},
		});
		// Each part is a pick on the filter line; one opens, and from it the whole filter.
		const [first] = await screen.findAllByRole("button", { name: /^Filter: /u });
		fireEvent.click(first as HTMLElement);
		fireEvent.click(await screen.findByRole("button", { name: "All filters" }));
		fireEvent.click(await screen.findByRole("button", { name: "any" }));
		expect(changes.at(-1)?.query?.filters).toEqual({
			id: "filters",
			all: [{ id: "own", any: [f1, f2] }, picked],
		});
	});

	it("says a tile no longer on the dashboard is gone, under the button", async () => {
		const s = server();
		const opened = show(s.client, { from: { dashboardId: "ops", widgetId: "gone" } });
		fireEvent.click(await screen.findByRole("button", { name: "Save to tile" }));
		expect((await screen.findByRole("alert")).textContent).toBe(
			"That tile is no longer on the dashboard.",
		);
		expect(s.applied).toEqual([]);
		expect(opened).not.toHaveBeenCalled();
	});

	it("is offered only for a tile of a dashboard the viewer may edit", async () => {
		const s = server();
		const client: DashboardsClient = {
			...s.client,
			getDashboard: (id) =>
				Promise.resolve({ id, version: 1, document: target, can: { edit: false, manage: false } }),
		};
		show(client, { from: { dashboardId: "ops", widgetId: "old" } });
		expect(await screen.findByRole("button", { name: "Add to dashboard" })).toBeTruthy();
		expect(screen.queryByRole("button", { name: "Save to tile" })).toBeNull();
	});

	it("says what it could not carry from the tile under the head, and lets it go on Start over", async () => {
		const s = server();
		show(s.client, {
			from: {
				dashboardId: "ops",
				widgetId: "old",
				left: [
					{ kind: "pick", id: "region", label: "Region" },
					{ kind: "lock", id: "l1", on: "invoice", label: "invoice" },
					{ kind: "zone", zone: "Pacific/Auckland" },
				],
			},
		});
		const said =
			"Not carried over: Region filter, the lock on invoice, the dashboard's time zone (Pacific/Auckland).";
		expect(await screen.findByText(said)).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "Start over" }));
		await waitFor(() => {
			expect(screen.queryByText(said)).toBeNull();
		});
		expect(screen.queryByRole("button", { name: "Save to tile" })).toBeNull();
	});
});

describe("a tile's Explore", () => {
	const board: Doc = {
		specVersion: 1,
		meta: { title: "Tasks" },
		tabs: [
			{
				id: "main",
				title: "Main",
				layout: [
					{ widget: "tasks", x: 0, y: 0, w: 6, h: 4 },
					{ widget: "money", x: 6, y: 0, w: 6, h: 4 },
					{ widget: "mixed", x: 0, y: 4, w: 6, h: 4 },
				],
			},
		],
		widgets: {
			tasks: chart,
			money: {
				kind: "number",
				title: "Billed",
				queries: {
					main: {
						kind: "aggregate",
						source: "ledger",
						measures: [{ id: "n", measure: "ledger.total" }],
					},
				},
			},
			// Its second query reads a source the viewer may not ask free questions of.
			mixed: {
				kind: "number",
				title: "Tasks against billed",
				queries: {
					main: {
						kind: "aggregate",
						source: "task",
						measures: [{ id: "count", measure: "task.count" }],
					},
					billed: {
						kind: "aggregate",
						source: "ledger",
						measures: [{ id: "n", measure: "ledger.total" }],
					},
				},
			},
		},
		controls: [
			{
				id: "status",
				label: "Status",
				kind: "filter",
				member: "task.status",
				ops: ["in"],
				values: "lookup",
				multi: true,
			},
			{
				id: "region",
				label: "Region",
				kind: "filter",
				member: "invoice.region",
				ops: ["in"],
				values: "lookup",
				multi: true,
			},
		],
		scope: { bySource: {} },
	};

	async function shown(onExplore?: (widget: Widget, from: unknown) => void) {
		const { client } = draftClient(board);
		const meta = builderClient([]);
		const withMeta: DashboardsClient = { ...client, meta: () => meta.meta() };
		render(
			<DashboardsProvider client={withMeta} locale="en-US">
				<Dashboard
					id="default:acme"
					view={{
						picks: { status: { op: "in", values: ["done"] }, region: { op: "in", values: ["EU"] } },
					}}
					{...(onExplore === undefined ? {} : { onExplore })}
				/>
			</DashboardsProvider>,
		);
		await screen.findByRole("heading", { name: "Tasks by status" });
	}

	it("opens the tile as a free query with the picks it can carry, and names the rest", async () => {
		const onExplore = vi.fn<(widget: Widget, from: unknown) => void>();
		await shown(onExplore);
		fireEvent.click(await screen.findByRole("button", { name: "Explore Tasks by status" }));
		await waitFor(() => {
			expect(onExplore).toHaveBeenCalledTimes(1);
		});
		expect(onExplore.mock.calls.at(0)?.[0].queries["main"]?.filters).toEqual({
			id: "filters",
			all: [{ id: "from:pick:status", member: "task.status", op: "in", values: ["done"] }],
		});
		expect(onExplore.mock.calls.at(0)?.[1]).toEqual({
			dashboardId: "default:acme",
			widgetId: "tasks",
			dashboardTitle: "Tasks",
			widgetTitle: "Tasks by status",
			left: [{ kind: "pick", id: "region", label: "Region" }],
		});
	});

	it("is offered only on a tile whose source the viewer may ask free questions of", async () => {
		await shown(vi.fn<(widget: Widget, from: unknown) => void>());
		expect(await screen.findByRole("button", { name: "Explore Tasks by status" })).toBeTruthy();
		expect(screen.queryByRole("button", { name: "Explore Billed" })).toBeNull();
		// Every query of the tile goes to Explore, so each one's source has to be askable.
		await screen.findByRole("heading", { name: "Tasks against billed" });
		expect(screen.queryByRole("button", { name: "Explore Tasks against billed" })).toBeNull();
	});

	it("is not offered where the host gave no onExplore", async () => {
		await shown();
		// The tiles have answered: their CSV is there, and no Explore beside it.
		await screen.findAllByRole("button", { name: /CSV/u });
		expect(screen.queryByRole("button", { name: /^Explore/u })).toBeNull();
	});
});

describe("Explore kept as a chart", () => {
	const other: Widget = { ...chart, title: "Other tasks" };
	const titleField = () => screen.getByRole<HTMLInputElement>("textbox", { name: "Title" });

	function host(first: Widget) {
		const s = server();
		const changes: (Widget | undefined)[] = [];
		const draw = (shown: Widget | undefined) => (
			<DashboardsProvider client={s.client} locale="en-US">
				<Explore
					{...(shown === undefined ? {} : { chart: shown })}
					onStateChange={(_, made) => {
						changes.push(made);
					}}
				/>
			</DashboardsProvider>
		);
		const { rerender } = render(draw(first));
		return {
			changes,
			/** The host draws again with the chart it holds now: none where it holds none. */
			again: (shown?: Widget) => {
				rerender(draw(shown));
			},
		};
	}

	it("opens on the host's chart and gives back each change as a chart", async () => {
		const h = host(chart);
		await waitFor(() => {
			expect(titleField().value).toBe("Tasks by status");
		});
		fireEvent.change(titleField(), { target: { value: "Done tasks" } });
		expect(h.changes.at(-1)?.title).toBe("Done tasks");
	});

	it("keeps the person's changes where the host gives the same chart again, or the one it was given back", async () => {
		const h = host(chart);
		await waitFor(() => {
			expect(titleField().value).toBe("Tasks by status");
		});
		fireEvent.change(titleField(), { target: { value: "Done tasks" } });
		h.again(chart);
		expect(titleField().value).toBe("Done tasks");
		h.again(h.changes.at(-1));
		expect(titleField().value).toBe("Done tasks");
	});

	it("starts afresh when the host takes the chart away (Explore pressed again, Back to an empty page)", async () => {
		const h = host(chart);
		await waitFor(() => {
			expect(titleField().value).toBe("Tasks by status");
		});
		h.again();
		expect(await screen.findByRole("heading", { name: "What do you want to know?" })).toBeTruthy();
	});

	it("starts a new question on the host's dates, and again after Start over", async () => {
		const ninety = { last: 90, unit: "day", includeCurrent: true } as const;
		const states: BuilderState[] = [];
		render(
			<DashboardsProvider client={server().client} locale="en-US">
				<Explore
					builder={{ startRange: ninety }}
					onStateChange={(next) => {
						states.push(next);
					}}
				/>
			</DashboardsProvider>,
		);
		fireEvent.click(await screen.findByRole("button", { name: "Tasks" }));
		expect(states.at(-1)?.query?.time?.range).toEqual(ninety);
		fireEvent.click(screen.getByRole("button", { name: "Start over" }));
		expect(states.at(-1)?.startRange).toEqual(ninety);
		expect(states.at(-1)?.query).toBeUndefined();
	});

	it("draws the host's own filter editor on the filter line, in place of the picks", async () => {
		const s = server();
		render(
			<DashboardsProvider client={s.client} locale="en-US">
				<Explore chart={chart} builder={{ filters: <p>Region, in the host's words</p> }} />
			</DashboardsProvider>,
		);
		const own = await screen.findByText("Region, in the host's words");
		expect(own.closest(".dd-explore-filters")).not.toBeNull();
		expect(screen.queryByRole("button", { name: "Add a filter" })).toBeNull();
	});

	it("opens another chart the host gives (a link followed in the same page)", async () => {
		const h = host(chart);
		await waitFor(() => {
			expect(titleField().value).toBe("Tasks by status");
		});
		h.again(other);
		await waitFor(() => {
			expect(titleField().value).toBe("Other tasks");
		});
	});
});

// The page itself (spec "Explore as one sentence", section 3): before a question, with one, and
// one number; the result's bar; each menu of the sentence by keyboard.

/** A chart drawn as a word: these tests read the page around it, not the chart. */
const drawnAs = (kind: string) => () => <p>{kind} chart</p>;
const CHARTS = Object.fromEntries(
	["line", "area", "bar", "multiples", "parts"].map((kind) => [kind, drawnAs(kind)]),
);

/** Explore holding its own state, from `first` (none for an empty page), with every change seen. */
function page(
	first?: Widget,
	props: Partial<ExploreProps> = {},
	served: { client?: DashboardsClient; renderers?: typeof CHARTS } = {},
) {
	const states: BuilderState[] = [];
	const { client = server().client, renderers = CHARTS } = served;
	render(
		<DashboardsProvider client={client} locale="en-US" renderers={renderers}>
			<Explore
				{...(first === undefined ? {} : { chart: first })}
				onStateChange={(next) => {
					states.push(next);
				}}
				onOpenDashboard={() => {}}
				{...props}
			/>
		</DashboardsProvider>,
	);
	return { states, last: () => states.at(-1), unmount: cleanup };
}

const weekly: Widget = {
	kind: "line",
	title: "Tasks by week",
	queries: {
		main: {
			kind: "aggregate",
			source: "task",
			measures: [{ id: "count", measure: "task.count" }],
			time: {
				dimension: "task.createdAt",
				range: { last: 90, unit: "day", includeCurrent: true },
				grain: "week",
			},
		},
	},
};

/** Tasks by status over the last 7 days, in total. */
const timed: Widget = {
	...chart,
	queries: {
		main: {
			...(chart.queries["main"] as StoredQuery),
			time: { dimension: "task.createdAt", range: { last: 7, unit: "day", includeCurrent: true } },
		},
	},
};

/** Tasks over the last 7 days: one number. */
const lone: Widget = {
	kind: "number",
	title: "Tasks",
	queries: {
		main: {
			kind: "aggregate",
			source: "task",
			measures: [{ id: "count", measure: "task.count" }],
			time: { dimension: "task.createdAt", range: { last: 7, unit: "day", includeCurrent: true } },
		},
	},
};

/** Tasks, one number, over a range. */
const loneOver = (range: DateRange): Widget => ({
	...lone,
	queries: {
		main: {
			...(lone.queries["main"] as StoredQuery),
			time: { dimension: "task.createdAt", range },
		},
	},
});

/** The words of the sentence's first line, picks and plain words alike, as a reader reads them. */
const sentence = () =>
	(document.querySelector(".dd-explore-question")?.textContent ?? "")
		.replaceAll(/\s+/gu, " ")
		.trim();

describe("Explore before a question", () => {
	it("asks what the person wants to know, with no actions, and Show and an empty slot", async () => {
		page();
		expect(await screen.findByRole("heading", { name: "What do you want to know?" })).toBeTruthy();
		expect(screen.queryByRole("button", { name: "Start over" })).toBeNull();
		expect(screen.queryByRole("button", { name: "Copy link" })).toBeNull();
		expect(screen.queryByRole("button", { name: "Add to dashboard" })).toBeNull();
		const slot = screen.getByRole("button", { name: "Number: a number" });
		expect(slot.getAttribute("aria-haspopup")).toBe("menu");
		expect(sentence()).toBe("Show a number");
	});

	it("lists every number by source to browse, narrowed by a search, and asks for the one pressed", async () => {
		const { last } = page();
		const browse = await screen.findByRole("region", { name: "Numbers" });
		await within(browse).findByRole("button", { name: /^Revenue/u });
		const columns = () => [...browse.querySelectorAll("h3")].map((h) => h.textContent);
		expect(columns()).toEqual(["Task", "Person", "Invoice"]);
		// What a source holds, under its name, where the model says; nothing where it does not.
		const abouts = [...browse.querySelectorAll(".dd-explore-browse-column")].map(
			(c) => c.querySelector(".dd-explore-about")?.textContent,
		);
		expect(abouts).toEqual(["Work to do, one row for each task.", undefined, undefined]);
		expect(within(browse).getByRole("button", { name: /^Revenue/u }).textContent).toContain("USD");
		const search = within(browse).getByRole("searchbox", { name: "Search numbers" });
		fireEvent.change(search, { target: { value: "rev" } });
		expect(columns()).toEqual(["Invoice"]);
		fireEvent.change(search, { target: { value: "zzz" } });
		expect(browse.textContent).toContain("No number is called that.");
		fireEvent.change(search, { target: { value: "" } });
		fireEvent.click(within(browse).getByRole("button", { name: /^Hours logged/u }));
		expect(last()?.query?.measures.map((m) => m.measure)).toEqual(["task.hours"]);
	});

	it("lists each statistic of a quantity as a number of its own", async () => {
		const wait = (name: string, word: string) => ({
			id: `ticket.${name}`,
			label: `${word} wait`,
			type: "number" as const,
			quantity: { label: "Wait", statistic: word },
		});
		const ticket = {
			name: "ticket",
			label: "Tickets",
			measures: [wait("wait_avg", "Average"), wait("wait_median", "Median")],
			dimensions: [],
			joins: [],
		};
		const client = { ...server().client, meta: () => Promise.resolve({ sources: [ticket] }) };
		const { last } = page(undefined, {}, { client });
		const browse = await screen.findByRole("region", { name: "Numbers" });
		await within(browse).findByRole("button", { name: "Average wait" });
		fireEvent.click(within(browse).getByRole("button", { name: "Median wait" }));
		expect(last()?.query?.measures.map((m) => m.measure)).toEqual(["ticket.wait_median"]);
		// And in the sentence's number menu, the one asked for ticked.
		fireEvent.click(await screen.findByRole("button", { name: "Number: Median wait" }));
		const rows = within(await screen.findByRole("menu")).getAllByRole("menuitemradio");
		expect(rows.map((r) => [r.textContent, r.getAttribute("aria-checked")])).toEqual([
			["Average wait", "false"],
			["Median wait", "true"],
		]);
	});

	it("keeps two sources with one label as two columns, each under its own description", async () => {
		const source = (name: string, description: string, number: string) => ({
			name,
			label: "Work",
			description,
			measures: [{ id: `${name}.count`, label: number, type: "int" as const, aggregate: "count" }],
			dimensions: [],
			joins: [],
		});
		const sources = [
			source("task", "Work to do.", "Tasks"),
			source("shift", "Work done.", "Shifts"),
		];
		const client = { ...server().client, meta: () => Promise.resolve({ sources }) };
		page(undefined, {}, { client });
		const browse = await screen.findByRole("region", { name: "Numbers" });
		await within(browse).findByRole("button", { name: "Tasks" });
		const columns = [...browse.querySelectorAll(".dd-explore-browse-column")].map((c) => [
			c.querySelector(".dd-explore-about")?.textContent,
			...[...c.querySelectorAll("li")].map((li) => li.textContent),
		]);
		expect(columns).toEqual([
			["Work to do.", "Tasks"],
			["Work done.", "Shifts"],
		]);
	});

	it("says there is nothing to ask about where the viewer's listing holds no number", async () => {
		const client = { ...server().client, meta: () => Promise.resolve({ sources: [] }) };
		page(undefined, {}, { client });
		const browse = await screen.findByRole("region", { name: "Numbers" });
		expect(await within(browse).findByText("There are no numbers to ask about here.")).toBeTruthy();
	});

	it("says the numbers could not be loaded, and loads them on Try again", async () => {
		const meta = failingFirst(1, new Error("down"), () => server().client.meta());
		const client = { ...server().client, meta };
		page(undefined, {}, { client });
		const browse = await screen.findByRole("region", { name: "Numbers" });
		const said = await within(browse).findByRole("alert");
		expect(said.textContent).toContain("The numbers could not be loaded.");
		fireEvent.click(within(said).getByRole("button", { name: "Try again" }));
		expect(await within(browse).findByRole("button", { name: /^Revenue/u })).toBeTruthy();
	});

	it("offers the host's charts to start from, and opens the one pressed", async () => {
		const { last } = page(undefined, { starts: [weekly, chart] });
		expect(await screen.findByRole("heading", { name: "Or start from a question" })).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "Tasks by status" }));
		expect(last()?.query?.dimensions?.map((d) => d.member)).toEqual(["task.status"]);
	});

	it("opens a start under the host's name for it, and the title follows the question from then on", async () => {
		const { last } = page(undefined, { starts: [{ ...weekly, title: "Weekly load" }] });
		fireEvent.click(await screen.findByRole("button", { name: "Weekly load" }));
		expect(last()?.title).toBe("Weekly load");
		fireEvent.click(await screen.findByRole("button", { name: "Time: by week" }));
		fireEvent.click(await screen.findByRole("menuitemradio", { name: "By month" }));
		expect(last()?.title).toBe("Tasks per month");
	});

	it("draws no starts without the host's", async () => {
		page();
		await screen.findByRole("region", { name: "Numbers" });
		expect(screen.queryByRole("heading", { name: "Or start from a question" })).toBeNull();
	});
});

describe("Explore with a question", () => {
	it("says one unit of time with no word before it", async () => {
		const today = page(loneOver({ last: 1, unit: "day", includeCurrent: true }));
		await screen.findByRole<HTMLInputElement>("textbox", { name: "Title" });
		expect(sentence()).toMatch(/^Show Tasks in total today\b/u);
		today.unmount();
		page(loneOver({ last: 1, unit: "month", includeCurrent: false }));
		await screen.findByRole<HTMLInputElement>("textbox", { name: "Title" });
		expect(sentence()).toMatch(/^Show Tasks in total last month\b/u);
	});

	it("titles it after the question, says it as a sentence, and offers its actions in order", async () => {
		page(timed);
		const title = await screen.findByRole<HTMLInputElement>("textbox", { name: "Title" });
		expect(title.value).toBe("Tasks by status");
		expect(sentence()).toBe("Show Tasks in total over the last 7 days split by status");
		const actions = [...document.querySelectorAll(".dd-explore-actions button")].map(
			(b) => b.textContent,
		);
		expect(actions).toEqual(["Start over", "Copy link", "Add to dashboard"]);
		const add = screen.getByRole("button", { name: "Add to dashboard" });
		expect(add.className).toContain("dd-primary");
		for (const name of ["Number: Tasks", "Time: in total", "Dates: last 7 days", "Split: status"]) {
			const pick = screen.getByRole("button", { name });
			expect(pick.getAttribute("aria-expanded")).toBe("false");
		}
	});

	it("follows the question again when the title is emptied", async () => {
		const { last } = page(chart);
		const title = await screen.findByRole<HTMLInputElement>("textbox", { name: "Title" });
		fireEvent.change(title, { target: { value: "Mine" } });
		expect(last()?.title).toBe("Mine");
		fireEvent.change(title, { target: { value: "" } });
		expect(last()?.titleSet).toBe(false);
		expect(last()?.title).toBe("Tasks by status");
		// The field stays empty to type another in; left empty, it reads the question's again.
		expect(title.value).toBe("");
		fireEvent.blur(title);
		expect(title.value).toBe("Tasks by status");
	});

	it("takes a title typed from an empty field", async () => {
		const { last } = page(chart);
		const title = await screen.findByRole<HTMLInputElement>("textbox", { name: "Title" });
		fireEvent.change(title, { target: { value: "" } });
		fireEvent.change(title, { target: { value: "O" } });
		expect(title.value).toBe("O");
		expect(last()?.title).toBe("O");
	});

	it("offers only the kinds that fit, then Chart and Table, CSV and Options", async () => {
		const { last } = page(weekly);
		const drawn = await screen.findByRole("group", { name: "Drawn as" });
		const kinds = within(drawn)
			.getAllByRole("button")
			.map((b) => b.textContent);
		expect(kinds.slice(0, 3)).toEqual(["Line", "Area", "Bar"]);
		expect(within(drawn).getByRole("button", { name: "Line" }).getAttribute("aria-pressed")).toBe(
			"true",
		);
		fireEvent.click(within(drawn).getByRole("button", { name: "Area" }));
		expect(last()?.kind).toBe("area");
		expect(screen.getByRole("group", { name: "Shown as" })).toBeTruthy();
		expect(screen.getByRole("button", { name: /CSV/u })).toBeTruthy();
		expect(screen.getByRole("button", { name: "Options" })).toBeTruthy();
	});

	it("shows the answer as a table and goes back to the chart drawn before", async () => {
		const { last } = page(weekly);
		const shown = await screen.findByRole("group", { name: "Shown as" });
		fireEvent.click(
			within(await screen.findByRole("group", { name: "Drawn as" })).getByRole("button", {
				name: "Area",
			}),
		);
		fireEvent.click(within(shown).getByRole("button", { name: "Table" }));
		expect(last()?.kind).toBe("table");
		await waitFor(() => {
			expect(screen.queryByRole("group", { name: "Drawn as" })).toBeNull();
		});
		fireEvent.click(
			within(screen.getByRole("group", { name: "Shown as" })).getByRole("button", {
				name: "Chart",
			}),
		);
		expect(last()?.kind).toBe("area");
	});

	it("draws the first kind that fits, and follows the question again, when the kind drawn stops fitting", async () => {
		const { last } = page(weekly);
		fireEvent.click(
			within(await screen.findByRole("group", { name: "Drawn as" })).getByRole("button", {
				name: "Area",
			}),
		);
		fireEvent.click(screen.getByRole("button", { name: "Time: by week" }));
		fireEvent.click(await screen.findByRole("menuitemradio", { name: "In total" }));
		expect(last()?.kind).toBe("number");
		expect(last()?.kindSet).toBe(false);
	});

	it("offers steps to break it down, each a press away", async () => {
		const { last } = page(lone);
		const foot = await screen.findByRole("group", { name: "Break it down" });
		const steps = within(foot)
			.getAllByRole("button")
			.map((b) => b.textContent);
		// The assignee's name has no list of values in the model, so it is no step here.
		expect(steps).toEqual(["By day", "By status"]);
		fireEvent.click(within(foot).getByRole("button", { name: "By status" }));
		expect(last()?.query?.dimensions?.map((d) => d.member)).toEqual(["task.status"]);
	});
});

describe("Explore on one number", () => {
	it("draws the number alone, with no kinds, no Chart and Table and no CSV, and Options in its foot", async () => {
		page(lone);
		const foot = await screen.findByRole("group", { name: "Break it down" });
		expect(screen.queryByRole("group", { name: "Drawn as" })).toBeNull();
		expect(screen.queryByRole("group", { name: "Shown as" })).toBeNull();
		expect(screen.queryByRole("button", { name: /CSV/u })).toBeNull();
		const options = screen.getByRole("button", { name: "Options" });
		expect(options.closest(".dd-explore-foot")).toBe(foot.closest(".dd-explore-foot"));
	});
});

describe("Explore's answer while the question waits to be asked", () => {
	it("is marked busy, with no CSV to take, until the answer drawn is the question's", async () => {
		page(weekly);
		const csv = await screen.findByRole("button", { name: /CSV/u });
		await waitFor(() => {
			expect(csv).toHaveProperty("disabled", false);
		});
		fireEvent.click(screen.getByRole("button", { name: "Time: by week" }));
		fireEvent.click(await screen.findByRole("menuitemradio", { name: "By month" }));
		// The rows drawn are still the weeks: nothing takes them as the months.
		expect(screen.getByRole("button", { name: /CSV/u })).toHaveProperty("disabled", true);
		expect(document.querySelector(".dd-explore-answer")?.getAttribute("aria-busy")).toBe("true");
		await waitFor(() => {
			expect(screen.getByRole("button", { name: /CSV/u })).toHaveProperty("disabled", false);
		});
	});
});

describe("Explore's answer and the chart that draws it", () => {
	const answerNow = () => document.querySelector(".dd-explore-answer") as HTMLElement;

	it("keeps the chart it was while a changed question waits, so a split's row is never read as the total", async () => {
		page(chart);
		await screen.findByText("bar chart");
		fireEvent.click(screen.getByRole("button", { name: "Split: status" }));
		fireEvent.click(await screen.findByRole("menuitemradio", { name: "Nothing" }));
		// The question is one number now; the answer held is still the split's.
		expect(answerNow().getAttribute("aria-busy")).toBe("true");
		expect(answerNow().dataset["kind"]).toBe("bar");
		expect(screen.getByText("bar chart")).toBeTruthy();
		await waitFor(() => {
			expect(answerNow().getAttribute("aria-busy")).toBe("false");
		});
		expect(answerNow().dataset["kind"]).toBe("number");
		expect(screen.queryByText("bar chart")).toBeNull();
	});

	it("offers no CSV of the answer before, and says no dates, when the question is refused", async () => {
		const base = server().client;
		const queryRun = answeringFirst(1, base, refusal(400, "QUERY_INVALID"));
		page(timed, {}, { client: { ...base, queryRun } });
		await screen.findByText("bar chart");
		const csv = screen.getByRole<HTMLButtonElement>("button", { name: /CSV/u });
		expect(csv.disabled).toBe(false);
		fireEvent.click(screen.getByRole("button", { name: "Split: status" }));
		fireEvent.click(await screen.findByRole("menuitemradio", { name: "Assignee › Name" }));
		await waitFor(() => {
			expect(answerNow().getAttribute("aria-busy")).toBe("false");
		});
		expect(screen.queryByText("bar chart")).toBeNull();
		expect(screen.getByRole<HTMLButtonElement>("button", { name: /CSV/u }).disabled).toBe(true);
		expect(document.querySelector(".dd-explore-narrowed")?.textContent).toBe("\u00A0");
	});
});

describe("Explore on several numbers in total", () => {
	it("draws them as a table, each with its name, with CSV and no Chart to go to; one again is the number", async () => {
		const { last } = page(lone);
		fireEvent.click(await screen.findByRole("button", { name: "Number: Tasks" }));
		fireEvent.click(await screen.findByRole("menuitem", { name: "Add another number" }));
		const adding = await screen.findByRole("menu");
		fireEvent.click(within(adding).getByRole("menuitemradio", { name: /^Hours logged/u }));
		expect(last()?.query?.measures.map((m) => m.measure)).toEqual(["task.count", "task.hours"]);
		expect(last()?.kind).toBe("table");
		expect(await screen.findByRole("button", { name: /CSV/u })).toBeTruthy();
		expect(screen.queryByRole("group", { name: "Shown as" })).toBeNull();
		fireEvent.click(screen.getByRole("button", { name: "Number: Hours logged" }));
		fireEvent.click(await screen.findByRole("menuitem", { name: "Remove" }));
		expect(last()?.kind).toBe("number");
	});

	it("offers no Chart for several numbers a funnel could draw, until a chart of them was drawn", async () => {
		const funnel: Widget = {
			kind: "funnel",
			title: "Opened to done",
			queries: {
				main: {
					kind: "aggregate",
					source: "task",
					measures: [
						{ id: "count", measure: "task.count" },
						{ id: "hours", measure: "task.hours" },
					],
				},
			},
		};
		// A provider that draws funnels: the kind fits two counts in total.
		const renderers = { ...CHARTS, funnel: drawnAs("funnel") };
		const { unmount } = page({ ...funnel, kind: "table" }, {}, { renderers });
		expect(await screen.findByRole("button", { name: /CSV/u })).toBeTruthy();
		expect(screen.queryByRole("group", { name: "Shown as" })).toBeNull();
		unmount();
		// Opened as a funnel, it goes to the table and back.
		const { last } = page(funnel, {}, { renderers });
		fireEvent.click(await screen.findByRole("button", { name: "Table" }));
		expect(last()?.kind).toBe("table");
		fireEvent.click(screen.getByRole("button", { name: "Chart" }));
		expect(last()?.kind).toBe("funnel");
	});

	it("draws a table that becomes one number as the number", async () => {
		const { last } = page(weekly);
		fireEvent.click(await screen.findByRole("button", { name: "Table" }));
		expect(last()?.kind).toBe("table");
		fireEvent.click(screen.getByRole("button", { name: "Time: by week" }));
		fireEvent.click(await screen.findByRole("menuitemradio", { name: "In total" }));
		expect(last()?.kind).toBe("number");
	});
});

describe("Explore's menus, by keyboard", () => {
	/** Opens a pick's menu as a key press would, and the item that took focus. */
	async function opened(name: string) {
		const pick = await screen.findByRole("button", { name });
		pick.focus();
		fireEvent.click(pick);
		await waitFor(() => {
			expect(pick.getAttribute("aria-expanded")).toBe("true");
		});
		const menu = await screen.findByRole("menu");
		return { pick, menu };
	}

	/** Escape closes the menu and gives focus back to its pick. */
	async function escaped(pick: HTMLElement, menu: HTMLElement) {
		fireEvent.keyDown(menu, { key: "Escape" });
		await waitFor(() => {
			expect(screen.queryByRole("menu")).toBeNull();
		});
		await waitFor(() => {
			expect(document.activeElement).toBe(pick);
		});
	}

	it("moves through the number menu with the arrows, marks the current one, and replaces it", async () => {
		const { last } = page(chart);
		const { pick, menu } = await opened("Number: Tasks");
		const current = within(menu).getByRole("menuitemradio", { name: /Tasks/u });
		expect(current.getAttribute("aria-checked")).toBe("true");
		await waitFor(() => {
			expect(document.activeElement).toBe(current);
		});
		fireEvent.keyDown(menu, { key: "ArrowDown" });
		const next = within(menu).getByRole("menuitemradio", { name: /Hours logged/u });
		expect(document.activeElement).toBe(next);
		await escaped(pick, menu);
		const again = await opened("Number: Tasks");
		fireEvent.click(within(again.menu).getByRole("menuitemradio", { name: /Hours logged/u }));
		expect(last()?.query?.measures.map((m) => m.measure)).toEqual(["task.hours"]);
		expect(last()?.query?.dimensions?.map((d) => d.member)).toEqual(["task.status"]);
	});

	it("adds another number, and removes one where there are two", async () => {
		const { last } = page(chart);
		const { menu } = await opened("Number: Tasks");
		fireEvent.click(within(menu).getByRole("menuitem", { name: "Add another number" }));
		const second = await screen.findByRole("menu");
		fireEvent.click(within(second).getByRole("menuitemradio", { name: /Hours logged/u }));
		expect(last()?.query?.measures.map((m) => m.measure)).toEqual(["task.count", "task.hours"]);
		const two = await opened("Number: Hours logged");
		fireEvent.click(within(two.menu).getByRole("menuitem", { name: "Remove" }));
		expect(last()?.query?.measures.map((m) => m.measure)).toEqual(["task.count"]);
	});

	it("names a number being added, and Escape gives focus back to the number it was added from", async () => {
		page(chart);
		const { pick, menu } = await opened("Number: Tasks");
		fireEvent.click(within(menu).getByRole("menuitem", { name: "Add another number" }));
		const second = await screen.findByRole("menu");
		// The empty slot is a button too: it says what it is for, not "Number: " and nothing.
		expect(screen.getByRole("button", { name: "Add another number" })).toBeTruthy();
		fireEvent.keyDown(second, { key: "Escape" });
		await waitFor(() => {
			expect(screen.queryByRole("menu")).toBeNull();
		});
		await waitFor(() => {
			expect(document.activeElement).toBe(pick);
		});
	});

	it("ticks the quick range the question has, however its range was written", async () => {
		// The same ninety days as the quick range, its keys in another order (a host's own JSON).
		const range = JSON.parse('{"unit":"day","includeCurrent":true,"last":90}') as DateRange;
		page(loneOver(range));
		const { menu } = await opened("Dates: last 90 days");
		expect(
			within(menu)
				.getByRole("menuitemradio", { name: "Last 90 days" })
				.getAttribute("aria-checked"),
		).toBe("true");
		expect(
			within(menu)
				.getByRole("menuitemradio", { name: /Custom/u })
				.getAttribute("aria-checked"),
		).toBe("false");
	});

	it("draws no chooser of kinds where fewer than two fit: a host with no chart kit has the list alone", async () => {
		page(chart, {}, { renderers: {} });
		await screen.findByRole("button", { name: "Options" });
		expect(screen.queryByRole("group", { name: "Drawn as" })).toBeNull();
		expect(screen.queryByRole("button", { name: "List" })).toBeNull();
	});

	it("picks a grain from the grain menu", async () => {
		const { last } = page(timed);
		const { pick, menu } = await opened("Time: in total");
		expect(
			within(menu).getByRole("menuitemradio", { name: "In total" }).getAttribute("aria-checked"),
		).toBe("true");
		fireEvent.keyDown(menu, { key: "ArrowDown" });
		expect(document.activeElement?.textContent).toBe("By hour");
		await escaped(pick, menu);
		const again = await opened("Time: in total");
		fireEvent.click(within(again.menu).getByRole("menuitemradio", { name: "By month" }));
		expect(last()?.query?.time?.grain).toBe("month");
	});

	it("picks a quick range, or a range of its own under Custom", async () => {
		const { last } = page(timed);
		const { pick, menu } = await opened("Dates: last 7 days");
		await escaped(pick, menu);
		const again = await opened("Dates: last 7 days");
		fireEvent.click(within(again.menu).getByRole("menuitemradio", { name: "Last 90 days" }));
		expect(last()?.query?.time?.range).toEqual({ last: 90, unit: "day", includeCurrent: true });
		const custom = await opened("Dates: last 90 days");
		fireEvent.click(within(custom.menu).getByRole("menuitemradio", { name: "Custom…" }));
		const editor = await screen.findByRole("dialog", { name: "Dates" });
		// The menu's row went with the menu: focus is in the editor that took its place.
		await waitFor(() => {
			expect(editor.contains(document.activeElement)).toBe(true);
		});
	});

	it("leaves Home and End to the caret in a menu's search field", async () => {
		page(chart);
		await opened("Split: status");
		const search = screen.getByRole("searchbox");
		search.focus();
		fireEvent.keyDown(search, { key: "Home" });
		expect(document.activeElement).toBe(search);
		fireEvent.keyDown(search, { key: "End" });
		expect(document.activeElement).toBe(search);
		fireEvent.keyDown(search, { key: "ArrowDown" });
		expect(document.activeElement).not.toBe(search);
	});

	it("keeps focus on a pick whose number is replaced", async () => {
		const { last } = page(lone);
		const { menu } = await opened("Number: Tasks");
		fireEvent.click(within(menu).getByRole("menuitemradio", { name: /^Hours logged/u }));
		expect(last()?.query?.measures.map((m) => m.measure)).toEqual(["task.hours"]);
		const pick = await screen.findByRole("button", { name: "Number: Hours logged" });
		await waitFor(() => {
			expect(document.activeElement).toBe(pick);
		});
	});

	it("puts one row in the tab order: the chosen one, or the first where none is", async () => {
		page();
		const empty = await opened("Number: a number");
		const reached = (menu: HTMLElement) =>
			within(menu)
				.getAllByRole("menuitemradio")
				.map((r) => r.tabIndex);
		await within(empty.menu).findByRole("menuitemradio", { name: /^Revenue/u });
		expect(reached(empty.menu).filter((t) => t === 0)).toHaveLength(1);
		expect(reached(empty.menu)[0]).toBe(0);
	});

	it("says no field is called that under a search of the fields to split by", async () => {
		page(chart);
		const { menu } = await opened("Split: status");
		fireEvent.change(screen.getByRole("searchbox"), { target: { value: "zzz" } });
		// The search and what it says stand beside the menu, in the popover that holds both.
		const said = menu.closest(".dd-explore-pop")?.textContent;
		expect(said).toContain("No field is called that.");
		expect(said).not.toContain("No number");
		expect(within(menu).queryAllByRole("menuitemradio")).toEqual([]);
	});

	it("does not offer a second split the field the first holds", async () => {
		const { last } = page(chart);
		const { menu } = await opened("Split: status");
		fireEvent.click(within(menu).getByRole("menuitem", { name: "Split by a second field" }));
		const adding = await screen.findByRole("menu");
		expect(within(adding).queryByRole("menuitemradio", { name: "Status" })).toBeNull();
		fireEvent.click(within(adding).getByRole("menuitemradio", { name: "Assignee › Name" }));
		const first = await opened("Split: status");
		expect(within(first.menu).queryByRole("menuitemradio", { name: "Assignee › Name" })).toBeNull();
		expect(last()?.query?.dimensions).toHaveLength(2);
	});

	it("splits by another field, by nothing, and by a second field", async () => {
		const { last } = page(chart);
		const { pick, menu } = await opened("Split: status");
		expect(
			within(menu).getByRole("menuitemradio", { name: "Status" }).getAttribute("aria-checked"),
		).toBe("true");
		await escaped(pick, menu);
		const second = await opened("Split: status");
		fireEvent.click(within(second.menu).getByRole("menuitem", { name: "Split by a second field" }));
		const adding = await screen.findByRole("menu");
		fireEvent.click(within(adding).getByRole("menuitemradio", { name: "Assignee › Name" }));
		expect(last()?.query?.dimensions?.map((d) => d.member)).toEqual([
			"task.status",
			"task.assignee.name",
		]);
		const nothing = await opened("Split: status");
		fireEvent.click(within(nothing.menu).getByRole("menuitemradio", { name: "Nothing" }));
		expect(last()?.query?.dimensions?.map((d) => d.member)).toEqual(["task.assignee.name"]);
	});

	it("moves focus into a field's test once the field is chosen, so the keys go on from there", async () => {
		page(chart);
		fireEvent.click(await screen.findByRole("button", { name: "Add a filter" }));
		const fields = await screen.findByRole("dialog", { name: "Add a filter" });
		const search = within(fields).getByRole("combobox");
		search.focus();
		fireEvent.keyDown(search, { key: "Enter" });
		await within(fields).findByRole("button", { name: "done" });
		// The search went as the field was chosen; focus is in what took its place, not on the page.
		expect(fields.contains(document.activeElement)).toBe(true);
		expect(document.activeElement).not.toBe(document.body);
	});

	it("adds a filter: a field, then its condition", async () => {
		const { last } = page(chart);
		fireEvent.click(await screen.findByRole("button", { name: "Add a filter" }));
		const fields = await screen.findByRole("dialog", { name: "Add a filter" });
		const search = within(fields).getByRole("combobox");
		fireEvent.keyDown(search, { key: "Enter" });
		fireEvent.click(await within(fields).findByRole("button", { name: "done" }));
		fireEvent.click(within(fields).getByRole("button", { name: "Add filter" }));
		expect(last()?.query?.filters).toMatchObject({
			all: [{ member: "task.status", op: "in", values: ["done"] }],
		});
		expect(await screen.findByRole("button", { name: /^Filter: Status/u })).toBeTruthy();
	});
});

describe("Explore's filter line", () => {
	const done = { id: "f1", member: "task.status", op: "in" as const, values: ["done"] };
	const ada = { id: "f2", member: "task.assignee.name", op: "in" as const, values: ["Ada"] };
	const filtered: Widget = {
		...chart,
		queries: { main: { ...chart.queries.main, filters: { id: "filters", all: [done, ada] } } },
	} as Widget;

	it("changes a condition's test where it stands: its place stays, and it is the person's own", async () => {
		const { last } = page(filtered);
		fireEvent.click(await screen.findByRole("button", { name: /^Filter: Status/u }));
		const editor = await screen.findByRole("dialog");
		fireEvent.click(await within(editor).findByRole("button", { name: "open" }));
		fireEvent.click(within(editor).getByRole("button", { name: "Update filter" }));
		expect(last()?.query?.filters).toEqual({
			id: "filters",
			all: [{ ...done, id: "f3", values: ["done", "open"] }, ada],
		});
	});

	it("opens a condition written with equals on is, its value ticked", async () => {
		const equal = { id: "f1", member: "task.status", op: "equals" as const, values: ["done"] };
		const { last } = page({
			...chart,
			queries: { main: { ...chart.queries.main, filters: { id: "filters", all: [equal] } } },
		} as Widget);
		fireEvent.click(await screen.findByRole("button", { name: /^Filter: Status/u }));
		const editor = await screen.findByRole("dialog");
		const value = await within(editor).findByRole("button", { name: "done" });
		expect(value.getAttribute("aria-pressed")).toBe("true");
		fireEvent.click(within(editor).getByRole("button", { name: "open" }));
		fireEvent.click(within(editor).getByRole("button", { name: "Update filter" }));
		expect(last()?.query?.filters).toEqual({
			id: "filters",
			all: [{ id: "f2", member: "task.status", op: "in", values: ["done", "open"] }],
		});
	});

	it("offers Remove on a condition a person can edit, whatever the host locks", async () => {
		const { last } = page(filtered, { builder: { keptLocked: true } });
		fireEvent.click(await screen.findByRole("button", { name: /^Filter: Status/u }));
		const editor = await screen.findByRole("dialog");
		fireEvent.click(await within(editor).findByRole("button", { name: "Remove" }));
		expect(last()?.query?.filters).toEqual({ id: "filters", all: [ada] });
	});

	it("says a condition on a field the viewer's listing does not hold is built in, never its id or value", async () => {
		const secret = { id: "f0", member: "task.tenant", op: "in" as const, values: ["acme-co"] };
		page({
			...chart,
			queries: { main: { ...chart.queries.main, filters: { id: "filters", all: [secret, done] } } },
		} as Widget);
		await screen.findByRole("button", { name: /^Filter: Status/u });
		expect(screen.getByRole("button", { name: "Filter: Built in" })).toBeTruthy();
		const shown = screen.getByRole("region", { name: "Explore" }).textContent;
		expect(shown).not.toContain("task.tenant");
		expect(shown).not.toContain("acme-co");
		expect(document.querySelector(".dd-explore-narrowed")?.textContent).toBe("Status is done");
	});

	it("says each condition whole in the line under the title, not its value alone", async () => {
		page(filtered);
		await screen.findByRole("button", { name: /^Filter: Status/u });
		expect(document.querySelector(".dd-explore-narrowed")?.textContent).toBe(
			"Status is done · Assignee › Name is Ada",
		);
	});
});

describe("Explore opened from a tile", () => {
	it("says where it came from by name, offers Save to tile as the main action, and Add to dashboard as plain", async () => {
		show(server().client, {
			from: { dashboardId: "ops", widgetId: "old", dashboardTitle: "Ops", widgetTitle: "Old" },
		});
		const crumb = await screen.findByText(/the Old tile/u);
		expect(crumb.closest(".dd-explore-crumb")?.textContent).toBe("From Ops · the Old tile");
		const save = await screen.findByRole("button", { name: "Save to tile" });
		expect(save.className).toContain("dd-primary");
		expect(screen.getByRole("button", { name: "Add to dashboard" }).className).not.toContain(
			"dd-primary",
		);
	});

	it("says it came from a dashboard tile where it has no names", async () => {
		show(server().client, { from: { dashboardId: "ops", widgetId: "old" } });
		expect((await screen.findByText("From a dashboard tile")).className).toContain(
			"dd-explore-crumb",
		);
	});

	it("says the same where a name is empty", async () => {
		show(server().client, {
			from: { dashboardId: "ops", widgetId: "old", dashboardTitle: "Ops", widgetTitle: " " },
		});
		expect((await screen.findByText("From a dashboard tile")).className).toContain(
			"dd-explore-crumb",
		);
	});
});

describe("Explore's Options", () => {
	it("draws the host's own controls and Copy JSON under the sections, in the open", async () => {
		page(weekly, {
			builder: { extras: { options: () => <button type="button">Our own</button> } },
		});
		fireEvent.click(await screen.findByRole("button", { name: "Options" }));
		const panel = await screen.findByRole("dialog", { name: "Options" });
		// Every section is folded, and both are there to press all the same.
		const own = within(panel).getByRole("button", { name: "Our own" });
		const json = within(panel).getByRole("button", { name: "Copy as JSON" });
		const description = within(panel).getByRole("button", { name: /^Description/u });
		const after = (a: Element, b: Element) =>
			(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
		expect(after(description, own)).toBe(true);
		expect(after(own, json)).toBe(true);
	});

	it("draws nothing under the sections where the host has no controls and no Copy JSON", async () => {
		page(weekly, { builder: { copyJson: false } });
		fireEvent.click(await screen.findByRole("button", { name: "Options" }));
		const panel = await screen.findByRole("dialog", { name: "Options" });
		expect(within(panel).queryByRole("button", { name: "Copy as JSON" })).toBeNull();
		expect(panel.querySelector(".dd-explore-options-foot")).toBeNull();
	});

	it("opens a panel of the builder's sections in order, and closes on Escape with focus back", async () => {
		page(weekly);
		const button = await screen.findByRole("button", { name: "Options" });
		fireEvent.click(button);
		const panel = await screen.findByRole("dialog", { name: "Options" });
		const sections = [...panel.querySelectorAll(".dd-builder-section h4")].map(
			(h) => h.textContent,
		);
		expect(sections).toEqual(["Dates", "Sort", "Calculations", "How it looks", "Description"]);
		// Each is one line that says what it holds, until it is opened; one is open at a time.
		const toggle = (name: RegExp) => within(panel).getByRole("button", { name });
		expect(toggle(/^Dates/u).textContent).toBe("DatesCreated");
		expect(within(panel).queryByRole("button", { name: "Compare with" })).toBeNull();
		fireEvent.click(toggle(/^Dates/u));
		expect(toggle(/^Dates/u).getAttribute("aria-expanded")).toBe("true");
		expect(within(panel).getByRole("button", { name: "Compare with" })).toBeTruthy();
		fireEvent.click(toggle(/^Description/u));
		expect(toggle(/^Dates/u).getAttribute("aria-expanded")).toBe("false");
		expect(within(panel).getByRole("textbox", { name: "Description" })).toBeTruthy();
		fireEvent.keyDown(panel, { key: "Escape" });
		await waitFor(() => {
			expect(screen.queryByRole("dialog", { name: "Options" })).toBeNull();
		});
		expect(document.activeElement).toBe(button);
	});

	it("closes on a press of the backdrop with focus back, but not on a drag out of the panel", async () => {
		page(weekly);
		const button = await screen.findByRole("button", { name: "Options" });
		fireEvent.click(button);
		const panel = await screen.findByRole("dialog", { name: "Options" });
		const inside = screen.getByRole("heading", { name: "Options" });
		fireEvent.pointerDown(inside);
		fireEvent.click(panel);
		expect(screen.getByRole("dialog", { name: "Options" })).toBe(panel);
		fireEvent.pointerDown(panel);
		fireEvent.click(panel);
		await waitFor(() => {
			expect(screen.queryByRole("dialog", { name: "Options" })).toBeNull();
		});
		expect(document.activeElement).toBe(button);
	});
});
