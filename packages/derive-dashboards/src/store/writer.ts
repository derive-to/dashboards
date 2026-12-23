import type { DashAdapter, DashboardStore } from "@derive-to/dashboards-core";
import { draftMethods } from "./editor";
import { allInStep, inStep } from "./mirror";
import { publishMethods } from "./publisher";
import { createReader } from "./reader";
import type { StoreRules } from "./rules";

/**
 * The store over any adapter: the read path, drafts, and publishing. Every write is one
 * transaction on the adapter; every lookup is by the tenant's hash and checks the stored tenant.
 */
export function createStore(db: DashAdapter, rules: StoreRules = {}): DashboardStore {
	const reader = createReader(db);
	return {
		get: async (a) => {
			if ("id" in a.ref) await inStep(db, rules.mirror, { tenant: a.tenant, id: a.ref.id });
			return reader.get(a);
		},
		list: async (a) => {
			await allInStep(db, rules.mirror, a.tenant);
			return reader.list(a);
		},
		getVersion: (a) => reader.getVersion(a),
		...draftMethods(db, rules),
		...publishMethods(db, rules),
	};
}
