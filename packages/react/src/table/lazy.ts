import { lazyPart } from "../lazy";
import type { ColumnMenuProps } from "./ColumnMenu";
import type { QueryColumnProps } from "./QueryColumn";

// What a heading opens while its table is edited, loaded when one first is: a viewer who only
// reads never downloads it. The package exports these, so a bundler keeps them out of the first
// load.

export const ColumnMenu = lazyPart(
	async () => (await import("./ColumnMenu")).ColumnMenu,
	({ column }: ColumnMenuProps) => column.label,
);

export const MenuStep = lazyPart(async () => (await import("./ColumnMenu")).MenuStep);

export const QueryColumn = lazyPart(
	async () => (await import("./QueryColumn")).QueryColumn,
	({ column }: QueryColumnProps) => column.label,
);
