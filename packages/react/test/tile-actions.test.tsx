import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
	type Components,
	Dashboard,
	DashboardsProvider,
	ENGLISH,
	type TileActionsMenuProps,
	type TileMenuProps,
} from "../src/index";
import { fakeClient } from "./fake";
import { rule, theme } from "./stylesheet";

// What a reader can do with a tile, one list for its buttons, for the one menu a narrow tile
// folds them into, and for a host's own menu.

afterEach(cleanup);

const board = (components?: Partial<Components>) => (
	<DashboardsProvider client={fakeClient([])} locale="en-US" {...(components && { components })}>
		<Dashboard id="default:acme" />
	</DashboardsProvider>
);
const drawn = () => screen.findByText("1,234");
const tile = (id: string) =>
	document.querySelector<HTMLElement>(`.dd-tile[data-widget="${id}"]`) ?? document.body;

describe("a narrow tile's actions", () => {
	it("are one menu, which opens the rows behind the tile as its button does", async () => {
		render(board());
		await drawn();
		const more = within(tile("open")).getByRole("button", {
			name: ENGLISH.tileOptions("Open tasks"),
		});
		fireEvent.click(more);
		const menu = await screen.findByRole("menu", { name: ENGLISH.tileOptions("Open tasks") });
		const items = within(menu).getAllByRole("menuitem");
		expect(items.map((item) => item.textContent)).toEqual([ENGLISH.rows, ENGLISH.csv]);
		fireEvent.click(within(menu).getByText(ENGLISH.rows));
		expect(screen.queryByRole("menu")).toBeNull();
		expect(await screen.findByRole("dialog")).toBeTruthy();
	});

	it("open with the arrow down, and Tab leaves them for what follows the button", async () => {
		render(board());
		await drawn();
		const name = ENGLISH.tileOptions("Open tasks");
		const more = within(tile("open")).getByRole("button", { name });
		more.focus();
		fireEvent.keyDown(more, { key: "ArrowDown" });
		const menu = await screen.findByRole("menu", { name });
		fireEvent.keyDown(within(menu).getByText(ENGLISH.csv), { key: "Tab" });
		expect(screen.queryByRole("menu")).toBeNull();
		expect(document.activeElement).toBe(more);
	});

	it("take the buttons' place in the theme only there", () => {
		expect(rule(".dd-tile-more")).toContain("display: none");
		const narrow = theme.slice(theme.indexOf("@container dd-tile-head (max-width: 260px)"));
		expect(narrow.slice(0, 260)).toMatch(/\[data-folds\][^}]*display: none/u);
		expect(narrow.slice(0, 260)).toMatch(/\.dd-tile-more \{\s*display: inline-block/u);
	});
});

describe("a host's tile menu", () => {
	it("is handed the tile's actions and the rows its CSV holds, and is the tile's one menu", async () => {
		const given = new Map<string, TileActionsMenuProps>();
		const TileActionsMenu = (props: TileActionsMenuProps) => {
			given.set(props.widgetId, props);
			return null;
		};
		render(board({ TileActionsMenu }));
		await drawn();
		expect(given.get("open")?.actions.map((action) => action.id)).toEqual(["rows", "csv"]);
		expect(given.get("byStatus")?.exportRows?.()).toEqual([
			["Status", "Tasks"],
			["open", "3"],
			[ENGLISH.total, "3"],
		]);
		// A refused tile has nothing to open or to save.
		expect(given.get("revenue")?.actions).toEqual([]);
		expect(given.get("revenue")?.exportRows).toBeUndefined();
		expect(document.querySelectorAll(".dd-tile-more")).toHaveLength(0);
	});

	it("that does not list the tile's actions leaves them their own menu on a narrow tile", async () => {
		const TileMenu = (props: TileMenuProps) => <span>own {props.widgetId}</span>;
		render(board({ TileMenu }));
		await drawn();
		expect(within(tile("open")).getByText("own open")).toBeTruthy();
		expect(tile("open").querySelectorAll(".dd-tile-more")).toHaveLength(1);
	});
});
