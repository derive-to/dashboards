import {
	type CommandBody,
	type Doc,
	freeSpot,
	type Tab,
	type Widget,
} from "@derive-to/dashboards-core";
import { useState } from "react";
import { useDashboards } from "./context";
import type { DraftEditor } from "./draft";
import { lazyPart } from "./lazy";

/**
 * The widget builder, loaded when an editor first opens it: a viewer who only reads never
 * downloads it. The package exports this one, so a bundler keeps it out of the first load.
 */
export const WidgetBuilder = lazyPart(
	async () => (await import("./builder/WidgetBuilder")).WidgetBuilder,
);

/** Edit for those who may change the dashboard; while editing, + Add widget instead. */
function editAction(
	adding: boolean,
	waiting: boolean,
	opening: boolean,
	messages: ReturnType<typeof useDashboards>["messages"],
) {
	if (adding) return messages.addWidget;
	if (opening) return messages.openingEditor;
	return waiting ? messages.resumeEditing : messages.edit;
}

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
	const busy = edit.opening || edit.busy || edit.retrying;
	const action = editAction(adding, waiting, edit.opening, messages);
	return (
		<>
			<button
				type="button"
				className={adding ? "dd-button dd-primary" : "dd-button"}
				// Where focus goes when a panel closes with the button that opened it gone.
				data-focus-after=""
				// Edit turns into Add widget under the keyboard. Keep the same focusable button.
				aria-disabled={busy}
				onClick={() => {
					if (busy) return;
					if (adding) onAdd();
					else void edit.start();
				}}
			>
				{action}
			</button>
			<span className="dd-sr-only" role="status">
				{edit.opening ? messages.openingEditor : ""}
			</span>
			{!adding && !edit.opening && edit.error !== undefined ? (
				<span className="dd-draft-error" role="alert">
					{edit.error}
				</span>
			) : null}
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
	const query = widget.queries.main;
	return [
		{
			type: "widget.update",
			id: widgetId,
			title: widget.title,
			// Said either way: an empty one removes a description the widget had.
			description: widget.description ?? "",
			kind: widget.kind,
			...(widget.display === undefined ? {} : { display: widget.display }),
		},
		...(query === undefined || before?.queries.main === query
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
	const cancel = () => {
		onDone();
	};
	// A widget with no main query is not the builder's to edit: say so instead of an empty builder.
	if (initial !== undefined && initial.queries["main"] === undefined)
		return (
			<div className="dd-builder">
				<button type="button" className="dd-back" onClick={cancel}>
					‹ {doc.meta.title}
				</button>
				<p className="dd-builder-error" role="alert">
					{messages.noMainQuery(initial.title)}
				</p>
			</div>
		);
	return (
		<WidgetBuilder
			{...(initial === undefined ? {} : { initial })}
			backLabel={doc.meta.title}
			controls={doc.controls}
			saveLabel={widgetId === undefined ? messages.addToDashboard : messages.save}
			saving={edit.busy}
			{...(edit.retrying ? { retrySave: () => void edit.retryApply() } : {})}
			{...(edit.error === undefined ? {} : { error: edit.error })}
			onCancel={cancel}
			onSave={(widget) => {
				void edit.apply(saveCommands(doc, tab, widget, id), () => {
					onDone(id);
				});
			}}
		/>
	);
}
