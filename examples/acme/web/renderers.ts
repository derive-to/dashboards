import { CHARTS_RENDERERS } from "derive-dashboards/charts-react";
import { BUILTIN_RENDERERS } from "derive-dashboards/react";

// The Vue adapter supplies the same full kit by default.
export const renderers = { ...BUILTIN_RENDERERS, ...CHARTS_RENDERERS };
