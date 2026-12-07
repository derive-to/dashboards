import {
	CONTRACT_VERSION,
	type Command,
	type DashboardListResponse,
	type Doc,
	type DraftResponse,
	encodeExplore,
	reduceAll,
	type StoredQuery,
	type Widget,
} from "@derive-to/dashboards-core";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BuilderState } from "../src/builder/base";
import {
	builderState,
	createDashboardsClient,
	Dashboard,
	type DashboardsClient,
	DashboardsError,
	DashboardsProvider,
	Explore,
	type ExploreProps,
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

function show(client: DashboardsClient, props: Partial<ExploreProps> = {}) {
	const opened = vi.fn<(id: string, at: { widgetId: string }) => void>();
	render(
		<DashboardsProvider client={client} locale="en-US">
			<Explore
				state={builderState(chart)}
				onStateChange={() => {}}
				onOpenDashboard={opened}
				{...props}
			/>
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
		expect(s.applied[0]?.map((c) => c.type)).toEqual(["widget.update"]);
		expect(s.doc().widgets["old"]).toMatchObject({ kind: "table", title: "Status" });
		expect(s.doc().widgets["old"]?.queries).toEqual(chart.queries);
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
		// The filter's parts are in its folded section.
		fireEvent.click(await screen.findByRole("button", { name: /^Filters/u }));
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

	it("says what it could not carry from the tile over the preview, and lets it go on Start over", async () => {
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
	const titleField = () => screen.getByRole<HTMLInputElement>("textbox", { name: "Widget title" });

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
		await waitFor(() => {
			expect(titleField().value).toBe("");
		});
	});

	it("keeps what is being built while it is not yet a chart, which the host holds as none", async () => {
		const h = host(chart);
		await waitFor(() => {
			expect(titleField().value).toBe("Tasks by status");
		});
		// Start over, then a title: a state with no question yet, which makes no chart.
		fireEvent.click(screen.getByRole("button", { name: "Start over" }));
		h.again();
		fireEvent.change(titleField(), { target: { value: "Half made" } });
		expect(h.changes.at(-1)).toBeUndefined();
		h.again();
		expect(titleField().value).toBe("Half made");
	});

	it("starts a new question on the host's dates, and again after Start over", () => {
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
		fireEvent.change(titleField(), { target: { value: "New" } });
		expect(states.at(-1)?.startRange).toEqual(ninety);
		fireEvent.click(screen.getByRole("button", { name: "Start over" }));
		expect(states.at(-1)?.startRange).toEqual(ninety);
	});

	it("draws the host's own parts of the builder", async () => {
		const s = server();
		render(
			<DashboardsProvider client={s.client} locale="en-US">
				<Explore chart={chart} builder={{ filters: <p>Region, in the host's words</p> }} />
			</DashboardsProvider>,
		);
		expect(await screen.findByText("Region, in the host's words")).toBeTruthy();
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
