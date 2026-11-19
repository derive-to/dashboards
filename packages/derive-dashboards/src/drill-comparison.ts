import {
	type DrillAnswer,
	type DrillState,
	type DrillView,
	resultColumns,
} from "@derive-to/dashboards-core";
import {
	breakdownQuery,
	composeDrill,
	countQuery,
	EngineError,
	offeredMembers,
	pathFields,
} from "@derive-to/dashboards-core/engine";
import { clockOf, drillRead, mayRead, readableFor } from "./drill-access";
import { crumbs, forOpener } from "./drill-crumbs";
import { sealedView } from "./drill-group-seal";
import { cutTo, type Opened } from "./drill-open";
import { numberOf } from "./drill-totals";
import { wire } from "./execute";

type Comparison = Extract<DrillView, { by: "comparison" }>;

/** A shared group must contain rows visible to its opener before its name can be shown. */
async function comparisonScope(
	o: Opened,
): Promise<{ o: Opened; set: ReturnType<typeof composeDrill> }> {
	const set = composeDrill({
		model: o.x.rt.options.model,
		query: o.x.query,
		drill: o.drill,
		comparison: true,
		readable: readableFor(o.x),
		clock: clockOf(o.x),
	});
	if (o.foreign && o.selections.length > 0) {
		const count = await drillRead(o, countQuery(set));
		if ((numberOf(count.rows[0]?.[0]) ?? 0) <= 0)
			return comparisonScope(cutTo(o, o.selections.length - 1));
	}
	return { o, set };
}

async function fieldsFor(o: Opened, view: Comparison) {
	const model = o.x.rt.options.model;
	const offered = offeredMembers(model, o.x.query, pathFields(o.drill.steps), readableFor(o.x));
	const allows = (id: string) => offered.includes(id) && mayRead(o, id);
	if (!(await allows(view.member)))
		throw new EngineError("DRILL_UNSUPPORTED", "This grouping is unavailable.");
	const id = view.thenBy;
	if (id === undefined || id === view.member || !(await allows(id))) return;
	const columns = resultColumns(model, { ...o.x.query, dimensions: [{ id: "d1", member: id }] });
	return { id, label: columns.find((c) => c.id === "d1")?.label ?? id };
}

/** Regroup the selected rows. Every measure keeps its own filter and denominator. */
export async function compareGroups(
	opened: Opened,
	state: DrillState,
	requested: Comparison,
): Promise<DrillAnswer> {
	const { o, set } = await comparisonScope(opened);
	const thenBy = await fieldsFor(o, requested);
	const view: Comparison = {
		by: "comparison",
		member: requested.member,
		...(thenBy && { thenBy: thenBy.id }),
	};
	const query = breakdownQuery(set, view.member, { steps: [] });
	const answer = await drillRead(o, { ...query, total: true }, [view.member]);
	const { views, ...rest } = state;
	const kept = views?.slice(0, Math.max(0, o.path.length - 1));
	return forOpener(
		{
			state: {
				...rest,
				path: o.path,
				view,
				...(kept !== undefined && kept.length > 0 && { views: kept }),
			},
			path: crumbs(o),
			view: {
				by: "comparison",
				answer: wire(answer),
				drill: await sealedView(o, answer, { limited: true }),
				...(thenBy && { thenBy }),
				...(o.omitted && { omitted: true }),
			},
		},
		o.foreign,
	);
}
