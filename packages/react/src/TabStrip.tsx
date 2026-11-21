import type { CommandBody, Doc, Tab } from "@derive-to/dashboards-core";
import { useState } from "react";
import { useDashboards } from "./context";
import { type StripProps, type TabSteps, useTabSteps } from "./tabs/actions";
import { moveTab, removeTab } from "./tabs/commands";
import { useFocusTab } from "./tabs/focus";
import { NameField } from "./tabs/NameField";
import { type TabActions, TabMenu } from "./tabs/TabMenu";

/** The tabs as a reader sees them: hidden when there is only one. */
function ReadTabs({ doc, current, onSelect }: Pick<StripProps, "doc" | "current" | "onSelect">) {
	if (doc.tabs.length < 2) return null;
	return (
		<div className="dd-tabs" role="tablist">
			{doc.tabs.map((t) => (
				<button
					key={t.id}
					type="button"
					role="tab"
					aria-selected={t.id === current.id}
					onClick={() => {
						onSelect(t.id);
					}}
				>
					{t.title}
				</button>
			))}
		</div>
	);
}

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

/**
 * One tab while editing: its name (a field while it is renamed, double-click or Rename to
 * start) and, beside it rather than inside it, the button that opens its menu.
 */
function EditTab(props: {
	tab: Tab;
	strip: StripProps;
	steps: TabSteps;
	renaming: { on: boolean; set: (id: string | undefined) => void; cancel: () => void };
}) {
	const { tab, strip, steps, renaming } = props;
	const busy = strip.edit.busy;
	const startRename = () => {
		if (!busy) renaming.set(tab.id);
	};
	return (
		<div className="dd-tab" role="presentation">
			{renaming.on ? (
				<NameField
					title={tab.title}
					onCommit={(text, byKey) => void steps.rename(tab, text, byKey)}
					onCancel={renaming.cancel}
				/>
			) : (
				<button
					type="button"
					role="tab"
					data-tab={tab.id}
					aria-selected={tab.id === strip.current.id}
					onClick={() => {
						strip.onSelect(tab.id);
					}}
					onDoubleClick={startRename}
				>
					{tab.title}
				</button>
			)}
			<TabMenu tab={tab} busy={busy} actions={actionsFor(strip.doc, tab, steps, startRename)} />
		</div>
	);
}

/** After the last tab: adds one, named so no tab shares its name, and opens its name to edit. */
function AddTab({ busy, onAdd }: { busy: boolean; onAdd: () => void }) {
	const { messages } = useDashboards();
	return (
		<button
			type="button"
			className="dd-tab-add"
			aria-disabled={busy}
			onClick={() => {
				if (!busy) onAdd();
			}}
		>
			<span aria-hidden>+</span>
			{messages.addTab}
		</button>
	);
}

/** The tabs while editing: always shown, so a second can be added, each with its menu. */
function EditTabs(props: StripProps) {
	const { strip, focusTab } = useFocusTab();
	const [renaming, setRenaming] = useState<string>();
	const steps = useTabSteps(props, { setRenaming, focusTab });
	const rename = (id: string) => ({
		on: renaming === id,
		set: setRenaming,
		cancel: () => {
			setRenaming(undefined);
			focusTab(id);
		},
	});
	return (
		<div ref={strip} className="dd-tabs" role="tablist" data-editing="true">
			{props.doc.tabs.map((tab) => (
				<EditTab key={tab.id} tab={tab} strip={props} steps={steps} renaming={rename(tab.id)} />
			))}
			<AddTab busy={props.edit.busy} onAdd={() => void steps.add()} />
		</div>
	);
}

/**
 * The tab strip. A reader sees the tabs (none for one tab); an editor can also add a tab, and
 * rename, move or remove each one from its menu. Every change is a draft command, so Undo,
 * Redo and the review list cover it.
 */
export function TabStrip(props: StripProps) {
	const reading = props.edit.draft === undefined || props.readOnly === true;
	return reading ? <ReadTabs {...props} /> : <EditTabs {...props} />;
}
