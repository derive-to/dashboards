import { ListTile } from "./list";
import { NumberTile } from "./number";
import type { TileRenderer, TileRendererProps } from "./props";
import { TableTile } from "./table";

export { exactDigits } from "./exact";
export { NumberTile } from "./number";
export { TableTile } from "./table";
export type { TileRenderer, TileRendererProps };

/** The renderers every dashboard has: a number, a table and a list. */
export const BUILTIN_RENDERERS: Record<string, TileRenderer> = {
	number: NumberTile,
	table: TableTile,
	list: ListTile,
};
