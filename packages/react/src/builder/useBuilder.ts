import type { DateRange, Widget } from "@derive-to/dashboards-core";
import { useMemo, useRef, useState } from "react";
import useSWR from "swr";
import { metaKey, useDashboards } from "../context";
import type { BuilderState } from "./base";
import * as base from "./base";
import * as calc from "./calc";
import * as entries from "./entries";
import { type BuilderMeta, entryLabelOf, labelOf, type Meta } from "./labels";
import { measureHint } from "./options";
import * as replace from "./replace";
import * as ops from "./state";
import { usePreview } from "./usePreview";

const NO_META: Meta = { sources: [] };

/** Where the listing stands: read once it has come, whatever a later read of it did. */
function listingState(read: boolean, failed: boolean): "loading" | "read" | "failed" {
	if (read) return "read";
	return failed ? "failed" : "loading";
}

type Change<A extends unknown[]> = (meta: Meta, state: BuilderState, ...args: A) => BuilderState;

/**
 * A builder whose state the host holds, to keep it in an address, undo a change, or let an
 * agent make one. Each change hands the next state to `onChange`; the host hands it back.
 */
export type HeldBuilder = {
	state: BuilderState;
	onChange: (next: BuilderState) => void;
	/** Only a part of a query is edited here (a dashboard's own filter): it is never asked. */
	unasked?: true;
};

/**
 * The widget builder without its look: the widget being built, the viewer's meta, the live
 * preview, and every change as a function. `<WidgetBuilder>` draws it; a host can draw its own.
 * It keeps its own state from `initial`, unless the host holds it (`held`). A new query starts
 * on `startRange`, the dashboard's dates, where one is given.
 */
export function useBuilder(initial?: Widget, held?: HeldBuilder, startRange?: DateRange) {
	const { client, contextKey, messages } = useDashboards();
	const metaSwr = useSWR(metaKey(contextKey), () => client.meta());
	// The title that follows the widget is written in the host's words where it gives them.
	const titleOf = messages.fittingTitle;
	const meta = useMemo<BuilderMeta>(
		() => ({ ...(metaSwr.data ?? NO_META), ...(titleOf === undefined ? {} : { titleOf }) }),
		[metaSwr.data, titleOf],
	);
	const [own, setOwn] = useState<BuilderState>(
		() => held?.state ?? base.emptyBuilder(initial, startRange),
	);
	const state = held?.state ?? own;
	// Two changes in one event each build on the one before, as a state setter's would. Once the
	// event is over the next change builds on what the host holds: a change the host declined
	// (it handed back the state it had) is not built on.
	const latest = useRef(state);
	latest.current = state;
	const hosted = useRef(state);
	hosted.current = state;
	const on =
		<A extends unknown[]>(fn: Change<A>) =>
		(...args: A) => {
			if (held === undefined) {
				setOwn((s) => fn(meta, s, ...args));
				return;
			}
			latest.current = fn(meta, latest.current, ...args);
			held.onChange(latest.current);
			queueMicrotask(() => {
				latest.current = hosted.current;
			});
		};
	return {
		state,
		meta,
		/**
		 * The viewer's listing as it stands: still loading, read, or not read (`again` asks once
		 * more). Until it is read `meta` holds no source.
		 */
		listing: {
			state: listingState(metaSwr.data !== undefined, metaSwr.error !== undefined),
			again: () => {
				void metaSwr.mutate();
			},
		},
		widget: base.widgetOf(state),
		presets: calc.presetsFor(state.query),
		preview: usePreview(held?.unasked === true ? { ...state, query: undefined } : state),
		addMeasure: on(ops.addMeasure),
		removeMeasure: on(ops.removeMeasure),
		addGroup: on(ops.addGroup),
		replaceMeasure: on(replace.replaceMeasure),
		replaceGroup: on(replace.replaceGroup),
		cutGroup: on(ops.cutGroup),
		removeGroup: on(ops.removeGroup),
		moveGroup: on(ops.moveGroup),
		setTime: on(ops.setTime),
		addFilter: on(ops.addFilter),
		hideEmpty: on(ops.hideEmpty),
		setFilterMode: on(ops.setFilterMode),
		removeFilter: on(ops.removeFilter),
		replaceFilter: on(ops.replaceFilter),
		addCalc: on(calc.addCalc),
		addFormula: on(calc.addFormula),
		updateCalc: on(calc.updateCalc),
		removeCalc: on(calc.removeCalc),
		setFigure: on(calc.setFigure),
		renameMeasure: on(entries.renameMeasure),
		writeMeasure: on(entries.writeMeasure),
		setStatistic: on(entries.setStatistic),
		renameGroup: on(entries.renameGroup),
		moveMeasure: on(entries.moveMeasure),
		setOrder: on(entries.setOrder),
		setLimit: on(entries.setLimit),
		setDescription: on(entries.setDescription),
		setTitle: on(base.setTitle),
		setDisplay: on(ops.setDisplay),
		toggleDisplay: on(ops.toggleDisplay),
		setKind: on(ops.pickKind),
		/** A change made of the builder's own, as one step: `make` gives the state after it. */
		change: on((m: Meta, s: BuilderState, make: (m: Meta, s: BuilderState) => BuilderState) =>
			make(m, s),
		),
		/** A member's label; none while the viewer's meta loads, so no id shows in its place. */
		labelOf: (member: string) => (metaSwr.data === undefined ? "" : labelOf(meta, member)),
		/** An entry of the query by its id: a measure's label, a group's field, or a calc's name. */
		entryLabel: (id: string) =>
			metaSwr.data === undefined ? "" : entryLabelOf(meta, state.query, id),
		/** How a measure aggregates and its unit, as the picker showed it. */
		measureDetail: (member: string) => {
			const found = meta.sources.flatMap((s) => s.measures).find((m) => m.id === member);
			return found === undefined ? undefined : measureHint(found);
		},
	};
}

export type Builder = ReturnType<typeof useBuilder>;

/** Escape for a builder: its own, never another on the page. */
export { useEscapeToLeave } from "./escape";
