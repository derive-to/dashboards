import { canonical, type Doc, type Viewer } from "@derive-to/dashboards-core";
import type { Runtime } from "./execute";
import { answersOf, onceWhole } from "./once";
import { forHost, scopeOf } from "./scope";

/** What a host may not change as it resolves a document: everything a client names or a lock keeps. */
const frame = (doc: Doc) =>
	canonical({
		widgets: Object.keys(doc.widgets),
		controls: doc.controls.map((control) => control.id),
		tabs: doc.tabs.map((tab) => tab.id),
		lock: doc.scope.lock ?? [],
	});

type At = { request: Request; viewer: Viewer; widgets?: readonly string[] | undefined };

/** Each document a call resolves for its reader, once: tiles run on what the page draws. */
const documents = onceWhole<Doc, Promise<Doc>>();

/**
 * The document as this viewer reads it (`resolveDocument`): the same dashboard, its values filled
 * in by the host. It is what tiles run on and what a page draws; what is edited and saved is
 * always the document as it was stored.
 */
export const shownDoc = (rt: Runtime, at: At, doc: Doc): Promise<Doc> =>
	documents(answersOf(at.request), { of: doc, part: at.widgets !== undefined }, () =>
		resolved(rt, at, doc),
	);

async function resolved(rt: Runtime, at: At, doc: Doc): Promise<Doc> {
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
