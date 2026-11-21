import type { CommandBody, Doc, Tab } from "@derive-to/dashboards-core";
import { useDashboards } from "../context";
import type { DraftEditor } from "../draft";
import {
	addTab,
	freeTitle,
	moveTab,
	neighbourOf,
	newTabId,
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
 * The strip's steps, each one command. A step asked for while a request runs sends nothing,
 * as its button says; each resolves to whether its command was applied.
 */
export function useTabSteps(props: StripProps, state: StripState) {
	const { messages } = useDashboards();
	const { doc, current, edit } = props;
	const send = async (command: CommandBody | undefined) =>
		command !== undefined && !edit.busy && (await edit.apply([command]));
	return {
		add: async () => {
			const id = newTabId();
			if (!(await send(addTab(id, freeTitle(doc, messages.newTab))))) return;
			props.onSelect(id);
			state.setRenaming(id);
		},
		/** A rename is never dropped for a request still running: it waits its turn behind it. */
		rename: async (tab: Tab, text: string, byKey: boolean) => {
			state.setRenaming(undefined);
			if (byKey) state.focusTab(tab.id);
			const command = renameTab(tab, text);
			if (command !== undefined) await edit.apply([command]);
		},
		move: async (tab: Tab, way: -1 | 1) => {
			if (await send(moveTab(doc, tab.id, way))) state.focusTab(tab.id);
		},
		remove: async (tab: Tab) => {
			const shown = tab.id === current.id ? neighbourOf(doc, tab.id) : current;
			if (!(await send(removeTab(doc, tab.id))) || shown === undefined) return;
			props.onSelect(shown.id);
			state.focusTab(shown.id);
		},
	};
}

export type TabSteps = ReturnType<typeof useTabSteps>;
