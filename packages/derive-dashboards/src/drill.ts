import {
	type DrillAnswer,
	type DrillBody,
	type DrillField,
	type DrillState,
	type DrillView,
	type Principal,
	resultColumns,
	type WireQuery,
} from "@derive-to/dashboards-core";
import {
	composeDrill,
	drillMeasure,
	lineFilter,
	lineSemantics,
	offeredMembers,
	pathFields,
	stepMembers,
} from "@derive-to/dashboards-core/engine";
import { clockOf, mayRead, readableFor } from "./drill-access";
import { crumbs, forOpener } from "./drill-crumbs";
import { explanationView } from "./drill-explain";
import { drillItems } from "./drill-items";
import { cutTo, type Opened, openDrill } from "./drill-open";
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
 * The fields Breakdown offers this viewer at this step, each labelled as a column of the tile
 * would read it: the model's preferred and small-valued fields the tile, the path and the line's
 * own measure do not fix, the field an Other was cut on first, each one the viewer may read.
 */
async function offeredFields(o: Opened, set: WireQuery): Promise<DrillField[]> {
	const { model } = o.x.rt.options;
	const where = lineFilter(model, set, o.drill, { operand: false });
	const path = { ...pathFields(o.drill.steps), where };
	const ids = offeredMembers(model, o.x.query, path, readableFor(o.x));
	const allowed = await Promise.all(ids.map((id) => mayRead(o, id)));
	const kept = ids.filter((_id, i) => allowed[i] === true);
	// Labelled together, so two fields through one join read apart ("Assignee name", "Assignee team").
	const dimensions = kept.map((member, i) => ({ id: `d${i + 1}` as const, member }));
	const columns = resultColumns(model, { ...o.x.query, dimensions });
	return kept.map((id, i) => ({
		id,
		label: columns.find((c) => c.id === `d${i + 1}`)?.label ?? id,
	}));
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
async function ready(o: Opened, body: DrillBody): Promise<Ready> {
	const { set, line } = composed(o);
	const offered = await offeredFields(o, set);
	// A link drawn by another viewer is always counted, so a step they cannot see is cut back
	// even when the client asked for no summary.
	const summed =
		o.foreign || needsSummary(body) ? await summarize(o, set, line, offered) : undefined;
	const empty = summed !== undefined && holdsNoRows(summed.summary);
	return o.foreign && empty && o.selections.length > 0
		? ready(cutTo(o, o.selections.length - 1), body)
		: { o, set, line, offered, ...(summed === undefined ? {} : { summed }) };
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
	const views = body.state.views?.slice(0, Math.max(0, r.o.path.length - 1));
	const { views: _v, ...rest } = body.state;
	const state: DrillState = {
		...rest,
		path: r.o.path,
		view: plain,
		...(views === undefined || views.length === 0 ? {} : { views }),
	};
	return forOpener(
		{
			...(r.summed === undefined ? {} : { summary: r.summed.summary }),
			path: crumbs(r.o),
			state,
			view: shown,
		},
		r.o.foreign,
	);
}
