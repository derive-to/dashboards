import { canonical, type Row, type Tenant } from "@derive-to/dashboards-core";
import { dashboardRow, type StoreContext } from "./store/rows";

/**
 * The dashboard rows one request's checks read (who made it, for `can`; which stored row an id
 * names), read once per request. A request's writes read their rows again in their own
 * transaction, so nothing here decides a write.
 */
const read = new WeakMap<Request, Map<string, Promise<Row | null>>>();

export function requestDashboardRow(
	request: Request,
	storage: StoreContext,
	tenant: Tenant,
	by: { id: string } | { key: string },
): Promise<Row | null> {
	const rows = read.get(request) ?? new Map<string, Promise<Row | null>>();
	read.set(request, rows);
	const key = canonical({ tenant, by });
	const found = rows.get(key) ?? dashboardRow(storage, tenant, by);
	rows.set(key, found);
	return found;
}
