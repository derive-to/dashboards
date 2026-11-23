import {
	type DrillAnswer,
	type DrillBody,
	type DrillField,
	type DrillView,
	type Principal,
	resultColumns,
	type WireQuery,
} from "@derive-to/dashboards-core";
import {
	composeDrill,
	drillMeasure,
	lineSemantics,
	stepMembers,
} from "@derive-to/dashboards-core/internal";
import { clockOf, mayRead, offeredFields, readableFor } from "./drill-access";
import { crumbs, forOpener, normalizedDrillState } from "./drill-crumbs";
import { explanationView } from "./drill-explain";
import { drillItems } from "./drill-items";
import { cutTo, type Opened, openDrill, visibleSelection } from "./drill-open";
import { abilities, holdsNoRows, type Summed, summarize } from "./drill-summary";
import { chosenView, compareGroups, groupedView, type MetricView } from "./drill-views";
import { type Runtime, wire } from "./execute";

// A drill is more `where` on the tile's own query, composed by core's written rules: each
// selection's values (sealed by the server when it drew the answer) become filters ANDed onto
// the composed query (picks, pinned range, lock, required filters, tenancy and row rules all
// still apply), so a drill can only narrow what the tile reads.

/** The drill's query and its line, for the path as it stands. */
function composed(o: Opened) {
	const { model } = o.x.rt.options;
	const set = composeDrill({
		model,
		query: o.x.query,
		drill: o.drill,
		readable: readableFor(o.x),
		clock: clockOf(o.x),
	});
	return { set, line: lineSemantics(model, set, o.drill) };
}

/**
 * The path cut at its first step on a field this viewer may not read: a link opened with less
 * access opens at the deepest step it can, and says part of it was left out.
 */
async function permitted(o: Opened): Promise<Opened> {
	const fields = o.selections.map((s) => [
		...new Set(s.steps.flatMap((step) => stepMembers(step))),
	]);
	const answers = await Promise.all(
		fields.map(async (f) => (await Promise.all(f.map((m) => mayRead(o, m)))).every(Boolean)),
	);
	const first = answers.indexOf(false);
	return first < 0 ? o : cutTo(o, first);
}

/** Whether the summary must be read for this request: asked for, or needed to pick or explain the view. */
const needsSummary = (body: DrillBody) =>
	body.summary !== false ||
	(body.state.view.by === "breakdown" && body.state.view.member === undefined) ||
	body.state.view.by === "explanation";

type Ready = {
	o: Opened;
	set: WireQuery;
	line: ReturnType<typeof lineSemantics>;
	offered: DrillField[];
	summed?: Summed;
};

/**
 * The drill with its summary: for a link drawn by another viewer, cut back while its last step
 * holds no row this viewer can see, so nothing about rows they cannot see is shown, not even
 * that there are some.
 */
function ready(scope: Opened, body: DrillBody): Promise<Ready> {
	return visibleSelection(scope, async (o) => {
		const { set, line } = composed(o);
		const offered = await offeredFields(o, set);
		// A link drawn by another viewer is always counted, so a step they cannot see is cut back
		// even when the client asked for no summary.
		const summed =
			o.foreign || needsSummary(body) ? await summarize(o, set, line, offered) : undefined;
		const empty = summed !== undefined && holdsNoRows(summed.summary);
		return { value: { o, set, line, offered, ...(summed === undefined ? {} : { summed }) }, empty };
	});
}

/** The view as the drill shows it, and what it shows. */
async function shownView(r: Ready, view: MetricView & { first?: true }, page: DrillBody["page"]) {
	const { o, set, line } = r;
	if (view.by === "items") {
		const entry = drillMeasure(set, o.drill) ?? "m1";
		const column =
			r.summed?.summary.column ??
			resultColumns(o.x.rt.options.model, o.x.query).find((c) => c.id === entry);
		const shown = await drillItems(
			o,
			{ set, line, column, only: view.numerator === true },
			page ?? {},
		);
		return { shown, view };
	}
	if (view.by === "explanation") {
		const summed = r.summed ?? (await summarize(o, set, line, r.offered));
		return { shown: await explanationView(o, summed, drillMeasure(set, o.drill) ?? "m1"), view };
	}
	const grouped = await groupedView(o, { set, line, view, offered: r.offered });
	return { shown: { ...grouped.shown, answer: wire(grouped.shown.answer) }, view: grouped.view };
}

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
	const opened = await permitted(await openDrill({ rt, principal, request, state: body.state }));
	if (body.state.view.by === "comparison")
		return compareGroups(opened, body.state, body.state.view);
	const r = await ready(opened, body);
	const can = r.summed?.summary.can ?? (await abilities(r.o, r.line, r.offered));
	const choice = r.summed?.summary ?? { can, offered: r.offered };
	const { shown, view } = await shownView(r, chosenView(body.state.view, choice), body.page);
	const { first: _first, ...plain }: DrillView & { first?: true } = view;
	const state = normalizedDrillState(body.state, r.o.path, plain);
	return forOpener(
		{
			...(r.summed === undefined ? {} : { summary: r.summed.summary }),
			path: await crumbs(r.o),
			state,
			view: shown,
		},
		r.o.foreign,
	);
}
