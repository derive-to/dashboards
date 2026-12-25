import {
	DRILL_REASONS,
	type Drill,
	type DrillState,
	type PinnedExecution,
	type Principal,
	type Selection,
} from "@derive-to/dashboards-core";
import { EngineError } from "@derive-to/dashboards-core/engine";
import { keptPath } from "@derive-to/dashboards-core/internal";
import { admitQuery, checkSensitive } from "./authorize";
import { modelDrills } from "./drill-access";
import { fingerprint, isRevisionOf, pathDigest } from "./drill-identity";
import {
	type DrillScope,
	isRowRef,
	openExecution,
	openRow,
	openSelection,
	sealSelection,
} from "./drill-seal";
import { tileContext } from "./endpoints/dashboards";
import { freeExecution } from "./endpoints/query";
import type { Execution, Runtime } from "./execute";
import { HttpError } from "./http";
import { NO_SCOPE, scopeKeyOf } from "./scope";
import { tileExecution } from "./tiles";

/** Whether a query's range is relative to now ("last 30 days"). */
const isRelative = (time: Execution["query"]["time"]) => time !== undefined && "last" in time.range;

/**
 * The execution as the answer was drawn: its pinned range and calendar, so the drill does not
 * move; for a mark of the period before, that period's range. It reads the drill's model: the
 * source's own fields and a drill's (`drillModel`).
 */
function pinnedTo(x: Execution, at: PinnedExecution, previous: boolean): Execution {
	const options = { ...x.rt.options, model: x.rt.drillModel };
	// A drill reads live, never from the answer cache: Refresh means now, and a cached total beside
	// live rows would not add up.
	const pinned = { ...x, rt: { ...x.rt, options, cache: undefined }, calendar: at.calendar };
	const time = x.query.time;
	// A relative range read again at the instant the tile was drawn gives its span, and its
	// period before steps back as the tile's did (by calendar units, across a DST change too).
	if (!previous && at.now !== undefined && isRelative(time))
		return { ...pinned, now: new Date(at.now) };
	const range = previous ? at.compare : at.range;
	if (time === undefined || range === undefined) return pinned;
	return {
		...pinned,
		query: {
			...x.query,
			time: {
				dimension: time.dimension,
				range,
				...(time.grain === undefined ? {} : { grain: time.grain }),
				...(previous || time.compare === undefined ? {} : { compare: time.compare }),
			},
		},
	};
}

/**
 * A drill opened: its execution, its scope, its path's selections kept, and the drill they
 * make. `foreign` when another viewer drew it: nothing they saw is used (no clicked value), and
 * `omitted` when a step this viewer may not open was left out.
 */
export type Opened = {
	x: Execution;
	scope: DrillScope;
	pinned: PinnedExecution;
	/** The execution as it came, sealed: what a drill of one of its parts opens under. */
	execution: string;
	drill: Drill;
	/** The path, normalized: one sealed selection per step that stays. */
	path: string[];
	selections: Selection[];
	foreign: boolean;
	omitted: boolean;
};

type Asked = { rt: Runtime; principal: Principal | null; request: Request; state: DrillState };

/** The tile or query a drill starts from, composed as its answer was. */
async function originExecution(a: Asked, principal: Principal): Promise<Execution> {
	const { origin } = a.state;
	if (origin.kind === "query") {
		const free = await freeExecution(a.rt, { principal, request: a.request }, origin.query);
		// As for a tile below: whoever the sensitive rule keeps the question from does not drill it.
		checkSensitive(a.rt.options, principal, free.query);
		return free;
	}
	const document = origin.document;
	const ctx = await tileContext(a.rt, {
		dashboardId: origin.dashboardId,
		picks: origin.picks,
		...(document !== undefined && "draft" in document ? { draft: true as const } : {}),
		...(document !== undefined && "version" in document ? { at: document.version } : {}),
		principal,
		request: a.request,
		widgets: [origin.widgetId],
	});
	const x = tileExecution(ctx, {
		widgetId: origin.widgetId,
		...(origin.query === undefined ? {} : { query: origin.query }),
	});
	// A drill is more `where` on its tile's own query: whoever may not read the tile (a member
	// the sensitive rule keeps from them, or one the host refuses them on every read) does not
	// drill it, whoever drew the link they hold.
	checkSensitive(a.rt.options, principal, x.query);
	await admitQuery(a.rt.options, principal, x.query, x.asked);
	return x;
}

/** A settled read's value, or its error thrown. */
function settled<T>(result: PromiseSettledResult<T>): T {
	if (result.status === "fulfilled") return result.value;
	throw result.reason;
}

/** Refused unless a signed-in viewer drills a source the model lets drill. */
function checkDrillable(a: Asked, x: Execution): void {
	if (!modelDrills(a.rt.options.model, x.query))
		throw new HttpError(403, "DRILL_DENIED", DRILL_REASONS.SOURCE_OFF);
}

const stale = () =>
	new HttpError(
		409,
		"DRILL_STALE",
		"The dashboard changed since this drill was opened: open it again from the chart.",
	);

const notThisView = () =>
	new EngineError(
		"SELECTION_INVALID",
		"This link's drill is out of date: open it again from the chart.",
	);

/**
 * A link's execution that does not open for this viewer. Every sealed part of a drill is bound
 * to the tenant it was drawn in, so a link from another tenant never opens: nothing of the
 * sender's tenant is read or shown. The seal cannot say which of its bindings failed, so the
 * refusal names each way a link stops opening, rather than calling it out of date.
 */
const notHere = () =>
	new EngineError(
		"SELECTION_INVALID",
		"This drill link does not open here: it was made in another tenant, by a server with another secret, or it was changed. Open the chart and drill again.",
	);

/** The link's execution, or `notHere` when its seal does not open for this viewer. */
function openedExecution(result: PromiseSettledResult<PinnedExecution>): PinnedExecution {
	if (result.status === "fulfilled") return result.value;
	const reason: unknown = result.reason;
	if (reason instanceof EngineError && reason.code === "SELECTION_INVALID") throw notHere();
	throw reason;
}

/**
 * Each step of the path opened: a sealed selection, or a row of a sealed answer (a click not yet
 * normalized). Each must be drawn under this execution, after the very steps before it.
 */
async function openPath(scope: DrillScope, entries: readonly string[], exec: string) {
	const opened = await Promise.all(
		entries.map((e) => (isRowRef(e) ? openRow(scope, e) : openSelection(scope, e))),
	);
	const digests = await Promise.all(
		opened.map((_s, i) => pathDigest(opened.slice(0, i).flatMap((s) => s.steps))),
	);
	opened.forEach((s, i) => {
		if (s.exec !== exec || s.parent !== digests[i]) throw notThisView();
	});
	return opened;
}

/**
 * The path normalized and sealed again where it changed: each kept selection bound to the steps
 * now before it, so the next request opens it as it stands.
 */
function resealed(scope: DrillScope, kept: readonly Selection[], entries: readonly string[]) {
	return Promise.all(
		kept.map(async (s, i) => {
			const parent = await pathDigest(kept.slice(0, i).flatMap((k) => k.steps));
			const entry = entries[i];
			if (entry !== undefined && !isRowRef(entry) && parent === s.parent) return entry;
			return sealSelection(scope, { ...s, parent });
		}),
	);
}

/**
 * A drill opened for the person asking: refused on a public link and on a source the model
 * keeps from drilling; its origin composed under their access; its execution and path opened
 * (each sealed for this tenant and origin, each step bound to the execution and the steps
 * before it); its path normalized so it never fixes a field twice. A dashboard whose tile
 * changed since the drill was drawn (another version, an edited draft) is DRILL_STALE. A link
 * drawn by another viewer in the same tenant opens without anything they saw; one drawn in another
 * tenant does not open (`notHere`).
 */
export async function openDrill(a: Asked): Promise<Opened> {
	// Also here, so no path in (an agent's tool, a server call) drills while it is off.
	if (a.rt.options.drill === false)
		throw new HttpError(
			403,
			"DRILL_DENIED",
			"Drilling is off on this server (its drill option is false).",
		);
	const principal = a.principal;
	if (principal?.channel !== "user")
		throw new HttpError(
			403,
			"DRILL_DENIED",
			"Drilling needs a signed-in viewer; a public link does not drill.",
		);
	const scope: DrillScope = { rt: a.rt, principal, origin: a.state.origin };
	// All three at once; the origin is judged first, so a source the model keeps from drilling is
	// refused (DRILL_DENIED) whatever was sent, before a token that does not open is.
	const [origin, execution, by] = await Promise.allSettled([
		originExecution(a, principal),
		openExecution(scope, a.state.execution),
		fingerprint(a.rt, principal),
	]);
	const x = settled(origin);
	checkDrillable(a, x);
	const at = openedExecution(execution);
	if (at.revision !== undefined && !(await isRevisionOf(at.revision, x.query))) throw stale();
	// A drill drawn under another context (or before contexts) reads another view: it is stale.
	if ((at.context ?? NO_SCOPE.key) !== scopeKeyOf(principal)) throw stale();
	const all = await openPath(scope, a.state.path, at.id);
	const foreign = at.by !== settled(by);
	const mine = foreign ? all.map(({ clicked: _c, ...s }) => s) : all;
	const indexes = keptPath(mine);
	const kept = indexes.flatMap((i) => mine[i] ?? []);
	const entries = indexes.flatMap((i) => a.state.path[i] ?? []);
	return {
		x: pinnedTo(
			x,
			at,
			kept.some((s) => s.previous === true),
		),
		scope,
		pinned: at,
		execution: a.state.execution,
		drill: {
			steps: kept.flatMap((s) => s.steps),
			...(a.state.entry === undefined ? {} : { measure: a.state.entry }),
		},
		path: await resealed(scope, kept, entries),
		selections: kept,
		foreign,
		omitted: false,
	};
}

/** The drill cut back to its first `steps` selections, the rest left out: what a viewer with less access opens. */
export function cutTo(o: Opened, steps: number): Opened {
	const kept = o.selections.slice(0, steps);
	return {
		...o,
		drill: { ...o.drill, steps: kept.flatMap((s) => s.steps) },
		selections: kept,
		path: o.path.slice(0, steps),
		omitted: true,
	};
}

/** A shared link opens at the deepest selection containing rows visible to its new viewer. */
export async function visibleSelection<T>(
	scope: Opened,
	read: (opened: Opened, checkRows: boolean) => Promise<{ value: T; empty: boolean }>,
): Promise<T> {
	const checkRows = scope.foreign && scope.selections.length > 0;
	const { value, empty } = await read(scope, checkRows);
	return checkRows && empty
		? visibleSelection(cutTo(scope, scope.selections.length - 1), read)
		: value;
}
