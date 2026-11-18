import {
	type DrillItem,
	type DrillItemsView,
	type ItemLinks,
	itemLink,
} from "@derive-to/dashboards-core";
import {
	type ComponentType,
	type MouseEvent,
	type ReactNode,
	useEffect,
	useRef,
	useState,
} from "react";
import { useDashboards } from "../context";
import { formatCell } from "../format";
import type { Item } from "../index";
import { RowBody } from "../RowBody";
import { columnShape, type ItemParts, itemParts, readMode, writeMode } from "./item-parts";
import { asItem } from "./item-type";

/** What a host's own item row is given: the item's link and parts, and how to open it. */
export type ItemHelpers = ItemParts & { href?: string; open?: () => void; view: DrillItemsView };

/** Where an item goes and what a click on it does: the host's, by prop. */
export type ItemOptions = {
	/** Where each source's items open, by source (typed by source once the server is registered). */
	itemLinks?: ItemLinks;
	/** An item's link; `undefined` means this item has none, even when `itemLinks` has a template. */
	itemHref?: (item: Item) => string | undefined;
	/** A plain left click; Cmd, Ctrl, Shift or a middle click still open the link. */
	onItem?: (item: Item, context: { event?: MouseEvent }) => void;
	renderItem?: (item: Item, helpers: ItemHelpers) => ReactNode;
};

const plainClick = (event: MouseEvent) =>
	event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;

/**
 * An item's link: the host's `itemHref` when it gives one (its `undefined` turns the link off),
 * else its source's `itemLinks` template, else the server's. A hidden key never has one.
 */
const hrefOf = (options: ItemOptions, item: DrillItem): string | undefined =>
	options.itemHref === undefined
		? (itemLink(options.itemLinks, item) ?? item.link)
		: options.itemHref(asItem(item));

/** How an item opens: as a link, a button, or not at all. */
function Opener(props: {
	item: DrillItem;
	options: ItemOptions;
	className: string;
	children: ReactNode;
}) {
	const { link: Link = "a" } = useDashboards();
	const { item, options } = props;
	const href = hrefOf(options, item);
	const onItem = options.onItem;
	if (href === undefined && onItem === undefined)
		return <div className={props.className}>{props.children}</div>;
	if (href === undefined)
		return (
			<button
				type="button"
				className={props.className}
				onClick={(event) => onItem?.(asItem(item), { event })}
			>
				{props.children}
			</button>
		);
	const onClick = (event: MouseEvent<HTMLAnchorElement>) => {
		if (onItem === undefined || !plainClick(event)) return;
		event.preventDefault();
		onItem(asItem(item), { event });
	};
	return (
		<Link href={href} className={props.className} onClick={onClick}>
			{props.children}
		</Link>
	);
}

/** A noun as a column heading: "task" reads "Task". */
/** Whether a record's column holds numbers: they are set to the right, as a table's values are. */
const isNumber = (column: { type: string }) =>
	column.type === "int" ||
	column.type === "decimal" ||
	column.type === "float" ||
	column.type === "number";

const headOf = (noun: string | undefined) =>
	noun === undefined ? undefined : `${noun.charAt(0).toLocaleUpperCase()}${noun.slice(1)}`;

/**
 * Every column of the items as a plain table. Its first column names each row as the list does
 * (its title, or "Task 12" when no field names it) and opens the item; the title's own column is
 * not repeated.
 */
function Table(props: {
	view: DrillItemsView;
	items: readonly DrillItem[];
	options: ItemOptions;
	noun?: string | undefined;
	timeZone?: string | undefined;
}) {
	const format = useDashboards();
	const { view } = props;
	const cell = { ...format, timeZone: props.timeZone };
	const rest = view.columns.filter((c) => c.member !== view.title);
	const named = view.columns.find((c) => c.member === view.title);
	return (
		<div className="dd-records-scroll">
			<table className="dd-table">
				<thead>
					<tr>
						<th scope="col">{named?.label ?? headOf(props.noun) ?? format.messages.drillItem}</th>
						{rest.map((c) => (
							<th key={c.member} scope="col" data-numeric={isNumber(c)}>
								{c.label}
							</th>
						))}
					</tr>
				</thead>
				<tbody>
					{props.items.map((item, i) => (
						<tr key={item.id}>
							<th scope="row">
								<Opener item={item} options={props.options} className="dd-item-cell">
									{itemParts(view, item, { n: i + 1, noun: props.noun }, cell).title}
								</Opener>
							</th>
							{rest.map((c) => (
								<td key={c.member} data-numeric={isNumber(c)}>
									{formatCell(item.values[c.member] ?? null, columnShape(c), cell)}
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

type ListProps = {
	view: DrillItemsView;
	items: readonly DrillItem[];
	options: ItemOptions;
	noun?: string | undefined;
	timeZone?: string | undefined;
};

/** The items as a list: the default row, or the host's own (`renderItem`). After Show more, the first new row takes focus. */
function List(props: ListProps) {
	const format = useDashboards();
	const { view, options } = props;
	const list = useRef<HTMLUListElement>(null);
	const seen = useRef(props.items.length);
	useEffect(() => {
		const before = seen.current;
		seen.current = props.items.length;
		if (props.items.length <= before || before === 0) return;
		list.current?.children[before]?.querySelector<HTMLElement>("a, button, [tabindex]")?.focus();
	}, [props.items.length]);
	const cell = { ...format, timeZone: props.timeZone };
	return (
		<ul className="dd-items" ref={list}>
			{props.items.map((item, i) => {
				const parts = itemParts(view, item, { n: i + 1, noun: props.noun }, cell);
				const render = options.renderItem;
				const opens = hrefOf(options, item) !== undefined || options.onItem !== undefined;
				return (
					<li key={item.id}>
						{render === undefined ? (
							<Opener item={item} options={options} className="dd-item">
								<RowBody row={{ ...parts, opens }} family="item" />
							</Opener>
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
export function Items(props: ListProps & { Empty?: ComponentType | undefined }) {
	const format = useDashboards();
	const { view, Empty } = props;
	const [mode, setMode] = useState(() => readMode(view.source));
	if (props.items.length === 0)
		return Empty === undefined ? (
			<p className="dd-tile-state">{format.messages.drillNoItems}</p>
		) : (
			<Empty />
		);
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
			{mode === "table" ? <Table {...props} /> : <List {...props} />}
		</>
	);
}
