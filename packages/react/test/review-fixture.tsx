import type { Change, Doc, Draft, Preview } from "@derive-to/dashboards-core";
import { render } from "@testing-library/react";
import { Dashboard, type DashboardsClient, DashboardsProvider } from "../src/index";
import { doc, fakeClient } from "./fake";

/** The drafts, previews and clients the review and panel tests share. */

const { open: _open, ...rest } = doc.widgets;
export const without: Doc = {
	...doc,
	widgets: rest,
	tabs: doc.tabs.map((t) => ({ ...t, layout: t.layout.filter((i) => i.widget !== "open") })),
};
export const removed: Change = {
	kind: "widget.removed",
	widget: "open",
	title: "Open tasks",
	place: { tab: "main", at: { x: 0, y: 0, w: 4, h: 2 } },
};
/** The document with one widget renamed. */
export function renamed(d: Doc, id: string, title: string): Doc {
	const copy = structuredClone(d);
	Object.assign(copy.widgets[id] ?? {}, { title });
	return copy;
}
export const draftOf = (revision: number, d: Doc, changes: Change[], steps: number): Draft => ({
	dashboardId: "default:acme",
	authorId: "u1",
	generation: 1,
	revision,
	baseVersion: 0,
	doc: d,
	changes,
	steps,
});
export const preview = (over: Partial<Preview> = {}): Preview => ({
	head: 0,
	revision: 1,
	base: 0,
	doc: without,
	changes: [removed],
	since: [],
	refused: [],
	overlaps: [],
	...over,
});
export const editable = (client: Partial<DashboardsClient>): DashboardsClient => ({
	...fakeClient([]),
	getDashboard: (id) =>
		Promise.resolve({
			id,
			version: 2,
			document: doc,
			can: { edit: true, manage: false },
		}),
	startDraft: () => Promise.resolve(draftOf(0, doc, [], 0)),
	...client,
});
export const show = (client: DashboardsClient) =>
	render(
		<DashboardsProvider client={client} locale="en-US">
			<Dashboard id="default:acme" />
		</DashboardsProvider>,
	);
