import type { DashAdapter, DashboardStore } from "@derive-to/dashboards-core";
import { publish } from "./publish";
import { draftDocument, preview, rebase } from "./review";
import { restore, versions } from "./versions";

type Publishing = Pick<
	DashboardStore,
	"preview" | "draftDocument" | "rebase" | "publish" | "versions" | "restore"
>;

/** What goes live and how: review, publish, history and restore. */
export function publishMethods(db: DashAdapter): Publishing {
	return {
		preview: (a) => preview(db, a),
		draftDocument: (a) => draftDocument(db, a),
		rebase: (a) => rebase(db, a),
		publish: (a) => publish(db, a),
		versions: (a) => versions(db, a),
		restore: (a) => restore(db, a),
	};
}
