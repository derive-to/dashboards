import { canonical, type Doc, type Viewer } from "@derive-to/dashboards-core";
import type { Runtime } from "./execute";
import { forHost, scopeOf } from "./scope";

/** What a host may not change as it resolves a document: everything a client names or a lock keeps. */
const frame = (doc: Doc) =>
	canonical({
		widgets: Object.keys(doc.widgets),
		controls: doc.controls.map((control) => control.id),
		tabs: doc.tabs.map((tab) => tab.id),
		lock: doc.scope.lock ?? [],
	});

/**
 * The document as this viewer reads it (`resolveDocument`): the same dashboard, its values filled
 * in by the host. It is what tiles run on and what a page draws; what is edited and saved is
 * always the document as it was stored.
 */
export async function shownDoc(
	rt: Runtime,
	at: { request: Request; viewer: Viewer; widgets?: readonly string[] | undefined },
	doc: Doc,
): Promise<Doc> {
	const resolve = rt.options.resolveDocument;
	if (resolve === undefined) return doc;
	const { widgets, ...who } = at;
	const context = forHost(scopeOf(at.request).context);
	const shown = await resolve(doc, {
		...who,
		context,
		...(widgets === undefined ? {} : { widgets }),
	});
	if (frame(shown) !== frame(doc))
		throw new Error(
			"resolveDocument changed the dashboard's tabs, widgets, controls or lock. It fills in values; the dashboard stays the one that was saved.",
		);
	return shown;
}
