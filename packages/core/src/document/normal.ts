import { repairLayout } from "./layout";
import { readingOrder } from "./stacked";
import type { Doc, Tab, Widget } from "./types";

/** The keys of a widget and of a document's details that say nothing when they are empty. */
function widgetOf({ description, display, ...rest }: Widget): Widget {
	return {
		...rest,
		...(description === undefined || description === "" ? {} : { description }),
		...(display === undefined || Object.keys(display).length === 0 ? {} : { display }),
	};
}

const metaOf = ({ title, description }: Doc["meta"]): Doc["meta"] =>
	description === undefined || description === "" ? { title } : { title, description };

/**
 * A document in one form: each widget placed once inside the grid, a tab's list of them in
 * reading order (its order says nothing: each has its place), and nothing kept that says nothing (an empty description, no options, no lock entries, no app's
 * data). Two documents a person would call the same are equal in it.
 */
export function normalDoc(doc: Doc): Doc {
	const { ext = {}, scope, widgets, ...rest } = repairLayout(doc);
	const { lock = [], ...open } = scope;
	return {
		...rest,
		meta: metaOf(doc.meta),
		tabs: rest.tabs.map(
			(tab): Tab => ({ id: tab.id, title: tab.title, layout: readingOrder(tab.layout) }),
		),
		widgets: Object.fromEntries(Object.entries(widgets).map(([id, w]) => [id, widgetOf(w)])),
		scope: lock.length === 0 ? open : { ...open, lock },
		...(Object.keys(ext).length === 0 ? {} : { ext }),
	};
}
