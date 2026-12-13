import {
	type CommandBody,
	canonical,
	type DateRange,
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

/**
 * Explore, the builder as a page of its own, loaded when it is first shown: a viewer who only
 * reads dashboards never downloads it. It draws nothing on the server or until its code arrives.
 */
export const Explore = lazyPart(async () => (await import("./explore/Explore")).Explore);

export const AddToDashboardPanel = lazyPart(
	async () => (await import("./explore/AddPanel")).AddToDashboardPanel,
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
export const placeFor = (tab: Tab, widget: Widget) =>
	freeSpot(tab.layout, widget.kind === "number" ? { w: 3, h: 2 } : { w: 6, h: 4 });

/** Keep theirs drops whole commands. Give each changed field its own command in one save. */
export function updateCommands(before: Widget, widget: Widget, widgetId: string): CommandBody[] {
	const commands: CommandBody[] = [];
	const update = { type: "widget.update", id: widgetId } as const;
	if (before.title !== widget.title) commands.push({ ...update, title: widget.title });
	const description = widget.description ?? "";
	if ((before.description ?? "") !== description) commands.push({ ...update, description });
	if (before.kind !== widget.kind) commands.push({ ...update, kind: widget.kind });
	const display = widget.display ?? {};
	if (canonical(before.display ?? {}) !== canonical(display)) commands.push({ ...update, display });
	const changed = Object.entries(widget.queries).filter(
		([name, query]) => canonical(before.queries[name] ?? null) !== canonical(query),
	);
	for (const [name, query] of changed)
		commands.push({ type: "widget.setQuery", id: widgetId, name, query });
	return commands;
}

/** The edits that save a built widget: add it to the tab, or change the one being edited. */
function saveCommands(doc: Doc, tab: Tab, widget: Widget, widgetId: string): CommandBody[] {
	const before = doc.widgets[widgetId];
	if (before === undefined)
		return [{ type: "widget.add", tab: tab.id, id: widgetId, widget, at: placeFor(tab, widget) }];
	return updateCommands(before, widget, widgetId);
}

/**
 * The dates a new widget on this tab starts on: the dashboard's own range, else the one most
 * of the tab's widgets read, so a new tile reads what the tiles around it read. None on an
 * empty tab of a dashboard with no range: the builder then starts on its own.
 */
export function startRangeOf(doc: Doc, tab: Tab): DateRange | undefined {
	if (doc.scope.dateRange !== undefined) return doc.scope.dateRange;
	const seen = new Map<string, { range: DateRange; count: number }>();
	for (const item of tab.layout) {
		const range = doc.widgets[item.widget]?.queries["main"]?.time?.range;
		if (range === undefined) continue;
		const key = JSON.stringify(range);
		seen.set(key, { range, count: (seen.get(key)?.count ?? 0) + 1 });
	}
	return [...seen.values()].toSorted((a, b) => b.count - a.count)[0]?.range;
}

const withRange = (range: DateRange | undefined) =>
	range === undefined ? {} : { startRange: range };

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
			{...(initial === undefined ? withRange(startRangeOf(doc, tab)) : {})}
			saveLabel={widgetId === undefined ? messages.addToDashboard : messages.save}
			saving={edit.busy}
			{...(edit.retrying ? { retrySave: () => void edit.retryApply() } : {})}
			{...(edit.error === undefined ? {} : { error: edit.error })}
			onCancel={cancel}
			onSave={(widget) => {
				const commands = saveCommands(doc, tab, widget, id);
				const done = () => {
					onDone(id);
				};
				if (commands.length === 0) done();
				else void edit.apply(commands, done);
			}}
		/>
	);
}
