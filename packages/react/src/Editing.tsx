import {
	type CommandBody,
	type Doc,
	GRID_COLUMNS,
	type Tab,
	type Widget,
} from "@derive-dashboards/core";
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

/** The bar over a dashboard being edited: who sees the changes, Discard and Publish. */
export function DraftBar({ edit }: { edit: DraftEditor }) {
	const { messages } = useDashboards();
	return (
		<div className="dd-draft-bar" role="status">
			<span>{messages.editing}</span>
			{edit.error === undefined ? null : (
				<span className="dd-draft-error" role="alert">
					{edit.error}
				</span>
			)}
			<button
				type="button"
				className="dd-button dd-quiet"
				disabled={edit.busy}
				onClick={() => void edit.discard()}
			>
				{messages.discard}
			</button>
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

/** A tile's own Edit and Remove, shown while the dashboard is a draft. */
export function TileActions({
	edit,
	widgetId,
	onEdit,
}: {
	edit: DraftEditor;
	widgetId: string;
	onEdit: () => void;
}) {
	const { messages } = useDashboards();
	return (
		<>
			<button type="button" className="dd-tile-rows" disabled={edit.busy} onClick={onEdit}>
				{messages.edit}
			</button>
			<button
				type="button"
				className="dd-tile-rows"
				disabled={edit.busy}
				onClick={() => void edit.apply([{ type: "widget.remove", id: widgetId }])}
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
function saveCommands(
	doc: Doc,
	tab: Tab,
	widget: Widget,
	widgetId: string | undefined,
): CommandBody[] {
	if (widgetId === undefined)
		return [
			{
				type: "widget.add",
				tab: tab.id,
				id: `w${crypto.randomUUID().slice(0, 8)}`,
				widget,
				at: placeFor(tab, widget),
			},
		];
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

/** The widget builder in the dashboard's place: a new widget, or one of the draft's. */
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
	onDone: () => void;
}) {
	const { messages } = useDashboards();
	const initial = widgetId === undefined ? undefined : doc.widgets[widgetId];
	return (
		<WidgetBuilder
			{...(initial === undefined ? {} : { initial })}
			backLabel={doc.meta.title}
			controls={doc.controls}
			saveLabel={widgetId === undefined ? messages.addToDashboard : messages.save}
			onCancel={onDone}
			onSave={(widget) => {
				void edit.apply(saveCommands(doc, tab, widget, widgetId));
				onDone();
			}}
		/>
	);
}
