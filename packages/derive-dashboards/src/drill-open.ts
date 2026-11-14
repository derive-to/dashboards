import {
	type Drill,
	type DrillState,
	drillModel,
	keptPath,
	type PinnedExecution,
	type Principal,
	type Selection,
} from "@derive-to/dashboards-core";
import { type DrillScope, openExecution, openSelection } from "./drill-seal";
import { tileContext } from "./endpoints/dashboards";
import { freeExecution } from "./endpoints/query";
import type { Execution, Runtime } from "./execute";
import { HttpError } from "./http";
import { tileExecution } from "./tiles";

/** A drill opened: its execution, its scope, its path's selections kept, and the drill they make. */
export type Opened = {
	x: Execution;
	scope: DrillScope;
	drill: Drill;
	/** The path, normalized: the selections that stay, sealed as they came. */
	path: string[];
	selections: Selection[];
};

type Asked = { rt: Runtime; principal: Principal | null; request: Request; state: DrillState };

/** The tile or query a drill starts from, composed as its answer was. */
async function originExecution(
	a: Asked,
	principal: Principal,
): Promise<{ x: Execution; version?: number }> {
	const { origin } = a.state;
	if (origin.kind === "query")
		return { x: await freeExecution(a.rt, principal, a.request, origin.query) };
	const document = origin.document;
	const ctx = await tileContext(a.rt, {
		dashboardId: origin.dashboardId,
		picks: origin.picks,
		...(document !== undefined && "draft" in document ? { draft: true as const } : {}),
		...(document !== undefined && "version" in document ? { at: document.version } : {}),
		principal,
		request: a.request,
	});
	const tile = {
		widgetId: origin.widgetId,
		...(origin.query === undefined ? {} : { query: origin.query }),
	};
	return {
		x: tileExecution(ctx, tile),
		...(ctx.version === undefined ? {} : { version: ctx.version }),
	};
}

/**
 * The execution as the answer was drawn: its pinned range and calendar, so the drill does not
 * move; for a mark of the period before, that period's range. It reads the drill's model: the
 * source's own fields and a drill's (`drillModel`).
 */
function pinned(x: Execution, at: PinnedExecution, previous: boolean): Execution {
	const time = x.query.time;
	const range = previous ? at.compare : at.range;
	const query =
		time === undefined || range === undefined
			? x.query
			: {
					...x.query,
					time: {
						dimension: time.dimension,
						range,
						...(time.grain === undefined ? {} : { grain: time.grain }),
						...(previous || time.compare === undefined ? {} : { compare: time.compare }),
					},
				};
	const options = { ...x.rt.options, model: drillModel(x.rt.options.model) };
	return { ...x, rt: { ...x.rt, options }, calendar: at.calendar, query };
}

/**
 * A drill opened for the person asking: refused on a public link; its origin composed under
 * their access; its execution and path opened (each sealed for this tenant and origin); its
 * path normalized so it never fixes a field twice. A dashboard that changed since the drill
 * was opened is DRILL_STALE.
 */
export async function openDrill(a: Asked): Promise<Opened> {
	// Also here, so no path in (an agent's tool, a server call) drills while it is off.
	if (a.rt.options.drill !== true)
		throw new HttpError(403, "DRILL_DENIED", "Drilling is off on this server.");
	const principal = a.principal;
	if (principal?.channel !== "user")
		throw new HttpError(
			403,
			"DRILL_DENIED",
			"Drilling needs a signed-in viewer; a public link does not drill.",
		);
	const scope: DrillScope = { rt: a.rt, principal, origin: a.state.origin };
	const [origin, at, all] = await Promise.all([
		originExecution(a, principal),
		openExecution(scope, a.state.execution),
		Promise.all(a.state.path.map((s) => openSelection(scope, s))),
	]);
	if (at.version !== undefined && origin.version !== undefined && at.version !== origin.version)
		throw new HttpError(
			409,
			"DRILL_STALE",
			"The dashboard changed since this drill was opened: open it again from the chart.",
		);
	const kept = keptPath(all);
	const selections = kept.flatMap((i) => all[i] ?? []);
	const steps = selections.flatMap((s) => s.steps);
	const drill: Drill = {
		steps,
		...(a.state.entry === undefined ? {} : { measure: a.state.entry }),
	};
	const path = kept.flatMap((i) => a.state.path[i] ?? []);
	const previous = selections.some((s) => s.previous === true);
	return { x: pinned(origin.x, at, previous), scope, drill, path, selections };
}
