import type { Doc, Tab, Widget } from "@derive-to/dashboards-core";
import { createContext, useContext } from "react";

/**
 * A dashboard's tabs and tiles as its host already knows them (`DashboardProps.shell`): each tile's
 * place, kind and title. The board draws them while it reads the dashboard's document, so the page
 * has its shape at once; no tile is asked for until the document is read.
 */
export type DashboardShell = {
	tabs: readonly Tab[];
	widgets: Readonly<Record<string, Pick<Widget, "kind" | "title" | "description" | "display">>>;
};

/** A shell as a document with no queries, controls or scope: nothing in it can be run. */
export const shellDoc = (shell: DashboardShell): Doc => ({
	specVersion: 1,
	meta: { title: "" },
	tabs: shell.tabs,
	widgets: Object.fromEntries(
		Object.entries(shell.widgets).map(([id, widget]) => [id, { ...widget, queries: {} }]),
	),
	controls: [],
	scope: { bySource: {} },
});

/** True while a board draws its host's shell, before its document is read. */
export const BoardShellContext = createContext(false);

/**
 * Whether the board draws its host's shell: a renderer that draws its widget itself shows only
 * what needs no read until this is false.
 */
export const useBoardShell = () => useContext(BoardShellContext);
