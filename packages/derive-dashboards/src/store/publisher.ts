import type { DashAdapter, DashboardStore } from "@derive-to/dashboards-core";
import { archiveDashboard } from "./archive";
import { inStep } from "./mirror";
import { publish } from "./publish";
import { draftDocument, preview, rebase } from "./review";
import type { StoreRules } from "./rules";
import { saveDocument } from "./save";
import { restore, versions, versionsSince } from "./versions";

type Publishing = Pick<
	DashboardStore,
	| "preview"
	| "draftDocument"
	| "rebase"
	| "publish"
	| "versions"
	| "versionsSince"
	| "saveDocument"
	| "restore"
	| "archive"
>;

/** What goes live and how: review, publish, history, restore and archive. */
export function publishMethods(db: DashAdapter, rules: StoreRules): Publishing {
	return {
		preview: async (a) => {
			await inStep(db, rules.mirror, { tenant: a.tenant, id: a.id });
			return preview(db, a);
		},
		draftDocument: (a) => draftDocument(db, a),
		rebase: (a) => rebase(db, a),
		publish: (a) => publish(db, a, rules.mirror),
		versions: (a) => versions(db, a),
		versionsSince: (a) => versionsSince(db, a),
		saveDocument: (a) => saveDocument(db, a, rules),
		restore: (a) => restore(db, a, rules.mirror),
		archive: (a) => archiveDashboard(db, a, rules.mirror),
	};
}
