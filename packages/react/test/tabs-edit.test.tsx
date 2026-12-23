import { type CommandBody, type Doc, TITLE_MOST } from "@derive-to/dashboards-core";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Dashboard, type DashboardsClient, DashboardsProvider } from "../src/index";
import { TabStrip } from "../src/TabStrip";
import { freeTitle, nameProblem, renameTab } from "../src/tabs/commands";
import { doc as base } from "./fake";
import { draftClient } from "./fake-draft";
import { media, rule, theme } from "./stylesheet";

afterEach(cleanup);

/** Three tabs: Overview with three tiles, Offers with one, Notes with none. */
const three: Doc = {
	...base,
	tabs: [
		...base.tabs,
		{ id: "offers", title: "Offers", layout: [{ widget: "o1", x: 0, y: 0, w: 4, h: 2 }] },
		{ id: "notes", title: "Notes", layout: [] },
	],
	widgets: { ...base.widgets, o1: { kind: "number", title: "Taken", queries: {} } },
};

/** The tab the fixture opens on. */
const FIRST = three.tabs[0] ?? { id: "main", title: "Overview", layout: [] };

function show(client: DashboardsClient) {
	render(
		<DashboardsProvider client={client} locale="en-US">
			<Dashboard id="default:acme" />
		</DashboardsProvider>,
	);
}

/** The dashboard in a draft, with the commands each apply sent. */
async function editing(start: Doc = three) {
	const fake = draftClient(start);
	show(fake.client);
	fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
	await screen.findByRole("button", { name: "Add tab" });
	return fake;
}

const tab = (name: string) => screen.getByRole("tab", { name });
const selected = () =>
	screen
		.getAllByRole("tab")
		.filter((t) => t.getAttribute("aria-selected") === "true")
		.map((t) => t.textContent);
const field = () => screen.getByRole("textbox", { name: "Tab name" });

function openMenu(title: string) {
	fireEvent.click(screen.getByRole("button", { name: `Tab options for ${title}` }));
	return screen.getByRole("menu");
}
const item = (name: string) => screen.getByRole("menuitem", { name });

/**
 * The question Remove asks, which must be heard as it appears: an alert of its own, outside the
 * menu (which may hold only items), that also describes the item. While it asks, the item is
 * the answer: it reads "Yes, remove", so nobody presses the same words twice to mean two things.
 */
function asked() {
	const alert = screen.getByRole("alert");
	expect(screen.getByRole("menu").contains(alert)).toBe(false);
	expect(screen.queryByRole("menuitem", { name: "Remove tab" })).toBeNull();
	expect(item("Yes, remove").getAttribute("aria-describedby")).toBe(alert.id);
	return alert.textContent;
}

/** The ids of the tabs the applies added. */
const addedIds = (applied: readonly CommandBody[][]) =>
	applied.flat().flatMap((command) => (command.type === "tab.add" ? [command.id] : []));

describe("the tab strip, while an older version is looked at", () => {
	it("offers no change to its tabs: they are that version's, and the draft's are not in sight", async () => {
		// SAFETY: the strip reads only whether there is a draft and whether a request runs.
		const edit = { draft: {}, busy: false, apply: () => Promise.resolve(true) } as never;
		const strip = (readOnly: boolean) => (
			<DashboardsProvider client={draftClient(three).client} locale="en-US">
				<TabStrip doc={three} current={FIRST} onSelect={() => {}} edit={edit} readOnly={readOnly} />
			</DashboardsProvider>
		);
		const view = render(strip(true));
		expect(screen.getAllByRole("tab")).toHaveLength(3);
		expect(screen.queryByRole("button", { name: "Add tab" })).toBeNull();
		expect(screen.queryByRole("button", { name: /^Tab options/u })).toBeNull();
		view.rerender(strip(false));
		expect(await screen.findByRole("button", { name: "Add tab" })).toBeTruthy();
	});
});

describe("the tab strip, not editing", () => {
	it("is hidden for one tab, and shows several tabs with no way to change them", async () => {
		const one = draftClient(base);
		show(one.client);
		await screen.findByRole("button", { name: "Edit" });
		expect(screen.queryByRole("tablist")).toBeNull();
		cleanup();
		show(draftClient(three).client);
		await screen.findByRole("button", { name: "Edit" });
		expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual([
			"Overview",
			"Offers",
			"Notes",
		]);
		expect(screen.queryByRole("button", { name: "Add tab" })).toBeNull();
		expect(screen.queryByRole("button", { name: /^Tab options/u })).toBeNull();
	});
});

describe("the tab strip, editing", () => {
	it("shows with one tab, with Add tab and the tab's menu button", async () => {
		await editing(base);
		expect(screen.getByRole("tablist")).toBeTruthy();
		expect(tab("Overview").getAttribute("aria-selected")).toBe("true");
		expect(screen.getByRole("button", { name: "Tab options for Overview" })).toBeTruthy();
	});
});

describe("adding a tab", () => {
	it("sends one tab.add named New tab, then New tab 2, and opens the new tab's name", async () => {
		const { applied } = await editing(base);
		fireEvent.click(screen.getByRole("button", { name: "Add tab" }));
		await expect.poll(() => applied.length).toBe(1);
		expect(applied[0]).toEqual([
			expect.objectContaining({
				type: "tab.add",
				title: "New tab",
				id: expect.stringMatching(/^t[0-9a-f-]{8}$/u),
			}),
		]);
		await expect.poll(() => document.activeElement === field()).toBe(true);
		const name = field() as HTMLInputElement;
		expect(name.value).toBe("New tab");
		expect([name.selectionStart, name.selectionEnd]).toEqual([0, 7]);
		expect(selected()).toEqual([]);
		fireEvent.keyDown(name, { key: "Escape" });
		expect(selected()).toEqual(["New tab"]);
		fireEvent.click(screen.getByRole("button", { name: "Add tab" }));
		await expect.poll(() => applied.length).toBe(2);
		expect(applied[1]).toMatchObject([{ type: "tab.add", title: "New tab 2" }]);
		// Each new tab has an id of its own.
		expect(new Set(addedIds(applied)).size).toBe(2);
	});
});

describe("renaming a tab", () => {
	it("sends the trimmed name on Enter and gives focus back to the tab", async () => {
		const { applied } = await editing();
		fireEvent.doubleClick(tab("Offers"));
		fireEvent.change(field(), { target: { value: "  Deals " } });
		fireEvent.keyDown(field(), { key: "Enter" });
		await expect.poll(() => applied.length).toBe(1);
		expect(applied[0]).toEqual([
			expect.objectContaining({ type: "tab.update", id: "offers", title: "Deals" }),
		]);
		await expect
			.poll(() => document.activeElement === screen.queryByRole("tab", { name: "Deals" }))
			.toBe(true);
	});

	it("takes no more characters than a title may hold, so no name is refused after the field has closed", async () => {
		await editing();
		fireEvent.doubleClick(tab("Offers"));
		// SAFETY: the field is the strip's own text input.
		expect((field() as HTMLInputElement).maxLength).toBe(TITLE_MOST);
		expect(TITLE_MOST).toBe(500);
	});

	it("sends nothing on Escape, for an unchanged name, or for an empty one", async () => {
		const { applied } = await editing();
		fireEvent.doubleClick(tab("Offers"));
		fireEvent.change(field(), { target: { value: "Deals" } });
		fireEvent.keyDown(field(), { key: "Escape" });
		expect(tab("Offers")).toBeTruthy();
		expect(document.activeElement).toBe(tab("Offers"));
		openMenu("Offers");
		fireEvent.click(item("Rename"));
		fireEvent.keyDown(field(), { key: "Enter" });
		expect(tab("Offers")).toBeTruthy();
		fireEvent.doubleClick(tab("Offers"));
		fireEvent.change(field(), { target: { value: "   " } });
		fireEvent.keyDown(field(), { key: "Enter" });
		fireEvent.blur(field());
		expect(field().getAttribute("aria-invalid")).toBe("true");
		const said = document.querySelector(
			`#${CSS.escape(String(field().getAttribute("aria-describedby")))}`,
		);
		expect(said?.textContent).toBe("A tab needs a name");
		expect(applied).toEqual([]);
	});

	it("refuses a name another tab has, and keeps a tab's own name by sending nothing", async () => {
		const { applied } = await editing();
		fireEvent.doubleClick(tab("Offers"));
		fireEvent.change(field(), { target: { value: " Notes  " } });
		fireEvent.keyDown(field(), { key: "Enter" });
		fireEvent.blur(field());
		expect(field().getAttribute("aria-invalid")).toBe("true");
		const said = document.querySelector(
			`#${CSS.escape(String(field().getAttribute("aria-describedby")))}`,
		);
		expect(said?.getAttribute("role")).toBe("alert");
		expect(said?.textContent).toBe("Another tab is named Notes.");
		fireEvent.change(field(), { target: { value: "Offers " } });
		expect(field().getAttribute("aria-invalid")).toBe("false");
		fireEvent.keyDown(field(), { key: "Enter" });
		expect(screen.queryByRole("textbox", { name: "Tab name" })).toBeNull();
		expect(applied).toEqual([]);
	});

	it("keeps Space and the arrow keys in the field", async () => {
		await editing();
		fireEvent.doubleClick(tab("Offers"));
		fireEvent.keyDown(field(), { key: " " });
		fireEvent.keyDown(field(), { key: "ArrowRight" });
		expect(selected()).toEqual(["Overview"]);
		expect(document.activeElement).toBe(field());
	});
});

describe("moving a tab", () => {
	it("sends the index each way, and the impossible move is off and sends nothing", async () => {
		const { applied } = await editing();
		openMenu("Overview");
		expect(item("Move left").getAttribute("aria-disabled")).toBe("true");
		fireEvent.click(item("Move left"));
		expect(screen.getByRole("menu")).toBeTruthy();
		fireEvent.click(item("Move right"));
		await expect.poll(() => applied.length).toBe(1);
		expect(applied[0]).toEqual([expect.objectContaining({ type: "tab.move", id: "main", to: 1 })]);
		await expect.poll(() => document.activeElement === tab("Overview")).toBe(true);
		openMenu("Notes");
		expect(item("Move right").getAttribute("aria-disabled")).toBe("true");
		fireEvent.click(item("Move right"));
		fireEvent.click(item("Move left"));
		await expect.poll(() => applied.length).toBe(2);
		expect(applied[1]).toEqual([expect.objectContaining({ type: "tab.move", id: "notes", to: 1 })]);
	});

	it("moves between the menu's items with the arrow keys and closes on Escape, back to its button", async () => {
		await editing();
		const menu = openMenu("Offers");
		await expect.poll(() => document.activeElement === item("Rename")).toBe(true);
		fireEvent.keyDown(menu, { key: "ArrowDown" });
		expect(document.activeElement).toBe(item("Move left"));
		fireEvent.keyDown(menu, { key: "ArrowUp" });
		fireEvent.keyDown(menu, { key: "ArrowUp" });
		expect(document.activeElement).toBe(item("Remove tab"));
		fireEvent.keyDown(item("Remove tab"), { key: "Escape" });
		expect(screen.queryByRole("menu")).toBeNull();
		await expect
			.poll(
				() =>
					document.activeElement === screen.getByRole("button", { name: "Tab options for Offers" }),
			)
			.toBe(true);
	});
});

describe("a name typed for a tab, against the other tabs' names", () => {
	const cafe: Doc = {
		...three,
		tabs: [...three.tabs, { id: "cafe", title: "Caf\u00E9", layout: [] }],
	};
	const offers = cafe.tabs.find((t) => t.id === "offers") ?? FIRST;

	it.each([
		["another tab's name", "Notes", "Notes"],
		["another tab's name but for its case", "nOTES", "Notes"],
		["another tab's name with spaces round it", "  Notes ", "Notes"],
		["another tab's name, its letters written another way", "Cafe\u0301", "Caf\u00E9"],
		["another tab's name in capitals", "OVERVIEW", "Overview"],
	])("refuses %s, and says which tab has it", (_what, typed, taken) => {
		expect(nameProblem(cafe, offers, typed)).toEqual({ why: "taken", title: taken });
	});

	it.each([
		["its own name", "Offers"],
		["its own name in another case", "OFFERS"],
		["a name no tab has", "Plans"],
	])("takes %s", (_what, typed) => {
		expect(nameProblem(cafe, offers, typed)).toBeUndefined();
	});

	it.each([
		["spaces", "   "],
		["a space of no width", "\u200B"],
		["marks that set nothing", "\u200E\u2060\uFEFF"],
	])("refuses a name of %s, as no name at all", (_what, typed) => {
		expect(nameProblem(cafe, offers, typed)).toEqual({ why: "empty" });
		expect(renameTab(offers, typed)).toBeUndefined();
	});

	it("sends a name in one form, however its accented letters were typed", () => {
		expect(renameTab(offers, " Cre\u0301dits ")).toEqual({
			type: "tab.update",
			id: "offers",
			title: "Cr\u00E9dits",
		});
	});
});

describe("the name a new tab is given", () => {
	const named = (titles: readonly string[]): Doc => ({
		...three,
		tabs: titles.map((title, i) => ({ id: `t${String(i)}`, title, layout: [] })),
	});
	const english = (n: number) => (n < 2 ? "New tab" : `New tab ${String(n)}`);

	it("is the first of the host's names that no tab has, however a tab's is written", () => {
		expect(freeTitle(named(["Overview"]), english)).toBe("New tab");
		expect(freeTitle(named(["New tab", "new TAB 2"]), english)).toBe("New tab 3");
	});

	it("is still found where the host's words name every new tab alike, and never hangs", () => {
		// A translation that leaves the number out is valid: the search for a free name ran for ever.
		const constant = () => "\u65B0\u3057\u3044\u30BF\u30D6";
		const title = constant();
		expect(freeTitle(named(["Overview"]), constant)).toBe(title);
		expect(freeTitle(named([title]), constant)).toBe(`${title} 2`);
		expect(freeTitle(named([title, `${title} 2`]), constant)).toBe(`${title} 3`);
	});
});

describe("removing a tab", () => {
	it("asks first, naming the tab and its tiles, then sends tab.remove", async () => {
		const { applied } = await editing();
		openMenu("Overview");
		expect(screen.queryByRole("alert")).toBeNull();
		fireEvent.click(item("Remove tab"));
		expect(applied).toEqual([]);
		expect(asked()).toBe('Remove "Overview" and its 3 tiles?');
		fireEvent.click(item("Yes, remove"));
		await expect.poll(() => applied.length).toBe(1);
		expect(applied[0]).toEqual([expect.objectContaining({ type: "tab.remove", id: "main" })]);
		// The first tab was shown, so the next one is now.
		await expect.poll(selected).toEqual(["Offers"]);
		await expect.poll(() => document.activeElement === tab("Offers")).toBe(true);
	});

	it("says one tile, or none, and selects the tab before the one removed", async () => {
		const { applied } = await editing();
		fireEvent.click(tab("Notes"));
		openMenu("Offers");
		fireEvent.click(item("Remove tab"));
		expect(asked()).toBe('Remove "Offers" and its 1 tile?');
		fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
		openMenu("Notes");
		fireEvent.click(item("Remove tab"));
		expect(asked()).toBe('Remove "Notes"?');
		fireEvent.click(item("Yes, remove"));
		await expect.poll(() => applied.length).toBe(1);
		await expect.poll(selected).toEqual(["Offers"]);
	});

	it("is off for the only tab, saying why", async () => {
		const { applied } = await editing(base);
		openMenu("Overview");
		const remove = item("Remove tab");
		expect(remove.getAttribute("aria-disabled")).toBe("true");
		const why = document.querySelector(
			`#${CSS.escape(String(remove.getAttribute("aria-describedby")))}`,
		);
		expect(why?.textContent).toBe("A dashboard needs at least one tab.");
		fireEvent.click(remove);
		fireEvent.click(remove);
		expect(applied).toEqual([]);
	});
});

describe("while a request runs", () => {
	it("keeps every step pressed meanwhile, each worked out from the ones before it", async () => {
		const fake = draftClient(three);
		const gate: { open: () => void } = { open: () => {} };
		const sent: unknown[] = [];
		const client: DashboardsClient = {
			...fake.client,
			applyDraft: async (request) => {
				sent.push(request.commands);
				await new Promise<void>((resolve) => {
					gate.open = resolve;
				});
				return fake.client.applyDraft(request);
			},
		};
		show(client);
		fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
		const add = await screen.findByRole("button", { name: "Add tab" });
		fireEvent.click(add);
		await expect.poll(() => sent.length).toBe(1);
		fireEvent.click(add);
		openMenu("Offers");
		fireEvent.click(item("Move right"));
		// One at a time, in order: the next goes once the one before it is answered.
		for (const count of [2, 3]) {
			expect(sent).toHaveLength(count - 1);
			gate.open();
			// oxlint-disable-next-line no-await-in-loop -- each answer sends the next
			await expect.poll(() => sent.length).toBe(count);
		}
		gate.open();
		await expect.poll(() => fake.applied.length).toBe(3);
		expect(fake.applied).toMatchObject([
			[{ type: "tab.add", title: "New tab" }],
			[{ type: "tab.add", title: "New tab 2" }],
			[{ type: "tab.move" }],
		]);
	});
});

describe("the tab strip on a phone", () => {
	it("scrolls sideways, and its menu and Add buttons are big enough to tap", () => {
		const phone = media("(max-width: 720px)").join("");
		const strip = phone.slice(phone.indexOf(".dd-tabs {"));
		expect(strip.slice(0, strip.indexOf("}"))).toMatch(/flex-wrap: nowrap;[^}]*overflow-x: auto;/u);
		const tap = phone.slice(phone.indexOf(".dd-tabs .dd-tab-menu,\n\t\t.dd-tabs .dd-tab-add {"));
		expect(tap.slice(0, tap.indexOf("}"))).toMatch(/min-width: 40px;\s+min-height: 40px;/u);
	});

	it("fades the menu button only on wide hover screens, never removes it", () => {
		expect(rule(".dd-tabs .dd-tab-menu")).toContain("width: 22px");
		expect(rule(".dd-tabs .dd-tab-menu")).not.toMatch(/display: none|visibility: hidden/u);
		const hiding = media("(hover: hover) and (min-width: 721px)").join("");
		expect(hiding).toContain(".dd-tab-menu");
		expect(theme).not.toMatch(/\.dd-tab-menu[^{]*\{[^}]*(display: none|visibility: hidden)/u);
	});
});

describe("a tab dragged along the strip", () => {
	/** The tabs drawn 100 wide, one after another: a test page lays nothing out. */
	const layOut = () => {
		for (const [i, each] of screen.getAllByRole("tab").entries())
			each.getBoundingClientRect = () => new DOMRect(i * 100, 0, 100, 30);
	};
	const pointer = (type: string, x: number) =>
		new MouseEvent(type, { bubbles: true, button: 0, clientX: x });

	it("moves to where it is let go, in one step, and shows where that is on the way", async () => {
		const { applied } = await editing();
		layOut();
		fireEvent(tab("Notes"), pointer("pointerdown", 250));
		fireEvent(tab("Notes"), pointer("pointermove", 20));
		expect(tab("Overview").parentElement?.dataset["drop"]).toBe("before");
		fireEvent(tab("Notes"), pointer("pointerup", 20));
		await waitFor(() => {
			expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual([
				"Notes",
				"Overview",
				"Offers",
			]);
		});
		expect(applied).toMatchObject([[{ type: "tab.move", id: "notes", to: 0 }]]);
	});

	it("is only picked by a press that hardly moves", async () => {
		const { applied } = await editing();
		layOut();
		fireEvent(tab("Notes"), pointer("pointerdown", 250));
		fireEvent(tab("Notes"), pointer("pointermove", 252));
		fireEvent(tab("Notes"), pointer("pointerup", 252));
		fireEvent.click(tab("Notes"));
		expect(selected()).toEqual(["Notes"]);
		expect(applied).toEqual([]);
	});
});
