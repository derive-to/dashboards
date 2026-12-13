import type { DashAdapter, DashboardStore } from "@derive-to/dashboards-core";
import { archiveDashboard } from "./archive";
import { publish } from "./publish";
import { draftDocument, preview, rebase } from "./review";
import { restore, versions } from "./versions";

type Publishing = Pick<
	DashboardStore,
	"preview" | "draftDocument" | "rebase" | "publish" | "versions" | "restore" | "archive"
>;

/** What goes live and how: review, publish, history, restore and archive. */
export function publishMethods(db: DashAdapter) {
	return {
		preview: (a) => preview(db, a),
		draftDocument: (a) => draftDocument(db, a),
		rebase: (a) => rebase(db, a),
		publish: (a: Parameters<typeof publish>[1]) => publish(db, a),
		versions: (a) => versions(db, a),
		restore: (a) => restore(db, a),
		archive: (a) => archiveDashboard(db, a),
	} satisfies Publishing;
}
