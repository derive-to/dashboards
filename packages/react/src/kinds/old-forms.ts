import { LIBRARY_WIDGET_KINDS } from "@derive-to/dashboards-core";
import { developing } from "../developing";
import type { TileRenderer } from "../renderers/props";

const LIBRARY: ReadonlySet<string> = new Set(LIBRARY_WIDGET_KINDS);
const warned = new Set<string>();

/**
 * Says once, while developing, that a kind of the host's own is given as a renderer: it is drawn
 * as before for this release, but its options are not checked and the editor cannot offer it.
 */
export function warnOfOldForms(given: Readonly<Record<string, TileRenderer>> | undefined): void {
	if (given === undefined || !developing()) return;
	const kinds = Object.keys(given).filter((kind) => !LIBRARY.has(kind) && !warned.has(kind));
	if (kinds.length === 0) return;
	for (const kind of kinds) warned.add(kind);
	// oxlint-disable-next-line no-console -- what a host passes has no other surface for its author.
	console.warn(
		`derive-dashboards: a kind of your own given in renderers (${kinds.join(", ")}) is drawn as before, and will not be in a later release. Define it with defineKind and give its kindView in DashboardsProvider's kinds, which also lets people add and edit it.`,
	);
}
