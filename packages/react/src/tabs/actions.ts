import type { CommandBody, Doc, Tab } from "@derive-to/dashboards-core";
import { useDashboards } from "../context";
import type { DraftEditor } from "../draft";
import {
	addTab,
	freeTitle,
	moveTab,
	neighbourOf,
	newTabId,
	placeTab,
	removeTab,
	renameTab,
} from "./commands";

/** What the strip is drawn from: the dashboard, the tab shown, how to show another, the draft. */
export type StripProps = {
	doc: Doc;
	current: Tab;
	onSelect: (id: string) => void;
	edit: DraftEditor;
	/**
	 * The tabs are another version's (a look at the history while editing): they are shown as a
	 * reader sees them, since a change would be made to the draft, whose tabs are not in sight.
	 */
	readOnly?: boolean;
};

/** What the strip itself keeps: which tab's name is being edited, and where focus goes next. */
type StripState = {
	setRenaming: (id: string | undefined) => void;
	focusTab: (id: string) => void;
};

/**
 * The strip's steps, each one command, worked out from the draft with every edit made, saved
 * yet or not, and sent in its turn. Each resolves to whether its command was applied.
 */
export function useTabSteps(props: StripProps, state: StripState) {
	const { messages } = useDashboards();
	const { current, edit } = props;
	const now = () => edit.made ?? props.doc;
	const send = async (command: CommandBody | undefined) =>
		command !== undefined && (await edit.apply([command]));
	return {
		add: async () => {
			const id = newTabId();
			if (!(await send(addTab(id, freeTitle(now(), messages.newTab))))) return;
			props.onSelect(id);
			state.setRenaming(id);
		},
		rename: async (tab: Tab, text: string, byKey: boolean) => {
			state.setRenaming(undefined);
			if (byKey) state.focusTab(tab.id);
			const command = renameTab(tab, text);
			if (command !== undefined) await edit.apply([command]);
		},
		move: async (tab: Tab, way: -1 | 1) => {
			if (await send(moveTab(now(), tab.id, way))) state.focusTab(tab.id);
		},
		place: (id: string, to: number) => send(placeTab(now(), id, to)),
		remove: async (tab: Tab) => {
			const shown = tab.id === current.id ? neighbourOf(now(), tab.id) : current;
			if (!(await send(removeTab(now(), tab.id))) || shown === undefined) return;
			props.onSelect(shown.id);
			state.focusTab(shown.id);
		},
	};
}

export type TabSteps = ReturnType<typeof useTabSteps>;
