import {
	type CommandBody,
	type Doc,
	defineKind,
	type StoredQuery,
} from "@derive-to/dashboards-core";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import {
	Dashboard,
	DashboardEditors,
	type DashboardHeaderProps,
	type DashboardProps,
	DashboardsProvider,
	type EditorActions,
	ENGLISH,
	type KindView,
	kindView,
	useDashboardEditor,
	type WidgetPageProps,
} from "../src/index";
import { doc } from "./fake";
import { draftClient } from "./fake-draft";

afterEach(cleanup);

// A dashboard whose components are the host's own: written in their tile, edited on a page of
// their own, or asking two questions; and a page round it that edits it from outside.

const ID = "default:acme";

const note = defineKind("note", {
	label: "Note",
	title: "optional",
	options: z.object({ body: z.string() }),
	queries: {},
	start: () => ({ options: { body: "" }, size: { w: 12, h: 2 } }),
});
const noteView = kindView(note, {
	Tile: ({ options, editing }) =>
		editing?.active === true ? (
			<textarea
				aria-label="Note"
				value={options.body}
				onChange={(event) => {
					editing.update({ body: event.target.value }, { step: "typing" });
				}}
			/>
		) : (
			<p>{options.body === "" ? "Empty note" : options.body}</p>
		),
});

const menu = defineKind("menu", {
	label: "Menu",
	options: z.object({ dish: z.string().min(1), price: z.number().exactOptional() }),
	queries: {},
	start: () => ({ options: { dish: "Soup" }, size: { w: 6, h: 4 } }),
});
const menuView = kindView(menu, {
	Tile: ({ options }) => <p>Today: {options.dish}</p>,
	Editor: ({ options, update }) => (
		<input
			aria-label="Dish"
			value={options.dish}
			onChange={(event) => {
				update({ dish: event.target.value }, { remove: ["price"] });
			}}
		/>
	),
});

/** A host's own page to build a widget on: one that renames it, and keeps a note beside it. */
const Build = ({ id, widget, onSave }: WidgetPageProps) => (
	<button
		type="button"
		onClick={() => {
			if (widget === undefined) return;
			const kept = { in: "widgets", set: { [id]: "kept" } };
			onSave(
				{ ...widget, title: "Renamed" },
				{ size: { w: 12, h: 4 }, also: [{ type: "ext.set", app: "host", v: 1, edit: kept }] },
			);
		}}
	>
		Save {id}
	</button>
);

/** A field of the page round the dashboard, whose text the dashboard keeps. */
const NoteField = () => {
	const { apply } = useDashboardEditor(ID);
	const said = useDashboardEditor(ID, ({ doc: now }) => {
		const host = now?.ext?.["host"];
		return host !== undefined && "note" in host ? host.note : undefined;
	});
	return (
		<input
			aria-label="Note"
			value={typeof said === "string" ? said : ""}
			onChange={(event) => {
				const typed = event.target.value;
				void apply([{ type: "ext.set", app: "host", v: 1, edit: { set: { note: typed } } }], {
					step: "note",
				});
			}}
		/>
	);
};

/** A button of the page round the dashboard that opens its draft, and says when it is open. */
const Opener = () => {
	const { start: open } = useDashboardEditor(ID);
	const editing = useDashboardEditor(ID, (e) => e.editing);
	return (
		<button type="button" onClick={() => void open()}>
			{editing ? "Editing" : "Change it"}
		</button>
	);
};

const count: StoredQuery = {
	kind: "aggregate",
	source: "task",
	measures: [{ id: "n", measure: "task.count" }],
};

const start: Doc = {
	...doc,
	tabs: [
		{
			id: "main",
			title: "Main",
			layout: [
				{ widget: "n", x: 0, y: 0, w: 12, h: 2 },
				{ widget: "m", x: 0, y: 2, w: 6, h: 4 },
				{ widget: "c", x: 6, y: 2, w: 6, h: 4 },
			],
		},
	],
	widgets: {
		n: { kind: "note", title: "", queries: {}, display: { body: "Hello" } },
		m: { kind: "menu", title: "Lunch", queries: {}, display: { dish: "Pasta", price: 9 } },
		c: { kind: "number", title: "Tasks", queries: { main: count } },
	},
};

const cell = (id: string) => {
	const found = document.querySelector<HTMLElement>(`.dd-cell[data-widget="${id}"]`);
	if (found === null) throw new Error(`No tile ${id}`);
	return found;
};

/** Picks an item of the menu that changes the whole dashboard. */
async function pickFromMore(name: string) {
	fireEvent.click(await screen.findByRole("button", { name: "More" }));
	fireEvent.click(await screen.findByRole("menuitem", { name }));
}

function page(a: {
	props?: Partial<DashboardProps>;
	kinds?: KindView[];
	beside?: React.ReactNode;
	/** Drawn above the provider, whose editing it shares. */
	above?: React.ReactNode;
}) {
	const fake = draftClient(start);
	const board = (
		<DashboardsProvider client={fake.client} kinds={a.kinds ?? [noteView, menuView]} locale="en-US">
			<Dashboard id={ID} startEditing {...a.props} />
			{a.beside}
		</DashboardsProvider>
	);
	render(
		a.above === undefined ? (
			board
		) : (
			<DashboardEditors>
				{a.above}
				{board}
			</DashboardEditors>
		),
	);
	return fake;
}

describe("a component edited in its tile", () => {
	it("is entered by a press, typed in as one step, and left by Escape with focus on its Edit", async () => {
		const { applied } = page({});
		await screen.findByRole("button", { name: "Edit Note" });
		fireEvent.click(screen.getByText("Hello"));
		const field = await screen.findByRole("textbox", { name: "Note" });
		expect(document.activeElement).toBe(field);
		for (const body of ["Hello t", "Hello th", "Hello there"])
			fireEvent.change(field, { target: { value: body } });
		// Drawn as it is typed, before the server has it.
		expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Note" }).value).toBe(
			"Hello there",
		);
		expect(applied).toHaveLength(0);
		fireEvent.keyDown(field, { key: "Escape" });
		await waitFor(() => {
			expect(applied).toHaveLength(1);
		});
		expect(applied[0]).toMatchObject([
			{ type: "widget.update", id: "n", options: { set: { body: "Hello there" } } },
		]);
		expect(screen.getByText("Hello there")).toBeTruthy();
		expect(document.activeElement).toBe(
			within(cell("n")).getByRole("button", { name: "Edit Note" }),
		);
	});

	it("is named in its own heading, and may be left without a name where its kind says so", async () => {
		const { applied } = page({});
		fireEvent.click(await screen.findByRole("button", { name: "Edit Note" }));
		const title = await screen.findByRole("textbox", { name: "Widget title" });
		expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Note" }));
		fireEvent.pointerDown(title);
		fireEvent.focusIn(title);
		for (const value of ["T", "Th", "This week"]) fireEvent.change(title, { target: { value } });
		fireEvent.keyDown(title, { key: "Escape" });
		await waitFor(() => {
			expect(applied).toHaveLength(1);
		});
		expect(applied[0]).toEqual([
			expect.objectContaining({ type: "widget.update", id: "n", title: "This week" }),
		]);
		fireEvent.click(await screen.findByRole("button", { name: "Edit This week" }));
		const again = await screen.findByRole("textbox", { name: "Widget title" });
		fireEvent.change(again, { target: { value: "" } });
		fireEvent.keyDown(again, { key: "Escape" });
		await waitFor(() => {
			expect(applied).toHaveLength(2);
		});
		expect(applied[1]).toEqual([expect.objectContaining({ id: "n", title: "" })]);
	});

	it("is left by a press anywhere else, and not by one in itself", async () => {
		page({});
		fireEvent.click(await screen.findByRole("button", { name: "Edit Note" }));
		const field = await screen.findByRole("textbox", { name: "Note" });
		fireEvent.pointerDown(field);
		expect(screen.queryByRole("textbox", { name: "Note" })).not.toBeNull();
		fireEvent.pointerDown(cell("c"));
		await waitFor(() => {
			expect(screen.queryByRole("textbox", { name: "Note" })).toBeNull();
		});
	});

	it("stays entered when a menu of its own opens on the press, elsewhere in the page", async () => {
		const StyleTile = ({ editing }: { editing?: { active: boolean } | undefined }) => {
			const [shown, setShown] = useState(false);
			const option = useRef<HTMLButtonElement>(null);
			// As a select does: its list is drawn in the page's body and takes focus within the press.
			const onPointerDown = () => {
				flushSync(() => {
					setShown(true);
				});
				option.current?.focus();
			};
			return (
				<>
					<button type="button" disabled={editing?.active !== true} onPointerDown={onPointerDown}>
						Style
					</button>
					{createPortal(
						<button type="button" ref={option} hidden={!shown}>
							Heading
						</button>,
						document.body,
					)}
				</>
			);
		};
		const { client } = draftClient({
			...doc,
			controls: [],
			widgets: { n: { kind: "note", title: "Note", queries: {}, display: { body: "Hello" } } },
			tabs: [{ id: "main", title: "Main", layout: [{ widget: "n", x: 0, y: 0, w: 4, h: 2 }] }],
		});
		render(
			<DashboardsProvider client={client} kinds={[kindView(note, { Tile: StyleTile })]}>
				<Dashboard id={ID} startEditing />
			</DashboardsProvider>,
		);
		fireEvent.click(await screen.findByRole("button", { name: "Edit Note" }));
		fireEvent.pointerDown(await screen.findByRole("button", { name: "Style" }));
		const option = await screen.findByRole("button", { name: "Heading" });
		expect(document.activeElement).toBe(option);
		fireEvent.pointerDown(option);
		expect(screen.getByRole<HTMLButtonElement>("button", { name: "Style" }).disabled).toBe(false);
	});

	it("is only read where the dashboard is", async () => {
		page({ props: { startEditing: false } });
		fireEvent.click(await screen.findByText("Hello"));
		expect(screen.queryByRole("textbox", { name: "Note" })).toBeNull();
		expect(screen.queryByRole("button", { name: "Edit Note" })).toBeNull();
	});
});

describe("a component with a page of its own", () => {
	it("saves only what was changed there", async () => {
		const { applied } = page({});
		fireEvent.click(await screen.findByRole("button", { name: "Edit Lunch" }));
		fireEvent.change(await screen.findByRole("textbox", { name: "Dish" }), {
			target: { value: "Risotto" },
		});
		fireEvent.click(screen.getByRole("button", { name: "Save" }));
		expect(await screen.findByText("Today: Risotto")).toBeTruthy();
		expect(applied).toHaveLength(1);
		expect(applied[0]).toMatchObject([
			{ type: "widget.update", id: "m", options: { set: { dish: "Risotto" }, remove: ["price"] } },
		]);
		expect(applied[0]).toHaveLength(1);
	});
});

describe("an option cleared to type another", () => {
	it("stays in its field, says what is wrong, and is saved once it fits", async () => {
		const { applied } = page({});
		fireEvent.click(await screen.findByRole("button", { name: "Edit Lunch" }));
		const field = await screen.findByRole<HTMLInputElement>("textbox", { name: "Dish" });
		const save = screen.getByRole<HTMLButtonElement>("button", { name: "Save" });
		fireEvent.change(field, { target: { value: "" } });
		expect(screen.getByRole("textbox", { name: "Dish" })).toBe(field);
		expect(field.value).toBe("");
		expect(screen.getByRole("alert").textContent).toContain("dish");
		expect(save.disabled).toBe(true);
		fireEvent.change(field, { target: { value: "Stew" } });
		expect(screen.queryByRole("alert")).toBeNull();
		fireEvent.click(save);
		expect(await screen.findByText("Today: Stew")).toBeTruthy();
		expect(applied).toHaveLength(1);
	});
});

describe("Add widget", () => {
	it("lists the host's components, and puts the person in the one added", async () => {
		const { applied } = page({});
		fireEvent.click(await screen.findByRole("button", { name: /Add widget/u }));
		const panel = await screen.findByRole("complementary", { name: /Add widget/u });
		expect(
			within(panel)
				.getAllByRole("button")
				.map((b) => b.textContent),
		).toEqual(expect.arrayContaining(["Chart", "Note", "Menu"]));
		fireEvent.click(within(panel).getByRole("button", { name: "Note" }));
		const field = await screen.findByRole("textbox", { name: "Note" });
		await waitFor(() => {
			expect(document.activeElement).toBe(field);
		});
		expect(applied[0]).toMatchObject([
			{ type: "widget.add", widget: { kind: "note", title: "", display: { body: "" } } },
		]);
		expect(screen.queryByRole("complementary", { name: /Add widget/u })).toBeNull();
	});

	it("opens the builder at once where the host has none", async () => {
		page({ kinds: [] });
		fireEvent.click(await screen.findByRole("button", { name: /Add widget/u }));
		expect(await screen.findByRole("combobox")).toBeTruthy();
	});

	it.each([
		["main", true],
		["level", false],
	])(
		"opens the builder on what a kind starts one as, to be another chart only where it asks for main: %s",
		async (query, switches) => {
			const gauge = () =>
				kindView(
					defineKind(query, {
						label: `Gauge ${query}`,
						options: z.object({}),
						queries: { [query]: "required" },
						start: () => ({
							title: `Tasks by ${query}`,
							options: {},
							size: { w: 3, h: 2 },
							queries: { [query]: count },
						}),
					}),
					{ Tile: () => null },
				);
			page({ kinds: [gauge()] });
			fireEvent.click(await screen.findByRole("button", { name: /Add widget/u }));
			fireEvent.click(await screen.findByRole("button", { name: `Gauge ${query}` }));
			expect(await screen.findByDisplayValue(`Tasks by ${query}`)).toBeTruthy();
			const charts = screen.queryByRole("group", { name: ENGLISH.chartKinds });
			expect(charts !== null).toBe(switches);
		},
	);

	it("opens the host's own panel in its place", async () => {
		page({
			props: {
				addWidget: ({ onAdd }) => (
					<button
						type="button"
						onClick={() => {
							onAdd("menu");
						}}
					>
						From the library
					</button>
				),
			},
		});
		fireEvent.click(await screen.findByRole("button", { name: /Add widget/u }));
		fireEvent.click(await screen.findByRole("button", { name: "From the library" }));
		expect(await screen.findByRole("textbox", { name: "Dish" })).toBeTruthy();
	});
});

describe("the page round a dashboard", () => {
	it("adds a widget its own library made whole, with what it keeps about it, in one step", async () => {
		const made = { kind: "note", title: "", queries: {}, display: { body: "From the library" } };
		const kept: CommandBody = {
			type: "ext.set",
			app: "acme",
			v: 1,
			edit: { in: "widgets", set: { made: { source: "library" } } },
		};
		const { applied } = page({
			props: {
				addWidget: ({ onPlace }) => (
					<button
						type="button"
						onClick={() => {
							onPlace({ widget: made, size: { w: 6, h: 2 }, id: "made", also: [kept] });
						}}
					>
						Put it there
					</button>
				),
			},
		});
		fireEvent.click(await screen.findByRole("button", { name: /Add widget/u }));
		fireEvent.click(await screen.findByRole("button", { name: "Put it there" }));
		expect(await screen.findByText("From the library")).toBeTruthy();
		expect(screen.queryByRole("button", { name: "Put it there" })).toBeNull();
		await waitFor(() => {
			expect(applied).toHaveLength(1);
		});
		expect(applied[0]).toMatchObject([
			{ type: "widget.add", id: "made", widget: made, at: { w: 6, h: 2 } },
			kept,
		]);
	});

	it("builds a widget on the host's own page, and saves it with what the host keeps beside it", async () => {
		const { applied } = page({ props: { builder: { page: Build } } });
		fireEvent.click(await screen.findByRole("button", { name: "Edit Tasks" }));
		fireEvent.click(await screen.findByRole("button", { name: "Save c" }));
		await waitFor(() => {
			expect(applied).toHaveLength(1);
		});
		expect(applied[0]).toMatchObject([
			{ type: "widget.update", id: "c", title: "Renamed" },
			{ type: "widget.move", id: "c", at: { x: 0, y: 2, w: 12, h: 4 } },
			{ type: "ext.set", app: "host", edit: { set: { c: "kept" } } },
		]);
		// Back on the dashboard, once the draft has it.
		expect(await screen.findByRole("button", { name: "Edit Renamed" })).toBeTruthy();
	});

	it("makes edits of the dashboard as it is by then, opening its draft first, one step for each", async () => {
		const Above = () => {
			const { apply } = useDashboardEditor(ID);
			const rename = (title: string) => () => {
				void apply(({ meta }) => [{ type: "meta.set", title: `${meta.title}${title}` }]);
			};
			return (
				<button
					type="button"
					onClick={() => {
						rename(" A")();
						rename(" B")();
					}}
				>
					Rename twice
				</button>
			);
		};
		const { applied } = page({ props: { startEditing: false }, above: <Above /> });
		await screen.findByText("Hello");
		fireEvent.click(screen.getByRole("button", { name: "Rename twice" }));
		await waitFor(() => {
			expect(applied).toHaveLength(2);
		});
		// The second starts from the first, which the server had not answered yet.
		const title = start.meta.title;
		expect(applied).toMatchObject([
			[{ type: "meta.set", title: `${title} A` }],
			[{ type: "meta.set", title: `${title} A B` }],
		]);
	});

	it("sends a run of typing in the page around it as one step, each key on top of the last", async () => {
		const { applied } = page({ above: <NoteField /> });
		await screen.findByRole("button", { name: "Edit Tasks" });
		const field = screen.getByLabelText<HTMLInputElement>("Note");
		for (const value of ["a", "ab", "abc"]) {
			fireEvent.change(field, { target: { value } });
			// What was typed shows at once, though no tile is drawn with it before the server has it.
			expect(field.value).toBe(value);
		}
		await waitFor(() => {
			expect(applied).toHaveLength(1);
		});
		expect(applied[0]).toMatchObject([
			{ type: "ext.set", app: "host", v: 1, edit: { set: { note: "abc" } } },
		]);
	});

	it("drives the editing from above the provider, where it shares its editors", async () => {
		page({ props: { startEditing: false, header: false }, above: <Opener /> });
		await screen.findByText("Hello");
		fireEvent.click(screen.getByRole("button", { name: "Change it" }));
		expect(await screen.findByRole("button", { name: "Editing" })).toBeTruthy();
	});

	it("draws its own header with the same actions, and is told what editing is at", async () => {
		const seen = new Set<EditorActions>();
		const Header = ({ dashboardId, doc: shown, editor }: DashboardHeaderProps) => {
			seen.add(editor);
			const editing = useDashboardEditor(dashboardId, (e) => e.editing);
			const changes = useDashboardEditor(dashboardId, (e) => e.changes.length);
			return (
				<header>
					<h1>{shown.meta.title}</h1>
					<button type="button" onClick={() => void editor.start()}>
						{["Change it", `Editing, ${String(changes)}`][Number(editing)]}
					</button>
					<button
						type="button"
						onClick={() => {
							editor.edit("n");
						}}
					>
						Write the note
					</button>
				</header>
			);
		};
		page({ props: { startEditing: false, header: Header } });
		// Asked before there is a draft, it opens one and then the tile.
		fireEvent.click(await screen.findByRole("button", { name: "Write the note" }));
		const field = await screen.findByRole("textbox", { name: "Note" });
		expect(screen.queryByRole("toolbar")).toBeNull();
		fireEvent.change(field, { target: { value: "Hi" } });
		fireEvent.pointerDown(document.body);
		expect(await screen.findByRole("button", { name: "Editing, 1" })).toBeTruthy();
		expect(seen.size).toBe(1);
	});

	it("is drawn again only when the part it reads changes", async () => {
		let drawn = 0;
		const Beside = () => {
			drawn += 1;
			return <output>{useDashboardEditor(ID, (e) => String(e.editing))}</output>;
		};
		page({ beside: <Beside /> });
		await screen.findByText("true");
		const before = drawn;
		fireEvent.click(await screen.findByRole("button", { name: "Edit Note" }));
		const field = await screen.findByRole("textbox", { name: "Note" });
		for (const body of ["a", "ab", "abc"]) fireEvent.change(field, { target: { value: body } });
		await act(() => Promise.resolve());
		expect(drawn).toBe(before);
	});
});

describe("the steps of a draft", () => {
	it("are listed by name, and picking one goes back to it", async () => {
		const { applied } = page({});
		fireEvent.click(await screen.findByRole("button", { name: "Remove Lunch" }));
		fireEvent.click(await screen.findByRole("button", { name: "Remove Tasks" }));
		await waitFor(() => {
			expect(applied).toHaveLength(2);
		});
		await pickFromMore("Steps");
		const panel = await screen.findByRole("complementary", { name: "Steps" });
		await waitFor(() => {
			expect(within(panel).getAllByRole("listitem")).toHaveLength(3);
		});
		fireEvent.click(within(panel).getByRole("button", { name: "Before your changes" }));
		await waitFor(() => {
			expect(applied).toHaveLength(0);
		});
		expect(await screen.findByText("Today: Pasta")).toBeTruthy();
	});
});

describe("a draft as its readers will see it", () => {
	it("has nothing to edit, and goes back to editing", async () => {
		page({});
		await pickFromMore("Preview");
		expect(screen.queryByRole("button", { name: "Edit Note" })).toBeNull();
		expect(screen.queryByRole("button", { name: /Add widget/u })).toBeNull();
		fireEvent.click(await screen.findByRole("button", { name: "Keep editing" }));
		expect(await screen.findByRole("button", { name: "Edit Note" })).toBeTruthy();
	});
});

describe("the dashboard's description", () => {
	it("is written under the title", async () => {
		const { applied } = page({});
		const field = await screen.findByRole("textbox", { name: "Description" });
		fireEvent.change(field, { target: { value: "Every ward, by day" } });
		fireEvent.blur(field);
		await waitFor(() => {
			expect(applied[0]).toMatchObject([{ type: "meta.set", description: "Every ward, by day" }]);
		});
	});
});
