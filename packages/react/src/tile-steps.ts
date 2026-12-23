import {
	arrangeCommands,
	type CommandBody,
	type Doc,
	duplicateCommands,
	GRID_COLUMNS,
	type LayoutItem,
	layoutRows,
	rowEvened,
	rowsMoved,
	stackedUnder,
	type Tab,
	toTabCommands,
	widened,
} from "@derive-to/dashboards-core";

// What a tile's menu and the bar over several of them do, one owner for both: each step is one
// edit of the draft, so one step to undo, however many tiles it is of.

export type TileStep =
	| { do: "duplicate" | "even" | "remove" }
	| { do: "width"; w: number }
	| { do: "stack"; side: "left" | "right" }
	| { do: "row"; by: -1 | 1 }
	| { do: "tab"; to: string };

/** The widths a tile is given by name: parts of the grid that divide it. */
export const WIDTHS = [3, 4, 6, GRID_COLUMNS] as const;

const each = (
	tab: Tab,
	widgets: readonly string[],
	change: (layout: LayoutItem[], id: string) => LayoutItem[],
) =>
	arrangeCommands(
		tab,
		widgets.reduce<LayoutItem[]>((layout, id) => change(layout, id), [...tab.layout]),
	);

const copyId = (id: string) => [id, `w${crypto.randomUUID().slice(0, 8)}`] as const;

/** The edits a step makes of these widgets; none where it would change nothing. */
export function stepOf(
	doc: Doc,
	tab: Tab,
	picked: readonly string[],
	step: TileStep,
): CommandBody[] {
	const widgets = picked.filter((id) => Object.hasOwn(doc.widgets, id));
	switch (step.do) {
		case "remove":
			return widgets.map((id) => ({ type: "widget.remove", id }));
		case "duplicate":
			return duplicateCommands(doc, tab, new Map(widgets.map((id) => copyId(id))));
		case "even":
			return each(tab, widgets, (layout, id) => rowEvened(layout, id) ?? layout);
		case "width":
			return each(tab, widgets, (layout, id) => widened(layout, id, step.w));
		case "stack":
			return each(tab, widgets, (layout, id) => stackedUnder(layout, id, step.side) ?? layout);
		case "row":
			return arrangeCommands(tab, rowsMoved(tab.layout, widgets, step.by));
		case "tab":
			return toTabCommands(doc, tab.id, widgets, step.to);
	}
}

/** What a tile's menu offers it, as the tab is now. */
export type Offers = {
	width: number;
	/** Other tiles stand beside it, so the row can be shared out evenly. */
	even: boolean;
	/** A tile stands on that side, to be put under. */
	left: boolean;
	right: boolean;
	up: boolean;
	down: boolean;
	tabs: readonly { id: string; title: string }[];
};

/** What the menu of one tile offers. */
export function offersOf(doc: Doc, tab: Tab, widget: string): Offers {
	const rows = layoutRows(tab.layout);
	const at = rows.findIndex((row) => row.some((item) => item.widget === widget));
	return {
		width: tab.layout.find((item) => item.widget === widget)?.w ?? 0,
		even: (rows[at]?.length ?? 0) > 1 && rowEvened(tab.layout, widget) !== undefined,
		left: stackedUnder(tab.layout, widget, "left") !== undefined,
		right: stackedUnder(tab.layout, widget, "right") !== undefined,
		up: at > 0,
		down: at < rows.length - 1,
		tabs: otherTabs(doc, tab),
	};
}

/** The tabs a tile can be moved to. */
export const otherTabs = (doc: Doc, tab: Tab) =>
	doc.tabs.filter(({ id }) => id !== tab.id).map(({ id, title }) => ({ id, title }));
