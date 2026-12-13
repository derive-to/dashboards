import type { DashAdapter, DashboardStore, Model } from "@derive-to/dashboards-core";
import { draftMethods } from "./editor";
import { publishMethods } from "./publisher";
import { createReader } from "./reader";

/**
 * The store over any adapter: the read path, drafts, and publishing. Every write is one
 * transaction on the adapter; every lookup is by the tenant's hash and checks the stored tenant.
 */
export function createStore(db: DashAdapter, model?: Model) {
	return {
		...createReader(db),
		...draftMethods(db, model),
		...publishMethods(db),
	} satisfies DashboardStore;
}
