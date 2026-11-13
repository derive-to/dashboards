import type { Picks } from "@derive-to/dashboards-core";
import { createContext, useContext } from "react";

/** What every part of one dashboard shares: which dashboard it is, the viewer's picks, and whether it is the viewer's draft. */
export type DashboardScope = { dashboardId: string; picks: Picks; draft?: true };

export const ScopeContext = createContext<DashboardScope | null>(null);

export function useDashboardScope(): DashboardScope {
	const scope = useContext(ScopeContext);
	if (scope === null) throw new Error("This part is drawn only inside a <Dashboard>.");
	return scope;
}
