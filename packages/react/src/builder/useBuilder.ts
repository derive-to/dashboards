import type { Widget } from "@derive-to/dashboards-core";
import { useState } from "react";
import useSWR from "swr";
import { useDashboards } from "../context";
import type { BuilderState } from "./base";
import * as base from "./base";
import * as calc from "./calc";
import { labelOf, type Meta } from "./labels";
import { measureHint } from "./options";
import * as ops from "./state";
import { usePreview } from "./usePreview";

const NO_META: Meta = { sources: [] };

type Change<A extends unknown[]> = (meta: Meta, state: BuilderState, ...args: A) => BuilderState;

/**
 * The widget builder without its look: the widget being built, the viewer's meta, the live
 * preview, and every change as a function. `<WidgetBuilder>` draws it; a host can draw its own.
 */
export function useBuilder(initial?: Widget) {
	const { client } = useDashboards();
	const metaSwr = useSWR("dd-meta", () => client.meta());
	const meta = metaSwr.data ?? NO_META;
	const [state, setState] = useState<BuilderState>(() => base.emptyBuilder(initial));
	const on =
		<A extends unknown[]>(fn: Change<A>) =>
		(...args: A) => {
			setState((s) => fn(meta, s, ...args));
		};
	return {
		state,
		meta,
		widget: base.widgetOf(state),
		presets: calc.presetsFor(state.query),
		preview: usePreview(state),
		addMeasure: on(ops.addMeasure),
		removeMeasure: on(ops.removeMeasure),
		addGroup: on(ops.addGroup),
		cutGroup: on(ops.cutGroup),
		removeGroup: on(ops.removeGroup),
		moveGroup: on(ops.moveGroup),
		setTime: on(ops.setTime),
		addFilter: on(ops.addFilter),
		setFilterMode: on(ops.setFilterMode),
		removeFilter: on(ops.removeFilter),
		addCalc: on(calc.addCalc),
		addFormula: on(calc.addFormula),
		updateCalc: on(calc.updateCalc),
		removeCalc: on(calc.removeCalc),
		setTitle: on(base.setTitle),
		setKind: (kind: string) => {
			setState((s) => base.setKind(s, kind));
		},
		labelOf: (member: string) => labelOf(meta, member),
		/** An entry of the query by its id: a measure's label, or a calc's name. */
		entryLabel: (id: string) => {
			const query = state.query;
			const measure = query?.measures.find((m) => m.id === id);
			if (measure !== undefined) return measure.label ?? labelOf(meta, measure.measure);
			return query?.calc?.find((c) => c.id === id)?.label ?? id;
		},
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
