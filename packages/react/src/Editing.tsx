import {
	type CommandBody,
	type DateRange,
	type Doc,
	GRID_COLUMNS,
	type Tab,
	type Widget,
	widgetEdits,
} from "@derive-to/dashboards-core";
import { type ComponentType, type ReactNode, useState } from "react";
import { addCommands } from "./adding";
import type { WidgetBuilderProps } from "./builder/WidgetBuilder";
import { useDashboards } from "./context";
import type { DraftEditor } from "./draft";
import { viewOf } from "./kinds/made";
import { opensOf } from "./kinds/opens";
import type { KindView } from "./kinds/types";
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

/** Why a draft did not open; one that cannot be read has a panel of its own to say so. */
function NotOpened({ edit }: { edit: DraftEditor }) {
	if (edit.opening || edit.unreadable || edit.error === undefined) return null;
	return (
		<span className="dd-draft-error" role="alert">
			{edit.error}
		</span>
	);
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
			{adding ? null : <NotOpened edit={edit} />}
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
	/** The person is in the tile: Edit is then Done. */
	active?: boolean;
	onEdit: () => void;
	onRemove: () => void;
	/** Moves the tile one place in the stacked order; absent at that end. */
	onUp: (() => void) | undefined;
	onDown: (() => void) | undefined;
	/** The tile's menu, beside its buttons. */
	menu?: ReactNode;
}) {
	const { messages } = useDashboards();
	return (
		<>
			<StepButtons {...props} />
			<button
				type="button"
				className="dd-tile-rows dd-tile-edit"
				aria-label={
					props.active === true ? messages.doneWith(props.title) : messages.editWidget(props.title)
				}
				aria-disabled={props.busy}
				onClick={props.busy ? undefined : props.onEdit}
			>
				{props.active === true ? messages.done : messages.edit}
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
			{props.menu}
		</>
	);
}

/** A new widget's size: a number is small; a chart is half the grid. */
export const sizeFor = (widget: Widget) =>
	widget.kind === "number" ? { w: 3, h: 2 } : { w: 6, h: 4 };

type Size = { w: number; h: number };

/** The edit that gives a widget on the tab another size where it stands; none where it has it. */
function resizeCommands(tab: Tab, id: string, size: Size): CommandBody[] {
	const at = tab.layout.find((item) => item.widget === id);
	if (at === undefined || (at.w === size.w && at.h === size.h)) return [];
	const x = Math.min(at.x, GRID_COLUMNS - size.w);
	return [{ type: "widget.move", id, tab: tab.id, at: { x, y: at.y, ...size } }];
}

/** The edits that save a built widget: add it to the tab, or change the one being edited. */
function saveCommands(at: EditPageProps, id: string, widget: Widget, size?: Size): CommandBody[] {
	const { doc, tab, below, w } = at;
	const before = doc.widgets[id];
	if (before === undefined)
		return addCommands({ tab, id, widget, size: size ?? sizeFor(widget), below, w });
	const edits = widgetEdits(id, before, widget);
	return size === undefined ? edits : [...edits, ...resizeCommands(tab, id, size)];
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

/** What a page that edits one widget is given: a new one of a kind, or one of the draft's. */
export type EditPageProps = {
	doc: Doc;
	tab: Tab;
	edit: DraftEditor;
	widgetId?: string;
	/** The widget whose row a new one goes under; in the first free spot where there is none. */
	below?: string;
	/** The width picked for a new one, in columns. */
	w?: number;
	/** A new widget's kind, where it is a host's own. */
	kind?: string;
	/** What a host adds to the builder, or the page it brings in its place. */
	builder?: BuilderChoice | undefined;
	/** With the saved widget's id, or none when cancelled. */
	onDone: (saved?: string) => void;
};

/** What a host may give the dashboard's own builder. */
export type BuilderOptions = Pick<
	WidgetBuilderProps,
	"extras" | "filters" | "copyJson" | "keptLocked" | "favorites" | "onResult"
>;

/** What a host's own page to build a widget on is given (`builder.page`). */
export type WidgetPageProps = {
	/** The draft the widget is in, or will be. */
	doc: Doc;
	tab: Tab;
	/** The widget's id: a new one's too, so what a host keeps beside it can name it. */
	id: string;
	/** The widget as it is; none for a new one. */
	widget?: Widget;
	saving: boolean;
	/** Why the last save was refused: the page stays open until the draft has the widget. */
	error?: string;
	/** Sends a save whose answer never came again. */
	retrySave?: () => void;
	/** Saves it into the draft, at a size of the host's own (columns of 12, rows) and with what else is the same step. */
	onSave: (widget: Widget, how?: { size?: Size; also?: readonly CommandBody[] }) => void;
	onCancel: () => void;
};

/** What a host adds to the builder, or a page of its own that a widget is built on instead. */
export type BuilderChoice = BuilderOptions | { page: ComponentType<WidgetPageProps> };

/** The pages a host's kinds are edited on, loaded when one is first opened. */
const KindEditPage = lazyPart(async () => (await import("./kinds/EditPages")).KindEditPage);

const kindOf = ({ kind, doc, widgetId }: EditPageProps) =>
	kind ?? (widgetId === undefined ? undefined : doc.widgets[widgetId]?.kind);

/**
 * Whether a widget is built like the library's charts, which may become another: a saved one that
 * reads one query named "main", or none the kit knows, where the host brings the page. A new one
 * begins as its kind starts one, whatever it asks.
 */
const isChart = (view: KindView, { widgetId, builder = {} }: EditPageProps) => {
	const queries = Object.keys(view.kind.queries);
	return (
		widgetId !== undefined &&
		(queries.join() === "main" || (queries.length === 0 && "page" in builder))
	);
};

/** A widget's page, in the dashboard's place: its kind's own, or the builder. */
export function EditPage(props: EditPageProps) {
	const { renderers } = useDashboards();
	const kind = kindOf(props);
	const view = kind === undefined ? undefined : viewOf(renderers[kind]);
	const opens = opensOf(renderers, kind);
	if (view === undefined || opens === "nothing") return <BuildPage {...props} />;
	if (opens === "builder" && isChart(view, props)) return <BuildPage {...props} />;
	return <KindEditPage {...props} view={view} opens={opens} />;
}

/** How the draft's last save is doing, as a widget's page says it. */
const sendingOf = (edit: EditPageProps["edit"]) => ({
	saving: edit.busy,
	...(edit.retrying ? { retrySave: () => void edit.retryApply() } : {}),
	...(edit.error === undefined ? {} : { error: edit.error }),
});

/** A widget with no main query is not the builder's to edit: said, instead of an empty builder. */
function NoMainQuery(props: { title: string; back: string; onBack: () => void }) {
	const { messages } = useDashboards();
	return (
		<div className="dd-builder">
			<button type="button" className="dd-back" onClick={props.onBack}>
				‹ {props.back}
			</button>
			<p className="dd-builder-error" role="alert">
				{messages.noMainQuery(props.title)}
			</p>
		</div>
	);
}

/**
 * The widget builder in the dashboard's place: a new widget, or one of the draft's. It stays
 * open until the draft has the widget, so a refused save keeps what was built and says why.
 */
function BuildPage(props: EditPageProps) {
	const { doc, tab, edit, widgetId, builder = {}, onDone } = props;
	const { messages } = useDashboards();
	const [id] = useState(() => widgetId ?? `w${crypto.randomUUID().slice(0, 8)}`);
	const initial = widgetId === undefined ? undefined : doc.widgets[widgetId];
	const cancel = () => {
		onDone();
	};
	const save: WidgetPageProps["onSave"] = (widget, { size, also = [] } = {}) => {
		void edit.apply([...saveCommands(props, id, widget, size), ...also], () => {
			onDone(id);
		});
	};
	const sending = { ...sendingOf(edit), onCancel: cancel, onSave: save };
	if ("page" in builder) {
		const { page: Page } = builder;
		return (
			<Page
				doc={doc}
				tab={tab}
				id={id}
				{...(initial === undefined ? {} : { widget: initial })}
				{...sending}
			/>
		);
	}
	if (initial !== undefined && initial.queries["main"] === undefined)
		return <NoMainQuery title={initial.title} back={doc.meta.title} onBack={cancel} />;
	return (
		<WidgetBuilder
			{...builder}
			{...(initial === undefined ? {} : { initial })}
			backLabel={doc.meta.title}
			controls={doc.controls}
			{...(initial === undefined ? withRange(startRangeOf(doc, tab)) : {})}
			saveLabel={widgetId === undefined ? messages.addToDashboard : messages.save}
			{...sending}
			onSave={(widget) => {
				save(widget);
			}}
		/>
	);
}
