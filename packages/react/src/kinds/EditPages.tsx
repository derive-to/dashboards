import {
	type KindSize,
	type StoredQuery,
	TITLE_MOST,
	type Widget,
	widgetEdits,
} from "@derive-to/dashboards-core";
import { type ReactNode, Suspense, useRef, useState } from "react";
import { addCommands } from "../adding";
import { type BuilderState, emptyBuilder } from "../builder/base";
import { useEscapeToLeave } from "../builder/escape";
import { SlotsContext } from "../builder/slots";
import { useDashboards } from "../context";
import { type EditPageProps, startRangeOf, WidgetBuilder } from "../Editing";
import { ENGLISH } from "../english";
import { Loading, Refused } from "../StateSaid";
import { TileBoundary } from "../tile-boundary";
import { kindName, startOf } from "./opens";
import type { KindView, Update } from "./types";
import { useOptions } from "./useOptions";

// The pages a host's kind is edited on: the query builder, for each query it names, or the
// kind's own Editor. Both start from the widget as it is, or from what the kind starts one as,
// and save only what changed.

type KindPageProps = EditPageProps & { view: KindView };

/** The widget a page edits, its id, and how it is saved. */
function useEdited({ doc, tab, edit, widgetId, below, w, view, onDone }: KindPageProps) {
	const { context, messages } = useDashboards();
	const [id] = useState(() => widgetId ?? `w${crypto.randomUUID().slice(0, 8)}`);
	const before = widgetId === undefined ? undefined : doc.widgets[widgetId];
	const [start] = useState<{ widget: Widget; size?: KindSize; titled: boolean }>(() =>
		before === undefined
			? startOf(view, { scope: doc.scope, tab: tab.id, context, messages })
			: { widget: before, titled: true },
	);
	const save = (widget: Widget) => {
		const size = start.size ?? { w: 6, h: 4 };
		const commands =
			before === undefined
				? addCommands({ tab, id, widget, size, below, w })
				: widgetEdits(id, before, widget);
		void edit.apply(commands, () => {
			onDone(id);
		});
	};
	return { start: start.widget, titled: start.titled, isNew: before === undefined, save };
}

/** The builder on one query of a widget: the others are the page's to keep. */
function slotState(widget: Widget, query: StoredQuery | undefined, titled: boolean): BuilderState {
	const { kind, title, description, display } = widget;
	return {
		title: titled ? title : "",
		titleSet: titled,
		kind,
		kindSet: true,
		query,
		...(description === undefined ? {} : { description }),
		...(display === undefined ? {} : { display }),
	};
}

/** What the queries of one widget share: moving to another takes them along. */
const shared = ({ title, titleSet, description, display }: BuilderState) => ({
	title,
	titleSet,
	...(description === undefined ? {} : { description }),
	...(display === undefined ? {} : { display }),
});

/** The widget the builder's states make, or none while a query its kind needs is missing. */
function wholeOf(
	view: KindView,
	start: Widget,
	at: { states: Readonly<Record<string, BuilderState>>; state: BuilderState; named: string },
): Widget | undefined {
	const { kind } = view;
	const names = Object.keys(kind.queries);
	const made = names.flatMap((name) => {
		const query = at.states[name]?.query;
		return query === undefined ? [] : [[name, query] as const];
	});
	const queries = Object.fromEntries([
		...Object.entries(start.queries).filter(([name]) => !names.includes(name)),
		...made,
	]);
	if (names.some((name) => kind.queries[name] === "required" && queries[name] === undefined))
		return undefined;
	const { description: _said, display: _was, ...kept } = start;
	const { title, description, display = {} } = at.state;
	return {
		...kept,
		title: title === "" && kind.title !== "optional" ? at.named : title,
		queries,
		...(description === undefined || description === "" ? {} : { description }),
		...(Object.keys(display).length === 0 ? {} : { display }),
	};
}

/** The query builder for a host's kind: one query at a time, by the names its kind gives them. */
export function KindBuildPage(props: KindPageProps) {
	const { doc, tab, edit, view, onDone } = props;
	const { messages } = useDashboards();
	const { start, titled, isNew, save } = useEdited(props);
	const names = Object.keys(view.kind.queries);
	// A kind of one query named "main" is a chart like the library's: the builder may make it another.
	const isChart = names.join() === "main";
	const [slot, setSlot] = useState(names[0] ?? "main");
	const [states, setStates] = useState<Readonly<Record<string, BuilderState>>>(() =>
		Object.fromEntries(names.map((name) => [name, slotState(start, start.queries[name], titled)])),
	);
	const range = startRangeOf(doc, tab);
	const state = {
		...(states[slot] ?? emptyBuilder()),
		...(isChart ? { base: start } : {}),
		...(range === undefined ? {} : { startRange: range }),
	};
	const slots = {
		names,
		slot,
		pick: (name: string) => {
			setStates((now) => {
				const to = now[name] ?? emptyBuilder();
				const { description: _said, display: _was, ...rest } = to;
				return { ...now, [name]: { ...rest, ...shared(state) } };
			});
			setSlot(name);
		},
		whole: (at: BuilderState) =>
			wholeOf(view, start, {
				states: { ...states, [slot]: at },
				state: at,
				named: kindName(view, messages),
			}),
	};
	return (
		<SlotsContext.Provider value={isChart ? undefined : slots}>
			<WidgetBuilder
				key={slot}
				{...props.builder}
				state={state}
				onStateChange={(next) => {
					setStates((now) => ({ ...now, [slot]: next }));
				}}
				backLabel={doc.meta.title}
				controls={doc.controls}
				saveLabel={isNew ? messages.addToDashboard : messages.save}
				saving={edit.busy}
				{...(edit.retrying ? { retrySave: () => void edit.retryApply() } : {})}
				{...(edit.error === undefined ? {} : { error: edit.error })}
				onCancel={() => {
					onDone();
				}}
				onSave={save}
			/>
		</SlotsContext.Provider>
	);
}

/** A widget's options with some set and some left out. */
function changed(display: Widget["display"], ...[set, how]: Parameters<Update<object>>) {
	const next = { ...display, ...set } as Record<string, unknown>;
	const gone: readonly string[] = how?.remove ?? [];
	return Object.fromEntries(
		Object.entries(next).filter(([key, value]) => value !== undefined && !gone.includes(key)),
	);
}

/** The page's title, Cancel and Save, round a kind's own Editor. */
function Head(props: {
	title: string;
	onTitle: (title: string) => void;
	onCancel: () => void;
	onSave: () => void;
	saveLabel: string;
	off: boolean;
}) {
	const { messages } = useDashboards();
	return (
		<header className="dd-builder-header">
			<input
				className="dd-builder-title"
				aria-label={messages.widgetTitle}
				placeholder={messages.untitledWidget}
				maxLength={TITLE_MOST}
				value={props.title}
				onChange={(event) => {
					props.onTitle(event.target.value);
				}}
			/>
			<button
				type="button"
				className="dd-button dd-quiet"
				data-builder-cancel=""
				onClick={props.onCancel}
			>
				{messages.cancel}
			</button>
			<button
				type="button"
				className="dd-button dd-primary"
				disabled={props.off}
				onClick={props.onSave}
			>
				{props.saveLabel}
			</button>
		</header>
	);
}

/** What a page's Editor is given, over the widget the page holds. */
function useEditorProps(props: KindPageProps, held: ReturnType<typeof useHeld>) {
	const { context, messages, locale, percentPlaces } = useDashboards();
	const { widget, setWidget } = held;
	return {
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- `kindView` tied the view to its kind's context; the provider holds the host's own
		context: context as never,
		messages,
		...(locale === undefined ? {} : { locale }),
		...(percentPlaces === undefined ? {} : { percentPlaces }),
		scope: props.doc.scope,
		queries: widget.queries,
		update: (...change: Parameters<Update<object>>) => {
			setWidget((now) => ({ ...now, display: changed(now.display, ...change) }));
		},
		setQuery: (name: string, query: StoredQuery) => {
			setWidget((now) => ({ ...now, queries: { ...now.queries, [name]: query } }));
		},
		removeQuery: (name: string) => {
			setWidget((now) => {
				const { [name]: _gone, ...queries } = now.queries;
				return { ...now, queries };
			});
		},
	};
}

function useHeld(start: Widget) {
	const [widget, setWidget] = useState(start);
	return { widget, setWidget };
}

/** A widget to save: with no display where it has no options. */
function tidy(widget: Widget): Widget {
	const { display = {}, ...rest } = widget;
	return Object.keys(display).length === 0 ? rest : { ...rest, display };
}

/** The page a kind brings to edit one in (`Editor`), with the title, Save and Cancel round it. */
export function KindPage(props: KindPageProps) {
	const { doc, edit, view, onDone } = props;
	const { messages, onError } = useDashboards();
	const { start, isNew, save } = useEdited(props);
	const held = useHeld(start);
	const { widget, setWidget } = held;
	const given = useEditorProps(props, held);
	const { options, issues } = useOptions(view.kind, widget.display, true);
	const root = useRef<HTMLDivElement>(null);
	const cancel = () => {
		onDone();
	};
	useEscapeToLeave(root, JSON.stringify(widget), cancel);
	const { Editor } = view;
	const untitled = widget.title.trim() === "" && view.kind.title !== "optional";
	// Options that never fitted are refused in the Editor's place instead.
	const unfitSaid = options === undefined ? [] : (issues ?? []).map(({ message }) => message);
	const shown = (): ReactNode => {
		if (options === undefined)
			return (
				<Refused
					message={(messages.optionsUnread ?? ENGLISH.optionsUnread)(kindName(view, messages))}
				/>
			);
		const unfit = issues === undefined ? {} : { issues };
		return Editor === undefined ? null : <Editor {...given} {...unfit} options={options} />;
	};
	return (
		<div className="dd-builder" ref={root}>
			<button type="button" className="dd-back" onClick={cancel}>
				‹ {doc.meta.title}
			</button>
			<Head
				title={widget.title}
				onTitle={(title) => {
					setWidget((now) => ({ ...now, title }));
				}}
				onCancel={cancel}
				onSave={() => {
					if (edit.retrying) void edit.retryApply();
					else save(tidy(widget));
				}}
				saveLabel={
					edit.retrying ? messages.retrySave : isNew ? messages.addToDashboard : messages.save
				}
				off={edit.busy || untitled || issues !== undefined}
			/>
			{[...(edit.error === undefined ? [] : [edit.error]), ...unfitSaid].map((said) => (
				<p key={said} className="dd-builder-error" role="alert">
					{said}
				</p>
			))}
			<div className="dd-builder-own">
				<TileBoundary
					of={[Editor]}
					said={messages.tileFailed}
					tile={{ widgetId: props.widgetId ?? "", kind: view.kind.name }}
					told={onError}
				>
					<Suspense fallback={<Loading />}>{shown()}</Suspense>
				</TileBoundary>
			</div>
		</div>
	);
}

/** A widget of a host's kind, new or the draft's, on the page its kind is edited on. */
export function KindEditPage(props: KindPageProps & { opens: "builder" | "page" }) {
	const { opens, ...page } = props;
	return opens === "page" ? <KindPage {...page} /> : <KindBuildPage {...page} />;
}
