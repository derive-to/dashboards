import { type CommandBody, type Doc, defineKind, reduceAll } from "@derive-to/dashboards-core";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { Dashboard, DashboardsError, DashboardsProvider, kindView } from "../src/index";
import { doc } from "./fake";
import { draftClient } from "./fake-draft";

afterEach(cleanup);

// What a person does to tiles and rows without a pointer, each one step of the draft; and a
// draft that closed, or that cannot be read, which loses nothing it holds.

const ID = "default:acme";

const note = defineKind("note", {
	label: "Note",
	options: z.object({ body: z.string() }),
	queries: {},
	start: () => ({ options: { body: "New" }, size: { w: 12, h: 2 } }),
});
const noteView = kindView(note, { Tile: ({ options }) => <p>{options.body}</p> });

const tile = (title: string) => ({ kind: "note", title, queries: {}, display: { body: title } });
const start: Doc = {
	...doc,
	controls: [],
	widgets: { a: tile("A"), b: tile("B"), c: tile("C"), d: tile("D") },
	tabs: [
		{
			id: "main",
			title: "Main",
			layout: [
				{ widget: "a", x: 0, y: 0, w: 6, h: 3 },
				{ widget: "b", x: 6, y: 0, w: 6, h: 3 },
				{ widget: "c", x: 0, y: 3, w: 4, h: 3 },
				{ widget: "d", x: 4, y: 3, w: 8, h: 3 },
			],
		},
		{ id: "more", title: "More", layout: [] },
	],
};

function page(fake = draftClient(start), onCopied?: (id: string) => void) {
	render(
		<DashboardsProvider client={fake.client} kinds={[noteView]} locale="en-US">
			<Dashboard id={ID} startEditing {...(onCopied === undefined ? {} : { onCopied })} />
		</DashboardsProvider>,
	);
	return fake;
}

/** The dashboard as every step so far leaves it. */
const after = (applied: readonly CommandBody[][]): Doc => {
	const outcome = reduceAll(start, applied.flat());
	if (!outcome.ok) throw new Error(outcome.issue.message);
	return outcome.doc;
};
const layoutOf = (of: Doc, tab = 0) =>
	Object.fromEntries(
		(of.tabs[tab]?.layout ?? []).map(({ widget, x, y, w }) => [widget, [x, y, w]] as const),
	);

async function pick(title: string, item: string | RegExp, role = "menuitem") {
	fireEvent.click(await screen.findByRole("button", { name: `Arrange ${title}` }));
	fireEvent.click(await screen.findByRole(role, { name: item }));
}
const steps = async (fake: { applied: CommandBody[][] }, count: number) => {
	await waitFor(() => {
		expect(fake.applied).toHaveLength(count);
	});
	return after(fake.applied);
};

describe("a tile's menu", () => {
	it("counts a step pressed while the one before it is still being saved", async () => {
		const fake = draftClient(start);
		const gate: { open: () => void } = { open: () => {} };
		const held = new Promise<void>((resolve) => {
			gate.open = resolve;
		});
		page({
			...fake,
			client: {
				...fake.client,
				applyDraft: async (request) => {
					await held;
					return fake.client.applyDraft(request);
				},
			},
		});
		await pick("A", "Duplicate");
		await pick("B", "Duplicate");
		fireEvent.click(screen.getByRole("button", { name: "Remove C" }));
		fireEvent.click(screen.getByRole("button", { name: "Remove C" }));
		expect(fake.applied).toHaveLength(0);
		gate.open();
		const now = await steps(fake, 3);
		expect(Object.values(now.widgets).map(({ title }) => title)).toEqual(["A", "B", "D", "A", "B"]);
		expect(Object.keys(layoutOf(now))).toHaveLength(5);
	});

	it("sets a width, and shares a row out evenly again", async () => {
		const fake = page();
		await pick("A", "A quarter", "menuitemradio");
		expect(layoutOf(await steps(fake, 1))["a"]?.[2]).toBe(3);
		await pick("B", "Same widths in this row");
		const { a, b } = layoutOf(await steps(fake, 2));
		expect([a?.[2], b?.[2]]).toEqual([6, 6]);
	});

	it("stacks it under the one beside it, moves its row, and moves it to a tab", async () => {
		const fake = page();
		await pick("B", "Stack left");
		const stacked = layoutOf(await steps(fake, 1));
		expect(stacked["b"]?.[0]).toBe(stacked["a"]?.[0]);
		expect(stacked["b"]?.[1]).toBeGreaterThan(Number(stacked["a"]?.[1]));
		await pick("D", "Move up");
		const moved = layoutOf(await steps(fake, 2));
		// The two of its row, now between the one it passed and the one above that.
		expect([moved["c"]?.[1], moved["d"]?.[1]]).toEqual([3, 3]);
		await pick("D", "Move to More");
		const now = await steps(fake, 3);
		expect(Object.keys(layoutOf(now, 1))).toEqual(["d"]);
		// Its button went with it: a keyboard goes on from the tile that is next.
		await waitFor(() => {
			expect(document.activeElement?.getAttribute("aria-label")).toBe("Edit B");
		});
	});

	it("copies it in one step, and offers no step that would change nothing", async () => {
		const fake = page();
		await pick("A", "Duplicate");
		expect(Object.keys((await steps(fake, 1)).widgets)).toHaveLength(5);
		fireEvent.click(await screen.findByRole("button", { name: "Arrange B" }));
		const up = await screen.findByRole("menuitem", { name: "Move up" });
		expect(up.getAttribute("aria-disabled")).toBe("true");
	});
});

describe("tiles picked together", () => {
	it("are taken away as one step", async () => {
		const fake = page();
		await pick("A", "Select");
		await pick("C", "Select");
		const bar = await screen.findByRole("toolbar", { name: "2 selected" });
		fireEvent.click(within(bar).getByRole("button", { name: "Remove" }));
		expect(Object.keys((await steps(fake, 1)).widgets)).toEqual(["b", "d"]);
		await waitFor(() => {
			expect(screen.queryByRole("toolbar", { name: /selected/u })).toBeNull();
		});
	});
});

describe("a row's grip", () => {
	it("moves the whole row by the arrow keys", async () => {
		const fake = page();
		fireEvent.keyDown(await screen.findByRole("button", { name: "Move row 2" }), {
			key: "ArrowUp",
		});
		const { a, b, c, d } = layoutOf(await steps(fake, 1));
		expect([c?.[1], d?.[1]]).toEqual([0, 0]);
		expect([a?.[1], b?.[1]]).toEqual([3, 3]);
	});
});

describe("the menu for the whole dashboard", () => {
	it("arranges the tab in columns", async () => {
		const fake = page();
		fireEvent.click(await screen.findByRole("button", { name: "More" }));
		fireEvent.click(await screen.findByRole("menuitem", { name: "Arrange in 2 columns" }));
		const now = layoutOf(await steps(fake, 1));
		expect(Object.values(now).map(([, , w]) => w)).toEqual([6, 6, 6, 6]);
	});
});

describe("adding a component", () => {
	it("adds it at the width picked", async () => {
		const fake = page();
		fireEvent.click(await screen.findByRole("button", { name: /Add widget/u }));
		const panel = await screen.findByRole("complementary", { name: /Add widget/u });
		fireEvent.click(within(panel).getByRole("radio", { name: "A third" }));
		fireEvent.click(within(panel).getByRole("button", { name: "Note" }));
		const now = await steps(fake, 1);
		const made = Object.keys(now.widgets).find((id) => !(id in start.widgets));
		expect(layoutOf(now)[String(made)]?.[2]).toBe(4);
	});
});

const gone = () =>
	new DashboardsError(409, { code: "DRAFT_CLOSED", message: "This draft was closed." });

describe("a draft closed in another window", () => {
	it("keeps the edit made on it, and makes it on a new draft when asked", async () => {
		const fake = draftClient(start);
		type Client = typeof fake.client;
		const apply = vi
			.fn<Client["applyDraft"]>((...a) => fake.client.applyDraft(...a))
			.mockRejectedValueOnce(gone());
		const started = vi.fn<Client["startDraft"]>((...a) => fake.client.startDraft(...a));
		page({ ...fake, client: { ...fake.client, applyDraft: apply, startDraft: started } });
		await pick("A", "Duplicate");
		const status = await screen.findByText(/closed in another window/u);
		expect(status).toBeTruthy();
		const before = started.mock.calls.length;
		fireEvent.click(
			await screen.findByRole("button", { name: /Start a new draft|Try again|Retry/u }),
		);
		expect(Object.keys((await steps(fake, 1)).widgets)).toHaveLength(5);
		expect(started.mock.calls.length).toBeGreaterThan(before);
	});
});

describe("a draft that cannot be read", () => {
	it("names its steps, and copies them to a new dashboard", async () => {
		const fake = draftClient(start);
		const made = draftClient(start);
		const copied = vi.fn<(id: string) => void>();
		const unreadable = () =>
			Promise.reject(
				new DashboardsError(409, {
					code: "DRAFT_UNREADABLE",
					message: "This draft cannot be opened.",
				}),
			);
		const kept: CommandBody[] = [{ type: "widget.remove", id: "a" }];
		const copy = await made.client.startDraft(ID);
		page(
			{
				...fake,
				client: {
					...fake.client,
					startDraft: unreadable,
					draftSteps: () =>
						Promise.resolve({ steps: [{ commands: kept }], draft: { generation: 1, revision: 1 } }),
					newDashboard: () => Promise.resolve(copy),
					applyDraft: (...a) => made.client.applyDraft(...a),
				},
			},
			copied,
		);
		const panel = await screen.findByRole("complementary", { name: /cannot be opened/u });
		await waitFor(() => {
			expect(within(panel).getAllByRole("listitem")).toHaveLength(1);
		});
		fireEvent.click(within(panel).getByRole("button", { name: "Copy to a new dashboard" }));
		await waitFor(() => {
			expect(made.applied).toMatchObject([[{ type: "widget.remove", id: "a" }]]);
		});
		fireEvent.click(await within(panel).findByRole("button", { name: /Open/u }));
		expect(copied).toHaveBeenCalledWith(ID);
	});
});

describe("a kind of the host's own given as a renderer", () => {
	it("is still drawn, and said once to be an old form", async () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {
			// Read below, not printed.
		});
		const { client } = draftClient(start);
		const draw = () => <p>Drawn the old way</p>;
		const renderers = { note: draw, line: draw };
		const board = (
			<DashboardsProvider client={client} renderers={renderers} locale="en-US">
				<Dashboard id={ID} />
			</DashboardsProvider>
		);
		render(board);
		render(board);
		expect((await screen.findAllByText("Drawn the old way")).length).toBeGreaterThan(0);
		const said = warn.mock.calls
			.map(([text]) => String(text))
			.filter((t) => t.includes("kindView"));
		expect(said).toHaveLength(1);
		expect(said[0]).toContain("(note)");
		warn.mockRestore();
	});
});
