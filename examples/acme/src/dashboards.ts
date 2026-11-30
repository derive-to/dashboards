import { CHARTS } from "./dashboards/charts.ts";
import { DELIVERY } from "./dashboards/delivery.ts";
import { OVERVIEW } from "./dashboards/overview.ts";
import { PROJECTS } from "./dashboards/projects.ts";
import { WORKLOAD } from "./dashboards/workload.ts";

export { OVERVIEW };

/** Acme's dashboards in code, in the order the list shows them. */
export const DASHBOARDS = [OVERVIEW, DELIVERY, WORKLOAD, PROJECTS, CHARTS] as const;
