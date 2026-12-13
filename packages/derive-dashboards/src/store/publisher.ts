import type { DashboardStore } from "@derive-to/dashboards-core";
import { archiveDashboard } from "./archive";
import { publish } from "./publish";
import { draftDocument, preview, rebase } from "./review";
import type { StoreContext } from "./rows";
import { restore, versions } from "./versions";

type Publishing = Pick<
	DashboardStore,
	"preview" | "draftDocument" | "rebase" | "publish" | "versions" | "restore" | "archive"
>;

/** What goes live and how: review, publish, history, restore and archive. */
export function publishMethods(store: StoreContext) {
	return {
		preview: (a) => preview(store, a),
		draftDocument: (a) => draftDocument(store, a),
		rebase: (a) => rebase(store, a),
		publish: (a: Parameters<typeof publish>[1]) => publish(store, a),
		versions: (a) => versions(store, a),
		restore: (a) => restore(store, a),
		archive: (a) => archiveDashboard(store, a),
	} satisfies Publishing;
}
