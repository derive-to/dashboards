import type { DashAdapter, DashboardStore } from "@derive-dashboards/core";
import { publish } from "./publish";
import { preview, rebase } from "./review";
import { restore, versions } from "./versions";

type Publishing = Pick<DashboardStore, "preview" | "rebase" | "publish" | "versions" | "restore">;

/** What goes live and how: review, publish, history and restore. */
export function publishMethods(db: DashAdapter): Publishing {
	return {
		preview: (a) => preview(db, a),
		rebase: (a) => rebase(db, a),
		publish: (a) => publish(db, a),
		versions: (a) => versions(db, a),
		restore: (a) => restore(db, a),
	};
}
