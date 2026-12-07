import type { ExploredFrom } from "derive-dashboards/react";

const isFrom = (value: unknown): value is ExploredFrom =>
	typeof value === "object" && value !== null && "dashboardId" in value && "widgetId" in value;

/**
 * The tile the history's current entry was opened from, for the React page and the Vue one. It
 * is kept in the entry's own state (`history.state`, written by the `pushState` that opens
 * Explore), not in the page's memory, so Back, Forward and a reload each show Save to tile
 * where their entry had it, and never another entry's.
 */
export function fromEntry(): { from?: ExploredFrom } {
	const state: unknown = globalThis.history.state;
	const from = typeof state === "object" && state !== null && "from" in state ? state.from : null;
	return isFrom(from) ? { from } : {};
}
