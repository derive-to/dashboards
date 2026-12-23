import {
	canonical,
	type DashAdapter,
	type Mirror,
	type Row,
	type Tenant,
} from "@derive-to/dashboards-core";
import { inStep } from "./store/mirror";
import { dashboardRow } from "./store/rows";

/**
 * The dashboard rows one request's checks read (who made it, for `can`; which stored row an id
 * names), read once per request. A request's writes read their rows again in their own
 * transaction, so nothing here decides a write. Every read of a dashboard passes here first, so
 * this is where what was saved on the host's copy is taken in.
 */
const read = new WeakMap<Request, Map<string, Promise<Row | null>>>();

type Store = { adapter: DashAdapter; mirror: Mirror | undefined };

/** The row, in step with the host's copy: read beside the one lookup that says it is, again when it was not. */
async function currentRow(
	{ adapter, mirror }: Store,
	tenant: Tenant,
	by: { id: string } | { key: string },
): Promise<Row | null> {
	const found = dashboardRow(adapter, tenant, by);
	if (mirror === undefined) return found;
	const id = "id" in by ? by.id : (await found)?.id;
	if (typeof id !== "string") return found;
	const [row, moved] = await Promise.all([found, inStep(adapter, mirror, { tenant, id })]);
	return moved ? dashboardRow(adapter, tenant, by) : row;
}

export function requestDashboardRow(
	request: Request,
	store: Store,
	tenant: Tenant,
	by: { id: string } | { key: string },
): Promise<Row | null> {
	const rows = read.get(request) ?? new Map<string, Promise<Row | null>>();
	read.set(request, rows);
	const key = canonical({ tenant, by });
	const found = rows.get(key) ?? currentRow(store, tenant, by);
	rows.set(key, found);
	return found;
}
