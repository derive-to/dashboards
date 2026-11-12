import type { Runtime } from "../execute";
import { dashboardEndpoints } from "./dashboards";
import { metaEndpoints } from "./meta";
import { queryEndpoints } from "./query";

/** The endpoints every install has, by name. Each declares who may call it. */
export function coreEndpoints(rt: Runtime) {
	const [meta, dashboards, query] = [metaEndpoints(rt), dashboardEndpoints(rt), queryEndpoints(rt)];
	const names = [meta, dashboards, query].flatMap((g) => Object.keys(g));
	const repeated = names.find((name, i) => names.indexOf(name) !== i);
	if (repeated !== undefined) throw new Error(`Two core endpoints are named "${repeated}".`);
	return { ...meta, ...dashboards, ...query };
}
