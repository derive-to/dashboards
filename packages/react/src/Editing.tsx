import {
	type CommandBody,
	type Doc,
	GRID_COLUMNS,
	type Tab,
	type Widget,
} from "@derive-dashboards/core";
import { useState } from "react";
import { WidgetBuilder } from "./builder/WidgetBuilder";
import { useDashboards } from "./context";
import type { DraftEditor } from "./draft";

/** Edit for those who may change the dashboard; while editing, + Add widget instead. */
export function EditButton({
	edit,
	canEdit,
	onAdd,
}: {
	edit: DraftEditor;
	canEdit: boolean;
	onAdd: () => void;
}) {
	const { messages } = useDashboards();
	if (edit.draft === undefined && !canEdit) return null;
	const adding = edit.draft !== undefined;
	return (
		<button
			type="button"
			className="dd-button"
			disabled={edit.busy}
			onClick={adding ? onAdd : () => void edit.start()}
		>
			{adding ? messages.addWidget : messages.edit}
		</button>
	);
}

/** Discard, asked once in the bar itself: the draft cannot be recovered. */
function DiscardButton({ edit }: { edit: DraftEditor }) {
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
			<span>{messages.discardAsk}</span>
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
				{messages.discard}
			</button>
		</>
	);
}

/** The bar over a dashboard being edited: who sees the changes, Undo after a removal, Discard and Publish. */
export function DraftBar({ edit }: { edit: DraftEditor }) {
	const { messages } = useDashboards();
	return (
		<div className="dd-draft-bar">
			<span role="status">
				{edit.removed === undefined ? messages.editing : messages.removedWidget(edit.removed.title)}
			</span>
			{edit.removed === undefined ? null : (
				<button
					type="button"
					className="dd-button dd-quiet"
					disabled={edit.busy}
					onClick={() => void edit.undo()}
				>
					{messages.undo}
				</button>
			)}
			{edit.error === undefined ? null : (
				<span className="dd-draft-error" role="alert">
					{edit.error}
				</span>
			)}
			<DiscardButton edit={edit} />
			<button
				type="button"
				className="dd-button dd-primary"
				disabled={edit.busy}
				onClick={() => void edit.publish()}
			>
				{messages.publish}
			</button>
		</div>
	);
}

/** A tile's own Edit and Remove while the dashboard is a draft, named for the tile. */
export function TileActions({
	edit,
	widgetId,
	title,
	onEdit,
}: {
	edit: DraftEditor;
	widgetId: string;
	title: string;
	onEdit: () => void;
}) {
	const { messages } = useDashboards();
	return (
		<>
			<button
				type="button"
				className="dd-tile-rows"
				aria-label={messages.editWidget(title)}
				disabled={edit.busy}
				onClick={onEdit}
			>
				{messages.edit}
			</button>
			<button
				type="button"
				className="dd-tile-rows dd-tile-remove"
				aria-label={messages.removeWidget(title)}
				disabled={edit.busy}
				onClick={() => void edit.remove(widgetId)}
			>
				{messages.remove}
			</button>
		</>
	);
}

const overlaps = (
	a: { x: number; y: number; w: number; h: number },
	b: { x: number; y: number; w: number; h: number },
) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/**
 * Where a new widget goes: the first free spot from the top of the tab's last row, left to
 * right, so it sits beside the last widget when there is room and below it when not. A number
 * is small; a chart is half the grid.
 */
function placeFor(tab: Tab, widget: Widget) {
	const size = widget.kind === "number" ? { w: 3, h: 2 } : { w: 6, h: 4 };
	const from = Math.max(0, ...tab.layout.map((item) => item.y));
	for (let y = from; ; y += 1)
		for (let x = 0; x + size.w <= GRID_COLUMNS; x += 1) {
			const at = { x, y, ...size };
			if (!tab.layout.some((item) => overlaps(item, at))) return at;
		}
}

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
