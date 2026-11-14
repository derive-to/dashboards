import {
	type DrillItem,
	type DrillItemsView,
	type ItemLinks,
	itemLink,
} from "@derive-to/dashboards-core";
import { type MouseEvent, type ReactNode, useState } from "react";
import { useDashboards } from "../context";
import { formatCell } from "../format";
import type { Item } from "../index";
import { type ItemParts, itemParts, readMode, writeMode } from "./item-parts";
import { asItem } from "./item-type";

/** What a host's own item row is given: the item's link and parts, and how to open it. */
export type ItemHelpers = ItemParts & { href?: string; open?: () => void; view: DrillItemsView };

/** Where an item goes and what a click on it does: the host's, by prop. */
export type ItemOptions = {
	itemLinks?: ItemLinks;
	itemHref?: (item: Item) => string | undefined;
	/** A plain left click; Cmd, Ctrl, Shift or a middle click still open the link. */
	onItem?: (item: Item, context: { event?: MouseEvent }) => void;
	renderItem?: (item: Item, helpers: ItemHelpers) => ReactNode;
};

const plainClick = (event: MouseEvent) =>
	event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;

/** An item's link: the host's `itemHref`, else its source's `itemLinks` template, else the server's. */
const hrefOf = (options: ItemOptions, item: DrillItem) =>
	options.itemHref?.(asItem(item)) ?? itemLink(options.itemLinks, item) ?? item.link;

/** What a row shows: its title and meta line, its badge, and a chevron when it opens. */
function RowBody({ parts, opens }: { parts: ItemParts; opens: boolean }) {
	return (
		<>
			<span className="dd-item-text">
				<strong className="dd-item-title">{parts.title}</strong>
				{parts.meta.length === 0 ? null : (
					<span className="dd-item-meta">{parts.meta.join(" · ")}</span>
				)}
			</span>
			{parts.badge === undefined ? null : (
				<span className="dd-item-badge" data-tone={parts.badge.tone ?? "neutral"}>
					{parts.badge.text}
				</span>
			)}
			{opens ? (
				<span className="dd-item-go" aria-hidden="true">
					›
				</span>
			) : null}
		</>
	);
}

/** One item as a list row: a link, a button, or plain text, by what the host gave. */
function Row(props: { item: DrillItem; parts: ItemParts; options: ItemOptions }) {
	const { link: Link = "a" } = useDashboards();
	const { item, parts, options } = props;
	const href = hrefOf(options, item);
	const onItem = options.onItem;
	const body = <RowBody parts={parts} opens={href !== undefined || onItem !== undefined} />;
	if (href === undefined && onItem === undefined) return <div className="dd-item">{body}</div>;
	if (href === undefined)
		return (
			<button
				type="button"
				className="dd-item"
				onClick={(event) => onItem?.(asItem(item), { event })}
			>
				{body}
			</button>
		);
	const onClick = (event: MouseEvent<HTMLAnchorElement>) => {
		if (onItem === undefined || !plainClick(event)) return;
		event.preventDefault();
		onItem(asItem(item), { event });
	};
	return (
		<Link href={href} className="dd-item" onClick={onClick}>
			{body}
		</Link>
	);
}

/** Every column of the items as a plain table, for wide records. */
function Table({ view, items }: { view: DrillItemsView; items: readonly DrillItem[] }) {
	const format = useDashboards();
	return (
		<div className="dd-records-scroll">
			<table className="dd-table">
				<thead>
					<tr>
						{view.columns.map((c) => (
							<th key={c.member} scope="col">
								{c.label}
							</th>
						))}
					</tr>
				</thead>
				<tbody>
					{items.map((item) => (
						<tr key={item.id}>
							{view.columns.map((c) => (
								<td key={c.member}>
									{formatCell(item.values[c.member] ?? null, { type: c.type }, format)}
								</td>
							))}
						</tr>
					))}
				</tbody>
			</table>
		</div>
	);
}

/** One item with the host's own row: its parts, its link, and how to open it. */
function helpersOf(options: ItemOptions, item: DrillItem, base: ItemHelpers): ItemHelpers {
	const href = hrefOf(options, item);
	const onItem = options.onItem;
	return {
		...base,
		...(href === undefined ? {} : { href }),
		...(onItem === undefined
			? {}
			: {
					open: () => {
						onItem(asItem(item), {});
					},
				}),
	};
}

/** The items as a list: the default row, or the host's own (`renderItem`). */
function List(props: {
	view: DrillItemsView;
	items: readonly DrillItem[];
	options: ItemOptions;
	noun?: string | undefined;
}) {
	const format = useDashboards();
	const { view, options } = props;
	return (
		<ul className="dd-items">
			{props.items.map((item, i) => {
				const parts = itemParts(view, item, { n: i + 1, noun: props.noun }, format);
				const render = options.renderItem;
				return (
					<li key={item.id}>
						{render === undefined ? (
							<Row item={item} parts={parts} options={options} />
						) : (
							render(asItem(item), helpersOf(options, item, { ...parts, view }))
						)}
					</li>
				);
			})}
		</ul>
	);
}

/** The items as a list (the default) or a table, the choice kept in this browser. */
export function Items(props: {
	view: DrillItemsView;
	items: readonly DrillItem[];
	options: ItemOptions;
	/** What one item is called, to number them when they have no title field. */
	noun?: string | undefined;
}) {
	const format = useDashboards();
	const { view } = props;
	const [mode, setMode] = useState(() => readMode(view.source));
	if (props.items.length === 0)
		return <p className="dd-tile-state">{format.messages.drillNoItems}</p>;
	return (
		<>
			<fieldset className="dd-drill-modes" aria-label={format.messages.drillViews.items}>
				{(["list", "table"] as const).map((m) => (
					<button
						key={m}
						type="button"
						aria-pressed={mode === m}
						onClick={() => {
							setMode(m);
							writeMode(view.source, m);
						}}
					>
						{m === "list" ? format.messages.drillList : format.messages.drillTable}
					</button>
				))}
			</fieldset>
			{mode === "table" ? <Table view={view} items={props.items} /> : <List {...props} />}
		</>
	);
}
