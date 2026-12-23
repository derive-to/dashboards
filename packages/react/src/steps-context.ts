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
	/** Sends a step's edits as one, and brings a widget it makes into view. */
	send: (commands: readonly CommandBody[]) => void;
	/** Opens what adds a widget, to go under the row this one is on. */
	addBelow: (widget: string) => void;
	toggle: (widget: string) => void;
	/** Opens a widget where its kind is edited. */
	edit: (widget: string) => void;
};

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
			send: (commands) => {
				const { edit, onMade, tab } = latest.current;
				if (commands.length === 0 || edit.busy) return;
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
