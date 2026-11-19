import type { DrillAnswer, DrillState, DrillView } from "@derive-to/dashboards-core";
import {
	breakdownQuery,
	composeDrill,
	countQuery,
	EngineError,
	offeredMembers,
	pathFields,
} from "@derive-to/dashboards-core/engine";
import { clockOf, drillRead, labelledFields, mayRead, readableFor } from "./drill-access";
import { crumbs, forOpener, normalizedDrillState } from "./drill-crumbs";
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
	// Limit hints to groupings this viewer may read. An unavailable field always produces the same refusal.
	const check = async (field: string) => {
		if (offered.includes(field) && (await mayRead(o, field))) return;
		const allowed = await Promise.all(offered.map((id) => mayRead(o, id)));
		const choices = offered.filter((_id, at) => allowed[at] === true);
		const hint =
			choices.length > 0
				? `Available breakdown fields: ${choices.join(", ")}.`
				: "No breakdown fields are available.";
		throw new EngineError(
			"DRILL_UNSUPPORTED",
			`Cannot group this selection by "${field}". ${hint}`,
		);
	};
	await check(view.member);
	const id = view.thenBy;
	if (id === undefined) return;
	if (id === view.member)
		throw new EngineError("DRILL_UNSUPPORTED", "Choose a different field to expand the group.");
	await check(id);
	return labelledFields(o, [id])[0];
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
	return forOpener(
		{
			state: normalizedDrillState(state, o.path, view),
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
