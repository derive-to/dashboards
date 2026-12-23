import {
	type CommandBody,
	freeSpot,
	insertedBelow,
	type KindSize,
	type Tab,
	type Widget,
} from "@derive-to/dashboards-core";

/** The edits that put a new widget on a tab: in its first free spot, or under the row another is on. */
export function addCommands(a: {
	tab: Tab;
	id: string;
	widget: Widget;
	size: KindSize;
	/** The width picked as it was added; its own by default. */
	w?: number | undefined;
	below?: string | undefined;
}): CommandBody[] {
	const { tab, id, widget, below } = a;
	const size = { ...a.size, w: a.w ?? a.size.w };
	const add: CommandBody = {
		type: "widget.add",
		tab: tab.id,
		id,
		widget,
		at: freeSpot(tab.layout, size),
	};
	if (below === undefined || !tab.layout.some((item) => item.widget === below)) return [add];
	const block = [{ widget: id, x: 0, y: 0, ...size }];
	return [
		add,
		{ type: "tab.arrange", id: tab.id, layout: insertedBelow(tab.layout, below, block) },
	];
}
