import type { TileRendererProps } from "@derive-to/dashboards-react";
import { daysPlan } from "../plan-days";
import { planner } from "../plan-of";
import { Tile } from "../tiles";

// A calendar tile: one value by day, a square for each day, stronger for more.

/** What a calendar tile draws of its answer. */
export const calendarPlan = planner("calendar", daysPlan);

/** One value by day, a square for each day; a click on a day opens its row. */
export const CalendarTile = (props: TileRendererProps) => (
	<Tile props={props} plan={calendarPlan} />
);
