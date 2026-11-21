import type { Runtime } from "../execute";
import { dashboardEndpoints } from "./dashboards";
import { draftEndpoints } from "./drafts";
import { drillEndpoints } from "./drill";
import { metaEndpoints } from "./meta";
import { queryEndpoints } from "./query";
import { readEndpoints } from "./read";
import { reviewEndpoints } from "./review";
import { versionEndpoints } from "./versions";

/**
 * The endpoints every install has, by name. Each declares who may call it and asks the host's
 * `access`, which `deriveDashboards` checked first (`AccessOptionError` at start).
 */
export function coreEndpoints(rt: Runtime) {
	const meta = metaEndpoints(rt);
	const dashboards = { ...readEndpoints(rt), ...dashboardEndpoints(rt) };
	const drafts = { ...draftEndpoints(rt), ...reviewEndpoints(rt) };
	const query = { ...queryEndpoints(rt), ...drillEndpoints(rt) };
	const history = versionEndpoints(rt);
	const names = [meta, dashboards, drafts, query, history].flatMap((g) => Object.keys(g));
	const repeated = names.find((name, i) => names.indexOf(name) !== i);
	if (repeated !== undefined) throw new Error(`Two core endpoints are named "${repeated}".`);
	return { ...meta, ...dashboards, ...drafts, ...query, ...history };
}
