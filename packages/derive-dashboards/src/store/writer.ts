import type { DashboardStore, Model } from "@derive-to/dashboards-core";
import { draftMethods } from "./editor";
import { publishMethods } from "./publisher";
import { createReader } from "./reader";
import type { StoreContext } from "./rows";

/**
 * The store over any adapter: the read path, drafts, and publishing. Every write is one
 * transaction on the adapter; every lookup is by the tenant's hash and checks the stored tenant.
 */
export function createStore(store: StoreContext, model?: Model) {
	return {
		...createReader(store),
		...draftMethods(store, model),
		...publishMethods(store),
	} satisfies DashboardStore;
}
