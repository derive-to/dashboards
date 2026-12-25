import type { Doc, Tab } from "@derive-to/dashboards-core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { DashboardsProvider } from "../src/index";
import { TabStrip } from "../src/TabStrip";
import { doc as base } from "./fake";
import { draftClient } from "./fake-draft";

afterEach(cleanup);

/** Any place will do: a reader sees only the tabs with something on them. */
const filled = base.tabs[0]?.layout ?? [];

/** Three tabs: Overview, Offers and Notes. */
const three: Doc = {
	...base,
	tabs: [
		...base.tabs,
		{ id: "offers", title: "Offers", layout: filled },
		{ id: "notes", title: "Notes", layout: filled },
	],
};

/** The strip on its own, showing the tab it is told to select, as the dashboard does. */
function Strip({ editing }: { editing: boolean }) {
	const [id, setId] = useState("main");
	const current: Tab = three.tabs.find((t) => t.id === id) ?? { id, title: id, layout: [] };
	// SAFETY: the strip reads only whether there is a draft and whether a request runs.
	const edit = {
		draft: editing ? {} : undefined,
		busy: false,
		apply: () => Promise.resolve(true),
	} as never;
	return <TabStrip doc={three} current={current} onSelect={setId} edit={edit} />;
}

/** The strip as drawn: a reader's at once, an editor's once its module has loaded. */
async function show(editing: boolean, dir: "ltr" | "rtl" = "ltr") {
	render(
		<DashboardsProvider client={draftClient(three).client} locale="en-US">
			<div style={{ direction: dir }}>
				<Strip editing={editing} />
			</div>
		</DashboardsProvider>,
	);
	await expect
		.poll(() => screen.queryAllByRole("button", { name: "Add tab" }))
		.toHaveLength(Number(editing));
}

const tab = (name: string) => screen.getByRole("tab", { name });
/** The buttons Tab stops on, by name; Add tab's "+" is hidden from that name. */
const stops = () =>
	[...document.querySelectorAll<HTMLElement>("button")]
		.filter((b) => b.tabIndex === 0)
		.map((b) => b.getAttribute("aria-label") ?? b.textContent?.replace("+", ""));
const key = (name: string, k: string) => {
	fireEvent.keyDown(tab(name), { key: k });
	return document.activeElement?.textContent;
};

describe.each([
	["reading", false],
	["editing", true],
])("the %s tab strip by keyboard", (_, editing) => {
	it("has one Tab stop among the tabs: the selected one", async () => {
		await show(editing);
		expect(three.tabs.map((t) => tab(t.title).tabIndex)).toEqual([0, -1, -1]);
		fireEvent.click(tab("Offers"));
		expect(three.tabs.map((t) => tab(t.title).tabIndex)).toEqual([-1, 0, -1]);
	});

	it("moves focus with the arrows, wrapping, and with Home and End, without selecting", async () => {
		await show(editing);
		tab("Overview").focus();
		expect(key("Overview", "ArrowRight")).toBe("Offers");
		expect(key("Offers", "ArrowRight")).toBe("Notes");
		expect(key("Notes", "ArrowRight")).toBe("Overview");
		expect(key("Overview", "ArrowLeft")).toBe("Notes");
		expect(key("Notes", "Home")).toBe("Overview");
		expect(key("Overview", "End")).toBe("Notes");
		expect(tab("Overview").getAttribute("aria-selected")).toBe("true");
		expect(tab("Notes").getAttribute("aria-selected")).toBe("false");
	});

	it("swaps the arrows on a right-to-left page", async () => {
		await show(editing, "rtl");
		tab("Overview").focus();
		expect(key("Overview", "ArrowLeft")).toBe("Offers");
		expect(key("Offers", "ArrowRight")).toBe("Overview");
	});
});

describe("the reading tab strip's tree", () => {
	it("is a tab list holding only its tabs", async () => {
		await show(false);
		const list = screen.getByRole("tablist");
		expect([...list.children].map((c) => c.getAttribute("role"))).toEqual(["tab", "tab", "tab"]);
		expect(stops()).toEqual(["Overview"]);
	});
});

describe("the editing tab strip's tree", () => {
	it("has a tab list that owns only the tabs, with the menus and Add tab beside it", async () => {
		await show(true);
		const list = screen.getByRole("tablist");
		const owned = String(list.getAttribute("aria-owns"))
			.split(" ")
			.map((id) => document.querySelector(`#${CSS.escape(id)}`));
		expect(owned).toEqual(three.tabs.map((t) => tab(t.title)));
		expect(list.querySelector("button")).toBeNull();
		const wrapper = tab("Overview").closest(".dd-tabs");
		expect(wrapper?.getAttribute("role")).toBeNull();
		expect(wrapper?.contains(list)).toBe(true);
	});

	it("keeps three Tab stops: the selected tab, its menu, and Add tab", async () => {
		await show(true);
		expect(stops()).toEqual(["Overview", "Tab options for Overview", "Add tab"]);
		fireEvent.click(tab("Notes"));
		expect(stops()).toEqual(["Notes", "Tab options for Notes", "Add tab"]);
		const other = screen.getByRole("button", { name: "Tab options for Offers" });
		expect(other.tabIndex).toBe(-1);
		fireEvent.click(other);
		expect(screen.getByRole("menu")).toBeTruthy();
	});
});
