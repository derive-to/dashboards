import type { CommandBody, Doc, Tab } from "@derive-to/dashboards-core";
import { useId, useState } from "react";
import { useDashboards } from "../context";
import { type StripProps, type TabSteps, useTabSteps } from "./actions";
import { moveTab, nameProblem, removeTab } from "./commands";
import { useTabDrag } from "./drag";
import { useFocusTab } from "./focus";
import { onTabKey } from "./keys";
import { NameField } from "./NameField";
import { type TabActions, TabMenu } from "./TabMenu";

/** What a tab's menu offers, each a step of the strip's; a step that cannot apply is left out. */
function actionsFor(doc: Doc, tab: Tab, steps: TabSteps, rename: () => void): TabActions {
	const step = (possible: CommandBody | undefined, run: () => Promise<void>) =>
		possible === undefined ? undefined : () => void run();
	return {
		rename,
		left: step(moveTab(doc, tab.id, -1), () => steps.move(tab, -1)),
		right: step(moveTab(doc, tab.id, 1), () => steps.move(tab, 1)),
		remove: step(removeTab(doc, tab.id), () => steps.remove(tab)),
	};
}

/** How one tab is drawn while editing: its id, and its name while it is being edited. */
type TabPlace = {
	id: string;
	renaming: boolean;
	setRenaming: (id: string | undefined) => void;
	cancel: () => void;
	/** Beside it, the side a dragged tab would land on. */
	drop: "before" | "after" | undefined;
	dragging: boolean;
	drag: ReturnType<ReturnType<typeof useTabDrag>["handlers"]>;
};

/**
 * One tab while editing: its name (a field while it is renamed, double-click or Rename to
 * start) and, beside it rather than inside it, the button that opens its menu. Of the tab and
 * the menu only the selected tab's are in the Tab order; another tab's menu is reached by
 * selecting that tab first, and stays a press away for a pointer.
 */
function EditTab(props: { tab: Tab; strip: StripProps; steps: TabSteps; place: TabPlace }) {
	const { tab, strip, steps, place } = props;
	const selected = tab.id === strip.current.id;
	const startRename = () => {
		place.setRenaming(tab.id);
	};
	return (
		<div
			className="dd-tab"
			role="presentation"
			data-dragging={place.dragging || undefined}
			data-drop={place.drop}
		>
			{place.renaming ? (
				<NameField
					title={tab.title}
					check={(text) => nameProblem(strip.doc, tab, text)}
					onCommit={(text, byKey) => void steps.rename(tab, text, byKey)}
					onCancel={place.cancel}
				/>
			) : (
				<button
					type="button"
					role="tab"
					id={place.id}
					data-tab={tab.id}
					aria-selected={selected}
					tabIndex={selected ? 0 : -1}
					{...place.drag}
					onClick={() => {
						strip.onSelect(tab.id);
					}}
					onDoubleClick={startRename}
				>
					{tab.title}
				</button>
			)}
			<TabMenu tab={tab} stop={selected} actions={actionsFor(strip.doc, tab, steps, startRename)} />
		</div>
	);
}

/** After the last tab: adds one, named so no tab shares its name, and opens its name to edit. */
function AddTab({ onAdd }: { onAdd: () => void }) {
	const { messages } = useDashboards();
	return (
		<button type="button" className="dd-tab-add" onClick={onAdd}>
			<span aria-hidden>+</span>
			{messages.addTab}
		</button>
	);
}

/**
 * The tabs while editing: always shown, so a second can be added, each with its menu. A tab
 * list may own only tabs, so the list is an element of its own that owns the tabs by id, and
 * the row that draws them beside their menus and Add tab has no role.
 */
export function EditTabs(props: StripProps) {
	const { strip, focusTab } = useFocusTab();
	const [renaming, setRenaming] = useState<string>();
	const steps = useTabSteps(props, { setRenaming, focusTab });
	const ids = useId();
	const { drag, handlers } = useTabDrag(strip, (id, to) => void steps.place(id, to));
	const others = props.doc.tabs.filter((tab) => tab.id !== drag?.id);
	/** The tab a dragged one would land beside, and on which side of it. */
	const next = drag === undefined ? undefined : others[drag.to];
	const landing = drag === undefined ? undefined : (next ?? others.at(-1))?.id;
	const side = next === undefined ? "after" : "before";
	const place = (id: string): TabPlace => ({
		id: `${ids}${id}`,
		renaming: renaming === id,
		setRenaming,
		cancel: () => {
			setRenaming(undefined);
			focusTab(id);
		},
		drop: landing === id ? side : undefined,
		dragging: drag?.id === id,
		drag: handlers(id),
	});
	const owned = props.doc.tabs.filter((tab) => tab.id !== renaming);
	return (
		// biome-ignore lint/a11y/noStaticElementInteractions: the keys come from the tabs inside, which are buttons; the row itself is never focused.
		<div ref={strip} className="dd-tabs" data-editing="true" onKeyDown={onTabKey}>
			<div
				className="dd-tabs-list"
				role="tablist"
				aria-owns={owned.map((tab) => place(tab.id).id).join(" ")}
			/>
			{props.doc.tabs.map((tab) => (
				<EditTab key={tab.id} tab={tab} strip={props} steps={steps} place={place(tab.id)} />
			))}
			<AddTab onAdd={() => void steps.add()} />
		</div>
	);
}
