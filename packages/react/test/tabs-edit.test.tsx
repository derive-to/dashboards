import { type CommandBody, type Doc, TITLE_MOST } from "@derive-to/dashboards-core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Dashboard, type DashboardsClient, DashboardsProvider } from "../src/index";
import { TabStrip } from "../src/TabStrip";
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

const idle = () => screen.getByRole("button", { name: "Add tab" }).getAttribute("aria-disabled");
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
 * menu (which may hold only items), that also describes the item.
 */
function asked() {
	const alert = screen.getByRole("alert");
	expect(screen.getByRole("menu").contains(alert)).toBe(false);
	expect(item("Remove tab").getAttribute("aria-describedby")).toBe(alert.id);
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

describe("removing a tab", () => {
	it("asks first, naming the tab and its tiles, then sends tab.remove", async () => {
		const { applied } = await editing();
		openMenu("Overview");
		expect(screen.queryByRole("alert")).toBeNull();
		fireEvent.click(item("Remove tab"));
		expect(applied).toEqual([]);
		expect(asked()).toBe('Remove "Overview" and its 3 tiles?');
		fireEvent.click(item("Remove tab"));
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
		fireEvent.click(item("Remove tab"));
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
	it("sends nothing more: the actions are off, not gone", async () => {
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
		await expect.poll(idle).toBe("true");
		fireEvent.click(add);
		fireEvent.doubleClick(tab("Offers"));
		expect(screen.queryByRole("textbox", { name: "Tab name" })).toBeNull();
		openMenu("Offers");
		expect(item("Move right").getAttribute("aria-disabled")).toBe("true");
		fireEvent.click(item("Move right"));
		fireEvent.click(item("Remove tab"));
		fireEvent.click(item("Remove tab"));
		expect(sent).toHaveLength(1);
		gate.open();
		await expect.poll(idle).toBe("false");
		expect(sent).toHaveLength(1);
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
