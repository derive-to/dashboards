import {
	BREAKDOWN_FIRST,
	type DrillAnswer,
	type DrillState,
	type DrillView,
} from "@derive-to/dashboards-core";
import { EngineError } from "@derive-to/dashboards-core/engine";
import { breakdownQuery, composeDrill, countQuery } from "@derive-to/dashboards-core/internal";
import {
	clockOf,
	drillRead,
	labelledFields,
	mayRead,
	offeredIds,
	readableFor,
	readableIds,
} from "./drill-access";
import { crumbs, forOpener, normalizedDrillState } from "./drill-crumbs";
import { sealedView } from "./drill-group-seal";
import { type Opened, visibleSelection } from "./drill-open";
import { numberOf } from "./drill-totals";
import { wire } from "./execute";

type Comparison = Extract<DrillView, { by: "comparison" }>;

/** A shared group must contain rows visible to its opener before its name can be shown. */
function comparisonScope(
	scope: Opened,
): Promise<{ o: Opened; set: ReturnType<typeof composeDrill> }> {
	return visibleSelection(scope, async (o, checkRows) => {
		const set = composeDrill({
			model: o.x.rt.options.model,
			query: o.x.query,
			drill: o.drill,
			comparison: true,
			readable: readableFor(o.x),
			clock: clockOf(o.x),
		});
		const count = checkRows ? await drillRead(o, countQuery(set)) : undefined;
		return { value: { o, set }, empty: (numberOf(count?.rows[0]?.[0]) ?? 0) <= 0 };
	});
}

async function fieldsFor(o: Opened, view: Comparison) {
	const offered = offeredIds(o);
	// Limit hints to groupings this viewer may read. An unavailable field always produces the same refusal.
	const check = async (field: string) => {
		if (offered.includes(field) && (await mayRead(o, field))) return;
		const choices = await readableIds(o, offered);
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
	const answer = await drillRead(o, { ...query, limit: BREAKDOWN_FIRST, total: true }, [
		view.member,
	]);
	return forOpener(
		{
			state: normalizedDrillState(state, o.path, view),
			path: await crumbs(o),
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
