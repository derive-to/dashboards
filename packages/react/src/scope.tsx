import type { Picks } from "@derive-to/dashboards-core";
import { createContext, useState } from "react";
import { type SeriesSlots, seriesSlots } from "./series-slots";

/** What every part of one dashboard shares: which dashboard it is, the viewer's picks, and whether it is the viewer's draft. */
export type DashboardScope = { dashboardId: string; picks: Picks; draft?: true };

export const ScopeContext = createContext<DashboardScope | null>(null);

/** The dashboard's book of palette places, for every chart drawn in it; none outside a dashboard. */
export const SeriesSlotsContext = createContext<SeriesSlots | undefined>(undefined);

/** One book per dashboard shown: a new one when the dashboard changes, the same one otherwise. */
export function useSeriesSlots(dashboardId: string): SeriesSlots {
	const [book, setBook] = useState(() => ({ id: dashboardId, slots: seriesSlots() }));
	if (book.id === dashboardId) return book.slots;
	const next = { id: dashboardId, slots: seriesSlots() };
	setBook(next);
	return next.slots;
}
