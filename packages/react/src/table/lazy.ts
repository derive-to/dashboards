import { lazyPart } from "../lazy";
import type { ColumnMenuProps } from "./ColumnMenu";

// What a heading opens while its table is edited, loaded when one first is: a viewer who only
// reads never downloads it. The package exports these, so a bundler keeps them out of the first
// load.

export const ColumnMenu = lazyPart(
	async () => (await import("./ColumnMenu")).ColumnMenu,
	({ column }: ColumnMenuProps) => column.label,
);

export const MenuStep = lazyPart(async () => (await import("./ColumnMenu")).MenuStep);
