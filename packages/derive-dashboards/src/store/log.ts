import type { DashAdapter, Principal } from "@derive-to/dashboards-core";
import { principalTenant } from "@derive-to/dashboards-core";
import type { Answered } from "../execute";
import { tenantHash } from "./tenant";

/** One `dd_query_log` row for an answered query: who, what (by hash), how long, how many rows, from where. */
export async function logQuery(
	adapter: DashAdapter,
	principal: Principal,
	source: string,
	answer: Answered,
): Promise<void> {
	const { receipt } = answer;
	await adapter.create({
		table: "dd_query_log",
		data: {
			id: crypto.randomUUID(),
			tenant_hash: await tenantHash(principalTenant(principal)),
			viewer_id: principal.channel === "user" ? principal.viewer.id : null,
			query_hash: receipt.queryHash,
			source,
			duration_ms: receipt.durationMs,
			rows: receipt.rowsReturned,
			cache: receipt.cache,
			at: receipt.computedAt,
		},
	});
}
