import type { CommandBody, Doc, Tab } from "@derive-to/dashboards-core";
import { createContext, useMemo, useRef, useState } from "react";
import type { DraftEditor } from "./draft";
import { focusAfterGone } from "./focus-tile";
import { useStable } from "./stable";

/** The tiles picked to change together, on the tab shown. */
export function useSelection(tab: Tab, editing: boolean) {
	const [picked, setPicked] = useState<readonly string[]>([]);
	const here = new Set(tab.layout.map((item) => item.widget));
	// A tile that is gone, or on another tab, is picked no longer.
	const ids = editing ? picked.filter((id) => here.has(id)) : [];
	if (ids.length !== picked.length) setPicked(ids);
	const toggle = useStable((id: string) => {
		setPicked(ids.includes(id) ? ids.filter((other) => other !== id) : [...ids, id]);
	});
	const clear = useStable(() => {
		setPicked([]);
	});
	return { ids, toggle, clear };
}

export type Selection = ReturnType<typeof useSelection>;

/** What a tile's menu calls: the same functions for the board's life. */
export type TileSteps = {
	/** The draft as it is now, or none where nothing may be changed. */
	now: () => { doc: Doc; tab: Tab; selected: readonly string[] } | undefined;
	/**
	 * Sends a step's edits as one, and brings a widget it makes into view. The step is taken of
	 * the draft with every edit made, saved yet or not, so one pressed during a save counts.
	 */
	take: (step: (doc: Doc, tab: Tab) => readonly CommandBody[]) => void;
	/** Opens what adds a widget, to go under the row this one is on. */
	addBelow: (widget: string) => void;
	toggle: (widget: string) => void;
	/** Opens a widget where its kind is edited. */
	edit: (widget: string) => void;
};

/** A tab with every edit made to it, saved yet or not: what the next edit of it starts from. */
export const madeTab = (edit: DraftEditor, tab: Tab): Tab =>
	edit.made?.tabs.find(({ id }) => id === tab.id) ?? tab;

/** The steps of the tiles on the tab shown, of the draft as it is when they run. */
export function useTileSteps(a: {
	doc: Doc;
	tab: Tab;
	edit: DraftEditor;
	selection: Selection;
	onMade: (id: string) => void;
	onAddBelow: (widget: string) => void;
	onEdit: (widget: string) => void;
}): TileSteps {
	const latest = useRef(a);
	latest.current = a;
	const { toggle } = a.selection;
	return useMemo(
		() => ({
			now: () => {
				const { doc, tab, edit, selection } = latest.current;
				return edit.draft === undefined ? undefined : { doc, tab, selected: selection.ids };
			},
			take: (step) => {
				const { doc, edit, onMade, tab } = latest.current;
				const commands = step(edit.made ?? doc, madeTab(edit, tab));
				if (commands.length === 0) return;
				const [made] = commands.flatMap((c) => (c.type === "widget.add" ? [c.id] : []));
				const send = async () => {
					const saved = await edit.apply(commands, () => {
						if (made !== undefined) onMade(made);
					});
					// A tile taken to another tab takes the button that was pressed with it.
					if (saved) focusAfterGone(tab, () => latest.current.tab);
				};
				void send();
			},
			addBelow: (widget) => {
				latest.current.onAddBelow(widget);
			},
			edit: (widget) => {
				latest.current.onEdit(widget);
			},
			toggle,
		}),
		[toggle],
	);
}

export const TileStepsContext = createContext<TileSteps | undefined>(undefined);

/** The draft with every edit made, saved yet or not: what a tile's own controls edit from. */
export const MadeDocContext = createContext<Doc | undefined>(undefined);
