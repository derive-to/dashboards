import { BarTile } from "./bar";
import { LineTile } from "./line";

export { BarTile, LineTile };

/** Register with `<DashboardsProvider renderers={RECHARTS_RENDERERS}>`. */
export const RECHARTS_RENDERERS = { line: LineTile, bar: BarTile };
