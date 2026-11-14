import {
	composeDrill,
	type DrillAnswer,
	type DrillBody,
	type DrillCrumb,
	type DrillState,
	type DrillStep,
	lineSemantics,
	type Principal,
	resultColumns,
	type Selection,
	type WireQuery,
} from "@derive-to/dashboards-core";
import { checkSteps, clockOf, offeredFields, readableFor } from "./drill-context";
import { drillItems } from "./drill-items";
import { type Opened, openDrill } from "./drill-open";
import { summarize } from "./drill-summary";
import { chosenView, explanationView, groupedView } from "./drill-views";
import type { Runtime } from "./execute";

// A drill is more `where` on the tile's own query, composed by core's written rules: each
// selection's values (sealed by the server when it drew the answer) become filters ANDed onto
// the composed query (picks, pinned range, lock, required filters, tenancy and row rules all
// still apply), so a drill can only narrow what the tile reads.

/** A field's label as a column of the tile would read it. */
function fieldLabel(query: WireQuery, member: string, o: Opened): string {
	const [column] = resultColumns(o.x.rt.options.model, {
		...query,
		dimensions: [{ id: "d1", member }],
	});
	return column?.label ?? member;
}

/** One step as a breadcrumb: its fields and its values. */
function crumbOf(o: Opened, step: DrillStep): DrillCrumb {
	const q = o.x.query;
	if ("bucket" in step)
		return { label: fieldLabel(q, step.bucket.member, o), value: step.bucket.from, kind: "time" };
	if ("other" in step)
		return {
			label: step.other.members.map((m) => fieldLabel(q, m, o)).join(" · "),
			value: null,
			kind: "other",
		};
	const [only] = step.group;
	const value =
		step.group.length === 1 && only !== undefined
			? only.value
			: step.group.map((g) => String(g.value)).join(" · ");
	return {
		label: step.group.map((g) => fieldLabel(q, g.member, o)).join(" · "),
		value,
		kind: "group",
	};
}

/** A crumb's value as text: a plain value as itself, an exact number by its digits. */
const cellText = (cell: DrillCrumb["value"]): string =>
	typeof cell === "object" && cell !== null ? cell.v : String(cell ?? "");

/** One selection as a breadcrumb: its one step, its steps joined, or a total. */
function selectionCrumb(o: Opened, selection: Selection): DrillCrumb {
	const parts = selection.steps.map((step) => crumbOf(o, step));
	const [only] = parts;
	if (only === undefined) return { label: "", value: null, kind: "total" };
	if (parts.length === 1) return only;
	return {
		label: parts.map((p) => p.label).join(" · "),
		value: parts.map((p) => cellText(p.value)).join(" · "),
		kind: "group",
	};
}

/** The path as breadcrumbs, one per selection, in order. */
const crumbs = (o: Opened, selections: readonly Selection[]): DrillCrumb[] =>
	selections.map((s) => selectionCrumb(o, s));

/**
 * The rows behind a mark: the drill opened for the person asking (every check runs again), its
 * numbers kept apart, its path as breadcrumbs, its state normalized, and the view it shows.
 */
export async function runDrill(
	rt: Runtime,
	principal: Principal | null,
	request: Request,
	body: DrillBody,
): Promise<DrillAnswer> {
	const o = await openDrill({ rt, principal, request, state: body.state });
	// The drill's model: the host's, with a drill's own fields (`dd_...`).
	const { model } = o.x.rt.options;
	const set = composeDrill({
		model,
		query: o.x.query,
		drill: o.drill,
		readable: readableFor(o.x),
		clock: clockOf(o.x),
	});
	await checkSteps(o.x, o.drill);
	const line = lineSemantics(model, set, o.drill);
	const offered = await offeredFields(o.x, o.drill);
	const summary = await summarize(o, set, line, offered);
	const view = chosenView(body.state.view, summary, offered);
	const views = body.state.views?.slice(0, Math.max(0, o.path.length - 1));
	const state: DrillState = {
		...body.state,
		path: o.path,
		view,
		...(views === undefined ? {} : { views }),
	};
	const shown =
		view.by === "items"
			? await drillItems(
					o,
					{ set, line, column: summary.column, only: view.numerator === true },
					body.page ?? {},
				)
			: view.by === "explanation"
				? await explanationView(o, set, o.drill)
				: await groupedView(o, set, view, offered);
	return { summary, path: crumbs(o, o.selections), state, view: shown };
}
