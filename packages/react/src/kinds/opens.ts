import type { KindSize, Scope, TabId, Widget } from "@derive-to/dashboards-core";
import { smallestFor } from "@derive-to/dashboards-core";
import type { Messages } from "../messages";
import type { TileRenderer } from "../renderers/props";
import { viewOf } from "./made";
import type { KindView } from "./types";

type Renderers = Readonly<Record<string, TileRenderer>>;

/** What adding or editing a widget of a view opens, where its kind does not say. */
function opensByParts(view: KindView): Opens {
	if (view.Editor !== undefined) return "page";
	return Object.keys(view.kind.queries).length === 0 ? "nothing" : "builder";
}

/**
 * Where a widget is edited: the query builder, a page of the kind's own (`Editor`), or the tile
 * itself ("nothing" opens). A renderer given without a kind is the builder's.
 */
export type Opens = "builder" | "page" | "nothing";
export function opensOf(renderers: Renderers, kind: string | undefined): Opens {
	const view = kind === undefined ? undefined : viewOf(renderers[kind]);
	return view === undefined ? "builder" : (view.kind.add?.opens ?? opensByParts(view));
}

/** The smallest a tile of a kind reads at: the host's kinds say it as the library's do. */
export const leastSize = (renderers: Renderers, kind: string | undefined): KindSize =>
	(kind === undefined ? undefined : viewOf(renderers[kind])?.kind.smallest) ?? smallestFor(kind);

/** The host's kinds the Add panel lists, in the order the provider was given them. */
export const offeredKinds = (renderers: Renderers): KindView[] =>
	Object.values(renderers).flatMap((renderer) => {
		const view = viewOf(renderer);
		return view === undefined || view.kind.add?.offered === false ? [] : [view];
	});

/** What a kind is called in the person's language: the host's word for it, else its own. */
export const kindName = ({ kind }: KindView, { kinds }: Messages): string =>
	kinds[kind.name] ?? kind.label;

/** What a new widget of a view starts as, and the size it starts at. */
export function startOf(
	view: KindView,
	at: { scope: Scope; tab: TabId; context: unknown; messages: Messages },
): { widget: Widget; size: KindSize; titled: boolean } {
	const { kind } = view;
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- `kindView` tied the view to its kind's context; the provider holds the host's own
	const start = kind.start({ ...at, context: at.context as never });
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- `defineKind` takes only a schema of an object, and `start` gives its input
	const options = (start.options ?? {}) as Record<string, unknown>;
	const named = kind.title === "optional" ? "" : kindName(view, at.messages);
	return {
		size: start.size,
		titled: start.title !== undefined,
		widget: {
			kind: kind.name,
			title: start.title ?? named,
			queries: Object.fromEntries(
				Object.entries(start.queries ?? {}).flatMap(([name, query]) =>
					query === undefined ? [] : [[name, query]],
				),
			),
			...(Object.keys(options).length === 0 ? {} : { display: options }),
		},
	};
}
