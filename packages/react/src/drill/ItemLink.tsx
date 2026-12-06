import { type DrillItem, itemLink } from "@derive-to/dashboards-core";
import { type MouseEvent, type ReactNode, useContext } from "react";
import { useDashboards } from "../context";
import { DrillHostContext } from "./host";
import type { ItemOptions } from "./Items";
import { asItem } from "./item-type";

const plainClick = (event: MouseEvent) =>
	event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;

/**
 * An item's link: the host's `itemHref` when it gives one (its `undefined` turns the link off),
 * else its source's `itemLinks` template, else the server's. A hidden key never has one.
 */
export const hrefOf = (options: ItemOptions, item: DrillItem): string | undefined =>
	options.itemHref === undefined
		? (itemLink(options.itemLinks, item) ?? item.link)
		: options.itemHref(asItem(item));

/** The host's `onItem` for an item it opens (`canOpen`), else none. */
export const openerOf = (options: ItemOptions, item: DrillItem) =>
	options.canOpen === undefined || options.canOpen(asItem(item)) ? options.onItem : undefined;

/** Whether an item opens at all: by its link or by the host. */
export const opens = (options: ItemOptions, item: DrillItem): boolean =>
	hrefOf(options, item) !== undefined || openerOf(options, item) !== undefined;

/** How an item opens: as a link, a button, or not at all. */
export function Opener(props: {
	item: DrillItem;
	options: ItemOptions;
	className: string;
	children: ReactNode;
}) {
	const { link: Link = "a" } = useDashboards();
	const close = useContext(DrillHostContext)?.close;
	const { item, options } = props;
	const href = hrefOf(options, item);
	const onItem = openerOf(options, item);
	const said = close === undefined ? {} : { close };
	if (href === undefined && onItem === undefined)
		return <div className={props.className}>{props.children}</div>;
	if (href === undefined)
		return (
			<button
				type="button"
				className={props.className}
				onClick={(event) => onItem?.(asItem(item), { event, ...said })}
			>
				{props.children}
			</button>
		);
	const onClick = (event: MouseEvent<HTMLAnchorElement>) => {
		if (onItem === undefined || !plainClick(event)) return;
		event.preventDefault();
		onItem(asItem(item), { event, ...said });
	};
	return (
		<Link href={href} className={props.className} onClick={onClick}>
			{props.children}
		</Link>
	);
}
