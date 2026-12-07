// Derive Dashboards in a Vue 3 app. The dashboards are the React ones: these components give
// React an element on the Vue page to draw in, pass it their props, and load it (React, the
// dashboards and their charts) when the first of them is shown, never with the page. The
// client is plain TypeScript and is here whole.

export type {
	DashboardListProps,
	DashboardMotion,
	DashboardProps,
	DrillEvent,
	ExploredFrom,
	ExploreProps,
	Item,
	Messages,
	MotionMode,
	MotionSettings,
	OnExplore,
	OpenDashboard,
	ViewChange,
} from "@derive-to/dashboards-react";
export {
	type ClientOptions,
	createDashboardsClient,
	type DashboardsClient,
	DashboardsError,
	type DashboardsErrorCode,
	type DashboardsServer,
	type TypedCall,
} from "@derive-to/dashboards-react/client";
export { Dashboard, DashboardList, Explore } from "./components";
export type { Settings as DashboardsProviderProps, TileAt, Told } from "./parts";
export { DashboardsProvider } from "./provider";
