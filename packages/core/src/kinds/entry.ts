// `derive-dashboards/kinds`: what defining a widget of your own needs, for the server and the
// browser alike. It imports no engine and no React, so a page's kinds bring neither with them.
export { type ColumnSetting, type ColumnSettings, isColumnSetting } from "../document/columns";
export { defineKind } from "./define";
export { kitKinds } from "./library";
export type {
	KindAdd,
	KindDefinition,
	KindQueries,
	KindSize,
	KindStart,
	OptionsInputOf,
	OptionsOf,
	QueriesOf,
	QueryNeed,
	StartAt,
	WidgetKind,
} from "./types";
