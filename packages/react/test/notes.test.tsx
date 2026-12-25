import {
	CONTRACT_VERSION,
	type DrillCrumb,
	type DrillState,
	type Note,
} from "@derive-to/dashboards-core";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	createDashboardsClient,
	Dashboard,
	type DashboardsClient,
	DashboardsProvider,
	DrillPanel,
	ENGLISH,
} from "../src/index";
import { DashboardNotes } from "../src/notes";
import { notePlaceOf, PointNote } from "../src/notes/PointNote";
import { TileNotes } from "../src/notes/TileNotes";
import { OwnCache } from "../src/own-cache";
import { fakeClient, receipt } from "./fake";

// Notes are written where they are read: a tile's own note under it, a point's in its drill.
// One read a dashboard; a write shows at once and only its place is put back on failure; a note
// someone else saved since is never overwritten unseen.

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

const note = (text: string, more: Partial<Note> = {}): Note => ({
	id: `n-${text}`,
	dashboardId: "d",
	widgetId: "w",
	at: { tile: true },
	text,
	author: { id: "u1", kind: "user" },
	updatedAt: "2026-11-20T00:00:00.000Z",
	...more,
});

/** A promise and the hand that settles it, to see what shows before the server answers. */
function later<T>() {
	const hands: { settle?: (value: T) => void; fail?: (error: unknown) => void } = {};
	const promise = new Promise<T>((resolve, reject) => {
		hands.settle = resolve;
		hands.fail = reject;
	});
	return {
		promise,
		settle: (value: T) => hands.settle?.(value),
		fail: (error: unknown) => hands.fail?.(error),
	};
}

function draw(
	notes: Partial<DashboardsClient>,
	widgets: readonly string[] = ["w"],
	spans = false,
	range?: { from: string; to: string },
) {
	const client = { ...fakeClient([]), ...notes };
	render(
		<DashboardsProvider client={client} locale="en-US" notes>
			<DashboardNotes dashboardId="d">
				{widgets.map((id) => (
					<section className="dd-tile" key={id}>
						{range === undefined ? (
							<TileNotes widgetId={id} timeZone="UTC" spans={spans} />
						) : (
							<TileNotes widgetId={id} timeZone="America/New_York" spans={spans} range={range} />
						)}
					</section>
				))}
			</DashboardNotes>
		</DashboardsProvider>,
	);
	return client;
}

const saveKeys = { key: "Enter", metaKey: true };

/** A dashboard read that waits on `held` for dashboard `id`, and reads any other at once. */
const heldFor =
	<Read,>(id: string, held: Promise<Read>, read: (id: string) => Promise<Read>) =>
	(asked: string) =>
		asked === id ? held : read(asked);

describe("a dashboard's notes", () => {
	it("are read once the board has its document, never beside the document's own read", async () => {
		const base = fakeClient([]);
		const document = later<Awaited<ReturnType<DashboardsClient["getDashboard"]>>>();
		const listNotes = vi.fn<() => Promise<{ notes: Note[] }>>(() => Promise.resolve({ notes: [] }));
		const client = { ...base, getDashboard: () => document.promise, listNotes };
		render(
			<DashboardsProvider client={client} locale="en-US" notes>
				<Dashboard id="d" />
			</DashboardsProvider>,
		);
		await new Promise((resolve) => {
			setTimeout(resolve, 30);
		});
		expect(listNotes).not.toHaveBeenCalled();
		document.settle(await base.getDashboard("d"));
		await waitFor(() => {
			expect(listNotes).toHaveBeenCalledTimes(1);
		});
	});

	it("of another dashboard wait for that dashboard's own document", async () => {
		const base = fakeClient([]);
		const second = later<Awaited<ReturnType<DashboardsClient["getDashboard"]>>>();
		const listNotes = vi.fn<(id: string) => Promise<{ notes: Note[] }>>(() =>
			Promise.resolve({ notes: [] }),
		);
		const getDashboard = heldFor("b", second.promise, (id) => base.getDashboard(id));
		const client = { ...base, getDashboard, listNotes };
		const page = (id: string) => (
			<DashboardsProvider client={client} locale="en-US" notes>
				<Dashboard id={id} />
			</DashboardsProvider>
		);
		const { rerender } = render(page("a"));
		await waitFor(() => {
			expect(listNotes).toHaveBeenCalledWith("a");
		});
		rerender(page("b"));
		await new Promise((resolve) => {
			setTimeout(resolve, 30);
		});
		expect(listNotes).not.toHaveBeenCalledWith("b");
		second.settle(await base.getDashboard("b"));
		await waitFor(() => {
			expect(listNotes).toHaveBeenCalledWith("b");
		});
	});

	it("are read again on a refresh, as its tiles are; the dashboard is not (a newer one is read when a tile says so)", async () => {
		const base = fakeClient([]);
		const getDashboard = vi.fn<DashboardsClient["getDashboard"]>((id) => base.getDashboard(id));
		const listNotes = vi.fn<() => Promise<{ notes: Note[] }>>(() => Promise.resolve({ notes: [] }));
		const client = { ...base, getDashboard, listNotes };
		const page = (refreshKey: number) => (
			<DashboardsProvider client={client} locale="en-US" notes>
				<Dashboard id="d" refreshKey={refreshKey} />
			</DashboardsProvider>
		);
		const { rerender } = render(page(0));
		await waitFor(() => {
			expect(listNotes).toHaveBeenCalledTimes(1);
		});
		const reads = getDashboard.mock.calls.length;
		rerender(page(1));
		await waitFor(() => {
			expect(listNotes).toHaveBeenCalledTimes(2);
		});
		expect(getDashboard.mock.calls.length).toBe(reads);
	});
});

describe("a tile's notes", () => {
	it("are read once for the whole dashboard, and an agent's note says so", async () => {
		const listNotes = vi.fn<NonNullable<DashboardsClient["listNotes"]>>(() =>
			Promise.resolve({
				notes: [note("Q4 target changed", { author: { id: "bot", kind: "agent" } })],
			}),
		);
		draw({ listNotes }, ["w", "other"]);
		expect(await screen.findByText("Q4 target changed")).toBeTruthy();
		expect(screen.getByText("Agent")).toBeTruthy();
		expect(listNotes).toHaveBeenCalledTimes(1);
	});

	it("are not read again when the host's context changes, as a filter pick does", async () => {
		const listNotes = vi.fn<NonNullable<DashboardsClient["listNotes"]>>(() =>
			Promise.resolve({ notes: [note("Kept across picks")] }),
		);
		const client = { ...fakeClient([]), listNotes };
		const page = (status: string) => (
			<DashboardsProvider client={client} locale="en-US" notes context={{ status }}>
				<DashboardNotes dashboardId="d">
					<section className="dd-tile">
						<TileNotes widgetId="w" timeZone="UTC" spans={false} />
					</section>
				</DashboardNotes>
			</DashboardsProvider>
		);
		const { rerender } = render(page("open"));
		expect(await screen.findByText("Kept across picks")).toBeTruthy();
		rerender(page("done"));
		expect(screen.getByText("Kept across picks")).toBeTruthy();
		expect(listNotes).toHaveBeenCalledTimes(1);
	});

	it("can be read but not written by a client without saveNote", async () => {
		draw({ listNotes: () => Promise.resolve({ notes: [note("Read only")] }) });
		expect(await screen.findByText("Read only")).toBeTruthy();
		expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
		expect(screen.queryByRole("button", { name: "Add note" })).toBeNull();
	});

	it("lists a span's note with its dates", async () => {
		const range = note("Migration", {
			at: { range: { from: "2026-11-02T00:00:00Z", to: "2026-11-05T00:00:00Z" } },
		});
		draw({ listNotes: () => Promise.resolve({ notes: [range] }) });
		expect(await screen.findByText("Migration")).toBeTruthy();
		expect(screen.getByText(/Nov 2 to Nov 4/u)).toBeTruthy();
	});

	it("picks a span: says when its days are out of order, and opens a span's own note to change", async () => {
		const range = note("Migration", { at: { range: { from: "2026-11-02", to: "2026-11-05" } } });
		draw(
			{
				listNotes: () => Promise.resolve({ notes: [range] }),
				saveNote: vi.fn<NonNullable<DashboardsClient["saveNote"]>>(),
			},
			["w"],
			true,
		);
		fireEvent.click(await screen.findByRole("button", { name: "Note a span" }));
		const from = screen.getByLabelText(ENGLISH.noteSpanFrom);
		const to = screen.getByLabelText(ENGLISH.noteSpanTo);
		fireEvent.change(from, { target: { value: "2026-11-04" } });
		fireEvent.change(to, { target: { value: "2026-11-02" } });
		expect(screen.getByRole("alert").textContent).toBe(ENGLISH.noteSpanOrder);
		fireEvent.change(from, { target: { value: "2026-11-02" } });
		fireEvent.change(to, { target: { value: "2026-11-04" } });
		expect(screen.getByDisplayValue("Migration")).toBeTruthy();
	});

	it("starts a span on the days the tile reads, in its time zone, the note box focused; its words kept as the days change", async () => {
		draw(
			{
				listNotes: () => Promise.resolve({ notes: [] }),
				saveNote: vi.fn<NonNullable<DashboardsClient["saveNote"]>>(),
			},
			["w"],
			true,
			{ from: "2026-11-01T04:00:00Z", to: "2026-11-08T05:00:00Z" },
		);
		fireEvent.click(await screen.findByRole("button", { name: "Note a span" }));
		const from = screen.getByLabelText<HTMLInputElement>(ENGLISH.noteSpanFrom);
		const to = screen.getByLabelText<HTMLInputElement>(ENGLISH.noteSpanTo);
		expect([from.value, to.value]).toEqual(["2026-11-01", "2026-11-07"]);
		const box = screen.getByRole("textbox", { name: "Write a note" });
		expect(document.activeElement).toBe(box);
		fireEvent.change(box, { target: { value: "Launch week" } });
		fireEvent.change(to, { target: { value: "2026-11-05" } });
		expect(screen.getByDisplayValue("Launch week")).toBeTruthy();
	});

	it("asks for the first day first when the tile reads no span", async () => {
		draw(
			{
				listNotes: () => Promise.resolve({ notes: [] }),
				saveNote: vi.fn<NonNullable<DashboardsClient["saveNote"]>>(),
			},
			["w"],
			true,
		);
		fireEvent.click(await screen.findByRole("button", { name: "Note a span" }));
		expect(document.activeElement).toBe(screen.getByLabelText(ENGLISH.noteSpanFrom));
	});

	it("adds a note: Cmd+Enter saves, and it shows before the server answers", async () => {
		const answer = later<{ note: Note }>();
		const saveNote = vi.fn<NonNullable<DashboardsClient["saveNote"]>>(() => answer.promise);
		draw({ listNotes: () => Promise.resolve({ notes: [] }), saveNote });
		fireEvent.click(await screen.findByRole("button", { name: "Add note" }));
		const box = screen.getByRole("textbox", { name: "Write a note" });
		fireEvent.change(box, { target: { value: "First line\nsecond line" } });
		fireEvent.keyDown(box, { key: "Enter" });
		expect(saveNote).not.toHaveBeenCalled();
		fireEvent.keyDown(box, saveKeys);
		await waitFor(() => {
			expect(screen.getByText(/First line/u)).toBeTruthy();
		});
		expect(saveNote).toHaveBeenCalledWith("d", {
			widgetId: "w",
			at: { tile: true },
			text: "First line\nsecond line",
			// The writer saw no note there: a note written meanwhile is never replaced unseen.
			expectedUpdatedAt: null,
		});
		await act(async () => {
			answer.settle({ note: note("First line\nsecond line") });
			await answer.promise;
		});
		expect(screen.getByRole("button", { name: "Edit" })).toBeTruthy();
	});

	it("Escape stops writing without saving", async () => {
		const saveNote = vi.fn<NonNullable<DashboardsClient["saveNote"]>>();
		draw({ listNotes: () => Promise.resolve({ notes: [note("Kept")] }), saveNote });
		fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
		const box = screen.getByRole("textbox");
		fireEvent.change(box, { target: { value: "Changed" } });
		fireEvent.keyDown(box, { key: "Escape" });
		expect(saveNote).not.toHaveBeenCalled();
		expect(screen.getByText("Kept")).toBeTruthy();
		// Focus is back on what the box opened from, never lost to the page.
		expect(document.activeElement).toBe(screen.getByRole("button", { name: "Edit" }));
	});

	it("puts focus back on Add note when Escape closes a new note's box", async () => {
		draw({
			listNotes: () => Promise.resolve({ notes: [] }),
			saveNote: vi.fn<NonNullable<DashboardsClient["saveNote"]>>(),
		});
		fireEvent.click(await screen.findByRole("button", { name: "Add note" }));
		fireEvent.keyDown(screen.getByRole("textbox"), { key: "Escape" });
		expect(document.activeElement).toBe(screen.getByRole("button", { name: "Add note" }));
	});

	it("puts the note back and says so when the save fails", async () => {
		const answer = later<{ note: Note }>();
		draw({
			listNotes: () => Promise.resolve({ notes: [note("Before")] }),
			saveNote: () => answer.promise,
		});
		fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
		fireEvent.change(screen.getByRole("textbox"), { target: { value: "After" } });
		fireEvent.click(screen.getByRole("button", { name: "Save" }));
		await act(async () => {
			answer.fail(new Error("down"));
			await answer.promise.catch((error: unknown) => error);
		});
		expect(await screen.findByRole("alert")).toBeTruthy();
		// The box keeps what was written, to try again; the note under it is what it was.
		expect(screen.getByRole<HTMLTextAreaElement>("textbox").value).toBe("After");
	});

	it("shows someone else's newer note and saves over it only when asked", async () => {
		const theirs = note("Theirs", { updatedAt: "2026-11-21T00:00:00.000Z" });
		const saveNote = vi
			.fn<NonNullable<DashboardsClient["saveNote"]>>()
			.mockResolvedValueOnce({ conflict: theirs })
			.mockResolvedValueOnce({ note: note("Mine") });
		draw({ listNotes: () => Promise.resolve({ notes: [note("Mine before")] }), saveNote });
		fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
		fireEvent.change(screen.getByRole("textbox"), { target: { value: "Mine" } });
		fireEvent.click(screen.getByRole("button", { name: "Save" }));
		expect(await screen.findByText(/Someone else changed this note/u)).toBeTruthy();
		expect(screen.getByText("Theirs")).toBeTruthy();
		expect(saveNote.mock.calls[0]?.[1]).toMatchObject({
			expectedUpdatedAt: "2026-11-20T00:00:00.000Z",
		});
		fireEvent.click(screen.getByRole("button", { name: "Save mine" }));
		await waitFor(() => {
			expect(saveNote).toHaveBeenCalledTimes(2);
		});
		expect(saveNote.mock.calls[1]?.[1]).toMatchObject({
			text: "Mine",
			expectedUpdatedAt: "2026-11-21T00:00:00.000Z",
		});
		expect(await screen.findByText("Mine")).toBeTruthy();
	});

	it("keeps the writer's box in a conflict while they rewrite it from empty", async () => {
		const theirs = note("Theirs", { updatedAt: "2026-11-21T00:00:00.000Z" });
		const saveNote = vi
			.fn<NonNullable<DashboardsClient["saveNote"]>>()
			.mockResolvedValueOnce({ conflict: theirs });
		draw({ listNotes: () => Promise.resolve({ notes: [note("Mine before")] }), saveNote });
		fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
		fireEvent.change(screen.getByRole("textbox"), { target: { value: "Mine" } });
		fireEvent.click(screen.getByRole("button", { name: "Save" }));
		const box = await screen.findByRole("textbox", { name: "Your note" });
		fireEvent.change(box, { target: { value: "" } });
		expect(screen.getByRole("textbox", { name: "Your note" })).toBeTruthy();
		expect(screen.getByRole("button", { name: "Save mine" })).toHaveProperty("disabled", true);
	});

	it("deletes a note after asking once", async () => {
		const deleteNote = vi.fn<NonNullable<DashboardsClient["deleteNote"]>>(() =>
			Promise.resolve({ removed: note("Gone") }),
		);
		draw({
			listNotes: () => Promise.resolve({ notes: [note("Gone")] }),
			saveNote: vi.fn<NonNullable<DashboardsClient["saveNote"]>>(),
			deleteNote,
		});
		fireEvent.click(await screen.findByRole("button", { name: "Delete" }));
		fireEvent.click(screen.getByRole("button", { name: "Delete note?" }));
		await waitFor(() => {
			expect(screen.queryByText("Gone")).toBeNull();
		});
		// Only the note the writer saw is taken away: a newer one is a conflict.
		expect(deleteNote).toHaveBeenCalledWith("d", {
			widgetId: "w",
			at: { tile: true },
			expectedUpdatedAt: note("Gone").updatedAt,
		});
	});
});

/** The host keeps the drill's state; these tests change none. */
const keep = () => {
	// Nothing to keep.
};

describe("a drill's point note", () => {
	const state: DrillState = {
		origin: { kind: "dashboard", dashboardId: "d", widgetId: "w", picks: {} },
		execution: "e",
		path: ["s"],
		view: { by: "items" },
	};
	const week: DrillCrumb = { label: "Week", value: "2026-11-09", kind: "time", grain: "week" };

	it("is at the clicked bucket, by its grain and label", () => {
		expect(notePlaceOf(state, [week])).toEqual({
			widgetId: "w",
			at: { point: { grain: "week", bucket: "2026-11-09" } },
		});
	});

	it("names a day by its date in the chart's zone, as the chart marks it, and an hour by its instant", () => {
		const calendar = {
			timezone: "America/Chicago",
			weekStart: 1,
			fiscalYearStartMonth: 1,
		} as const;
		const at = "2026-10-18T05:00:00.000000Z";
		const crumb = (grain: "day" | "hour"): DrillCrumb => ({
			label: "",
			value: at,
			kind: "time",
			grain,
		});
		expect(notePlaceOf(state, [crumb("day")], calendar)?.at).toEqual({
			point: { grain: "day", bucket: "2026-10-18" },
		});
		expect(notePlaceOf(state, [crumb("hour")], calendar)?.at).toEqual({
			point: { grain: "hour", bucket: at },
		});
	});

	it("finds the bucket among a split point's parts", () => {
		const split: DrillCrumb = {
			label: "",
			value: null,
			parts: [{ label: "Team", value: "Core", kind: "group" }, week],
		};
		expect(notePlaceOf(state, [split])?.at).toEqual({
			point: { grain: "week", bucket: "2026-11-09" },
		});
	});

	it("is under the point's value when the drill opens, to read and edit in place", async () => {
		const int = (v: number) => ({ t: "int", v: String(v) }) as const;
		const client: DashboardsClient = {
			...fakeClient([]),
			listNotes: () =>
				Promise.resolve({
					notes: [note("Launch week", { at: { point: { grain: "week", bucket: "2026-11-09" } } })],
				}),
			saveNote: vi.fn<NonNullable<DashboardsClient["saveNote"]>>(),
			drill: (body) =>
				Promise.resolve({
					state: body.state,
					path: [week],
					summary: {
						value: int(10),
						semantics: "rows",
						can: {
							breakdown: { ok: false, code: "NO_FIELDS", reason: "None." },
							trend: { ok: false, code: "NO_FIELDS", reason: "None." },
							items: { ok: false, code: "NO_FIELDS", reason: "None." },
							explanation: { ok: false, code: "NOT_FORMULA", reason: "Not a formula." },
						},
						offered: [],
						receipt,
					},
					view: {
						by: "breakdown",
						member: "task.team.name",
						offered: [],
						drill: { answer: "team" },
						answer: {
							columns: [
								{ id: "d1", role: "dimension", label: "Team", type: "string" },
								{ id: "m1", role: "measure", label: "Tasks", type: "int" },
							],
							rows: [["Core", int(10)]],
							status: "complete",
							receipt,
						},
					},
				} as never),
		};
		render(
			<DashboardsProvider client={client} locale="en-US" notes>
				<DashboardNotes dashboardId="d">
					<DrillPanel state={state} onStateChange={keep} title="Tasks" />
				</DashboardNotes>
			</DashboardsProvider>,
		);
		const text = await screen.findByText("Launch week");
		expect(text.closest(".dd-drill-subject")).toBeTruthy();
		expect(screen.getByRole("button", { name: "Edit" })).toBeTruthy();
	});

	it("shows a note saved from under a cache of its own, as a dashboard's drill has", async () => {
		const client: DashboardsClient = {
			...fakeClient([]),
			listNotes: () => Promise.resolve({ notes: [] }),
			saveNote: (dashboardId, body) =>
				Promise.resolve({ note: { ...note(body.text), ...body, dashboardId } }),
		};
		const deep = { ...state, path: ["s"] };
		render(
			<DashboardsProvider client={client} locale="en-US" notes>
				<DashboardNotes dashboardId="d">
					<OwnCache>
						<PointNote state={deep} path={[week]} calendar={undefined} />
					</OwnCache>
				</DashboardNotes>
			</DashboardsProvider>,
		);
		fireEvent.click(await screen.findByRole("button", { name: "Add note" }));
		fireEvent.change(screen.getByRole("textbox"), { target: { value: "Rain" } });
		fireEvent.click(screen.getByRole("button", { name: "Save" }));
		expect(await screen.findByText("Rain")).toBeTruthy();
		expect(await screen.findByRole("button", { name: "Edit" })).toBeTruthy();
	});

	it("has none for a period before's mark, a deeper step, or a free query", () => {
		expect(notePlaceOf(state, [{ ...week, previous: true }])).toBeUndefined();
		expect(notePlaceOf({ ...state, path: ["s", "t"] }, [week, week])).toBeUndefined();
		const query = { ...state, origin: { kind: "query", query: {} } } as unknown as DrillState;
		expect(notePlaceOf(query, [week])).toBeUndefined();
	});
});

describe("the client's note writes", () => {
	const own = (status: number, body: unknown) =>
		new Response(JSON.stringify(body), {
			status,
			headers: { "content-type": "application/json", "dd-contract": CONTRACT_VERSION },
		});

	it("answers a conflict with the note as it is now", async () => {
		const now = note("Now", { at: { point: { grain: "day", bucket: "2026-11-09" } } });
		const fetch = vi
			.fn<typeof globalThis.fetch>()
			.mockResolvedValueOnce(own(409, { error: { code: "NOTE_CONFLICT", message: "Changed." } }))
			.mockResolvedValueOnce(own(200, { notes: [note("Other"), now] }));
		const client = createDashboardsClient({ fetch });
		const saved = await client.saveNote?.("d", {
			widgetId: "w",
			at: { point: { grain: "day", bucket: "2026-11-09" } },
			text: "Mine",
			expectedUpdatedAt: "2026-11-01T00:00:00.000Z",
		});
		expect(saved).toEqual({ conflict: now });
		expect(fetch.mock.calls.map(([url]) => url)).toEqual([
			"/api/dashboards/notes/save",
			"/api/dashboards/notes/list",
		]);
	});

	it("deletes over /notes/delete and answers what was removed", async () => {
		let body: unknown;
		const client = createDashboardsClient({
			fetch: async (_input, init) => {
				body = await new Response(init?.body).json();
				return own(200, { removed: null });
			},
		});
		expect(await client.deleteNote?.("d", { widgetId: "w", at: { tile: true } })).toEqual({
			removed: null,
		});
		expect(body).toEqual({ dashboardId: "d", widgetId: "w", at: { tile: true } });
	});
});
