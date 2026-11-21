// What a list row draws where. One rule, read by the list over an answer's columns and by the
// builder over a query's entries, so the builder's Options say what the tile draws.

/** The parts of a row a widget names, each by id. */
export type NamedParts = {
	title: string | undefined;
	subtitle: readonly string[] | undefined;
	avatar: string | undefined;
	meta: string | undefined;
};

/** What there is to draw a row from: its groups in order, and the last of its values. */
export type RowHas = { groups: readonly string[]; value: string | undefined };

/**
 * A row's parts. With no title named it is the first group, and with no number named the last
 * value. With no line under the title named, the line is every group the row does not show
 * elsewhere: a time said at the row's end ("41 min. ago") is not written again in full under
 * the name, nor is the name itself where the widget names another group than the first. A line
 * named as an empty list is no line.
 */
export function listParts(named: NamedParts, has: RowHas) {
	const title = named.title ?? has.groups[0];
	const meta = named.meta ?? has.value;
	const shown = new Set([title, meta, named.avatar]);
	const subtitle = named.subtitle ?? has.groups.filter((id) => !shown.has(id));
	return { title, subtitle, avatar: named.avatar, meta };
}
