import type { TileRenderer, TileRendererProps } from "../renderers/props";
import { KindTile } from "./KindTile";
import { madeFrom } from "./made";
import type { AnyKind, AsksNothing, KindView, OwnViewParts, ViewParts } from "./types";

/**
 * Draws a kind (`defineKind`): its `Tile`, and where it needs them an `Editor` of a page of its
 * own and `useData` for rows it reads itself. Give it to the provider
 * (`<DashboardsProvider kinds={[…]}>`). A kind of the library's (`kitKinds.table`) can be given
 * one too: the numbers and the builder stay the library's, and the look is yours.
 */
export function kindView<K extends AnyKind>(
	kind: K & AsksNothing<K>,
	parts: OwnViewParts<K>,
): KindView;
export function kindView<K extends AnyKind>(kind: K, parts: ViewParts<K>): KindView;
export function kindView(kind: AnyKind, parts: object): KindView {
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the overloads tie a view's parts to its kind; past here a view is drawn by that kind alone
	const view = { kind, ...parts } as KindView;
	if (view.useData !== undefined && Object.keys(kind.queries).length > 0)
		throw new TypeError(
			`The kind "${kind.name}" asks for queries, so its view reads no rows of its own: leave out useData, or give the kind "queries: {}".`,
		);
	if (kind.add?.opens === "page" && view.Editor === undefined)
		throw new TypeError(
			`The kind "${kind.name}" opens a page to edit one in, so its view needs an "Editor".`,
		);
	return view;
}

/** A provider's views as renderers by kind, each kind once. */
export function renderersOf(views: readonly KindView[]): Record<string, TileRenderer> {
	const made: Record<string, TileRenderer> = {};
	for (const view of views) {
		const { name } = view.kind;
		if (Object.hasOwn(made, name)) throw new TypeError(`Two views draw the kind "${name}".`);
		made[name] = madeFrom(view, (props: TileRendererProps) => (
			<KindTile view={view} tile={props} />
		));
	}
	return made;
}
