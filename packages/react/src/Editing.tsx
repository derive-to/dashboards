import {
	type CommandBody,
	type Doc,
	freeSpot,
	type Tab,
	type Widget,
} from "@derive-dashboards/core";
import { useState } from "react";
import { WidgetBuilder } from "./builder/WidgetBuilder";
import { useDashboards } from "./context";
import type { DraftEditor } from "./draft";
import { isShifted } from "./marks";

/** Edit for those who may change the dashboard; while editing, + Add widget instead. */
export function EditButton({
	edit,
	canEdit,
	waiting,
	onAdd,
}: {
	edit: DraftEditor;
	canEdit: boolean;
	/** The viewer left a draft open: Edit says it resumes. */
	waiting: boolean;
	onAdd: () => void;
}) {
	const { messages } = useDashboards();
	if (edit.draft === undefined && !canEdit) return null;
	const adding = edit.draft !== undefined;
	return (
		<button
			type="button"
			className="dd-button"
			// Where focus goes when a panel closes with the button that opened it gone.
			data-focus-after=""
			// Busy, it says so but keeps focus: Edit turns into Add widget under the keyboard.
			aria-disabled={edit.busy}
			onClick={() => {
				if (edit.busy) return;
				if (adding) onAdd();
				else void edit.start();
			}}
		>
			{adding ? messages.addWidget : waiting ? messages.resumeEditing : messages.edit}
		</button>
	);
}

/**
 * Discard, asked once in the bar itself: the draft cannot be recovered. A dashboard never
 * published goes with its draft, and the question says so.
 */
export function DiscardButton({ edit, isNew = false }: { edit: DraftEditor; isNew?: boolean }) {
	const { messages } = useDashboards();
	const [asking, setAsking] = useState(false);
	if (!asking)
		return (
			<button
				type="button"
				className="dd-button dd-quiet"
				disabled={edit.busy}
				onClick={() => {
					setAsking(true);
				}}
			>
				{messages.discard}
			</button>
		);
	return (
		<>
			<span>
				{isNew
					? messages.deleteNewAsk
					: messages.discardAsk(edit.draft?.changes.filter((c) => !isShifted(c)).length ?? 0)}
			</span>
			<button
				type="button"
				className="dd-button dd-quiet"
				onClick={() => {
					setAsking(false);
				}}
			>
				{messages.keepEditing}
			</button>
			<button
				type="button"
				className="dd-button dd-danger"
				disabled={edit.busy}
				onClick={() => void edit.discard()}
			>
				{isNew ? messages.deleteNewConfirm : messages.discardConfirm}
			</button>
		</>
	);
}

/** Move up and Move down, shown only where tiles stack; at an end, that one is off. */
function StepButtons(props: {
	busy: boolean;
	title: string;
	onUp: (() => void) | undefined;
	onDown: (() => void) | undefined;
}) {
	const { messages } = useDashboards();
	const step = (
		dir: "up" | "down",
		label: string,
		run: (() => void) | undefined,
		arrow: string,
	) => (
		<button
			type="button"
			className="dd-tile-rows dd-phone-only"
			data-step={dir}
			aria-label={label}
			disabled={run === undefined}
			aria-disabled={props.busy}
			onClick={props.busy ? undefined : run}
		>
			{arrow}
		</button>
	);
	return (
		<>
			{step("up", messages.moveUp(props.title), props.onUp, "↑")}
			{step("down", messages.moveDown(props.title), props.onDown, "↓")}
		</>
	);
}

/**
 * A tile's own Edit and Remove while the dashboard is a draft, named for the tile; at phone
 * width, where tiles stack and there is no grip to drag, Move up and Move down too.
 */
export function TileActions(props: {
	busy: boolean;
	title: string;
	onEdit: () => void;
	onRemove: () => void;
	/** Moves the tile one place in the stacked order; absent at that end. */
	onUp: (() => void) | undefined;
	onDown: (() => void) | undefined;
}) {
	const { messages } = useDashboards();
	return (
		<>
			<StepButtons {...props} />
			<button
				type="button"
				className="dd-tile-rows dd-tile-edit"
				aria-label={messages.editWidget(props.title)}
				aria-disabled={props.busy}
				onClick={props.busy ? undefined : props.onEdit}
			>
				{messages.edit}
			</button>
			<button
				type="button"
				className="dd-tile-rows dd-tile-remove"
				aria-label={messages.removeWidget(props.title)}
				aria-disabled={props.busy}
				onClick={props.busy ? undefined : props.onRemove}
			>
				{messages.remove}
			</button>
		</>
	);
}

/** A new widget's size: a number is small; a chart is half the grid. It goes in the first free spot. */
const placeFor = (tab: Tab, widget: Widget) =>
	freeSpot(tab.layout, widget.kind === "number" ? { w: 3, h: 2 } : { w: 6, h: 4 });

/** The edits that save a built widget: add it to the tab, or change the one being edited. */
function saveCommands(doc: Doc, tab: Tab, widget: Widget, widgetId: string): CommandBody[] {
	if (!(widgetId in doc.widgets))
		return [{ type: "widget.add", tab: tab.id, id: widgetId, widget, at: placeFor(tab, widget) }];
	const before = doc.widgets[widgetId];
	const query = widget.queries["main"];
	return [
		{
			type: "widget.update",
			id: widgetId,
			title: widget.title,
			kind: widget.kind,
			...(widget.display === undefined ? {} : { display: widget.display }),
		},
		...(query === undefined || before?.queries["main"] === query
			? []
			: [{ type: "widget.setQuery" as const, id: widgetId, name: "main", query }]),
	];
}

/**
 * The widget builder in the dashboard's place: a new widget, or one of the draft's. It stays
 * open until the draft has the widget, so a refused save keeps what was built and says why.
 */
export function BuildPage({
	doc,
	tab,
	edit,
	widgetId,
	onDone,
}: {
	doc: Doc;
	tab: Tab;
	edit: DraftEditor;
	widgetId?: string;
	/** With the saved widget's id, or none when cancelled. */
	onDone: (saved?: string) => void;
}) {
	const { messages } = useDashboards();
	const [id] = useState(() => widgetId ?? `w${crypto.randomUUID().slice(0, 8)}`);
	const initial = widgetId === undefined ? undefined : doc.widgets[widgetId];
	return (
		<WidgetBuilder
			{...(initial === undefined ? {} : { initial })}
			backLabel={doc.meta.title}
			controls={doc.controls}
			saveLabel={widgetId === undefined ? messages.addToDashboard : messages.save}
			saving={edit.busy}
			{...(edit.error === undefined ? {} : { error: edit.error })}
			onCancel={() => {
				onDone();
			}}
			onSave={(widget) => {
				const save = async () => {
					if (await edit.apply(saveCommands(doc, tab, widget, id))) onDone(id);
				};
				void save();
			}}
		/>
	);
}
