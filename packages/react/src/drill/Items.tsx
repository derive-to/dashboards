import type { DrillItem, DrillItemsView, ItemLinks } from "@derive-to/dashboards-core";
import {
	type ComponentType,
	type MouseEvent,
	type ReactNode,
	useContext,
	useEffect,
	useRef,
} from "react";
import { isNumberType } from "../columns";
import { useDashboards } from "../context";
import { formatCell } from "../format";
import { headOf } from "./counts";
import { DrillHostContext } from "./host";
import { hrefOf, Opener, openerOf, opens } from "./ItemLink";
import {
	columnShape,
	type ItemParts,
	itemParts,
	itemTitle,
	recordField,
	recordParts,
	sortDate,
} from "./item-parts";
import { asItem, type Item } from "./item-type";
import { RecordHeading, RecordRow } from "./RecordRow";
import { RecordPager, useRecordPage } from "./record-page";

/** What a host's own item row is given: the item's link and parts, and how to open it. */
export type ItemHelpers = ItemParts & { href?: string; open?: () => void; view: DrillItemsView };

/** Where an item goes and what a click on it does: the host's, by prop. */
export type ItemOptions = {
	/** Where each source's items open, by source (typed by source once the server is registered). */
	itemLinks?: ItemLinks;
	/** An item's link; `undefined` means this item has none, even when `itemLinks` has a template. */
	itemHref?: (item: Item) => string | undefined;
	/**
	 * A plain left click; Cmd, Ctrl, Shift or a middle click still open the link. `close` closes
	 * the drill the item was listed in, for a host that opens the item over the dashboard.
	 */
	onItem?: (item: Item, context: { event?: MouseEvent; close?: () => void }) => void;
	/** Whether `onItem` opens this item; `false` lists it plain, with no button. All open by default. */
	canOpen?: (item: Item) => boolean;
	renderItem?: (item: Item, helpers: ItemHelpers) => ReactNode;
};

/**
 * The items as a plain table, a column a field. Its first column names each row as the list
 * does (its title, or "Task 12" when no field names it) and opens the item; the title's own
 * column is not repeated, and neither is a field the drill's path fixes.
 */
function Table(props: PageProps) {
	const format = useDashboards();
	const { view } = props;
	const body = useAppendedRow<HTMLTableSectionElement>(props);
	const cell = { ...format, timeZone: props.timeZone };
	// The field the rows are sorted by comes first. A field the path fixes is the same on every
	// row, and the panel's head already says it: it has no column.
	const priority = (member: string) => (member === view.sorted?.member ? 0 : 1);
	const rest = view.columns
		.filter((c) => c.member !== view.title && view.fixed?.includes(c.member) !== true)
		.toSorted((a, b) => priority(a.member) - priority(b.member));
	const named = view.columns.find((c) => c.member === view.title);
	return (
		<section
			className="dd-records-scroll"
			// biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users scroll the table to reach its remaining columns.
			tabIndex={0}
			aria-label={format.messages.drillViews.items}
		>
			<table className="dd-table">
				<thead>
					<tr>
						<th scope="col">
							{named?.label ?? headOf(props.noun, format.locale) ?? format.messages.drillItem}
						</th>
						{rest.map((c) => (
							<th key={c.member} scope="col" data-numeric={isNumberType(c.type)}>
								{c.label}
							</th>
						))}
					</tr>
				</thead>
				<tbody ref={body}>
					{props.items.map((item, i) => (
						<tr key={item.id} tabIndex={-1}>
							<th scope="row">
								<Opener item={item} options={props.options} className="dd-item-cell">
									{itemTitle(named, item, { n: props.start + i + 1, noun: props.noun }, cell)}
									{/* The same cue the list's rows give that the name opens the item. */}
									{opens(props.options, item) ? (
										<>
											{" "}
											<span className="dd-direction" aria-hidden="true">
												›
											</span>
										</>
									) : null}
								</Opener>
							</th>
							{rest.map((c) => (
								<td key={c.member} data-numeric={isNumberType(c.type)} data-type={c.type}>
									{formatCell(item.values[c.member] ?? null, columnShape(c), cell)}
								</td>
							))}
						</tr>
					))}
				</tbody>
			</table>
		</section>
	);
}

/** One item with the host's own row: its parts, its link, and how to open it. */
function helpersOf(
	options: ItemOptions,
	item: DrillItem,
	base: ItemHelpers,
	close: (() => void) | undefined,
): ItemHelpers {
	const href = hrefOf(options, item);
	const onItem = openerOf(options, item);
	return {
		...base,
		...(href === undefined ? {} : { href }),
		...(onItem === undefined
			? {}
			: {
					open: () => {
						onItem(asItem(item), close === undefined ? {} : { close });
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
type PageProps = ListProps & { start: number; loaded: number };

/** Reveal the first new record for keyboard and pointer users, including read-only records. */
function useAppendedRow<T extends HTMLElement>({ loaded, start }: PageProps) {
	const list = useRef<T>(null);
	const seen = useRef(loaded);
	useEffect(() => {
		const before = seen.current;
		seen.current = loaded;
		if (loaded <= before || before === 0 || before < start) return;
		const row = list.current?.children[before - start];
		if (!(row instanceof HTMLElement)) return;
		const target =
			row.querySelector<HTMLElement>("a[href], button:not(:disabled), [tabindex]") ?? row;
		target.focus({ preventScroll: true });
		target.scrollIntoView({ block: "nearest", inline: "nearest" });
	}, [loaded, start]);
	return list;
}

function List(props: PageProps) {
	const close = useContext(DrillHostContext)?.close;
	const format = useDashboards();
	const { view, options } = props;
	const list = useAppendedRow<HTMLUListElement>(props);
	const cell = { ...format, timeZone: props.timeZone };
	const field = recordField(view);
	const sorted = sortDate(view);
	return (
		<ul className="dd-items" ref={list}>
			{props.items.map((item, i) => {
				const render = options.renderItem;
				const row = { n: props.start + i + 1, noun: props.noun };
				return (
					<li key={item.id} tabIndex={-1}>
						{render === undefined ? (
							<Opener item={item} options={options} className="dd-item">
								<RecordRow
									parts={recordParts(view, item, { ...row, date: sorted?.member }, cell)}
									opens={opens(options, item)}
									date={sorted?.label}
									field={field}
									value={
										field && formatCell(item.values[field.member] ?? null, columnShape(field), cell)
									}
								/>
							</Opener>
						) : (
							render(
								asItem(item),
								helpersOf(options, item, { ...itemParts(view, item, row, cell), view }, close),
							)
						)}
					</li>
				);
			})}
		</ul>
	);
}

/** The toggle survives both layouts and takes focus back when the wide table closes. */
function useReturnToSummary(fields: boolean) {
	const toggle = useRef<HTMLButtonElement>(null);
	const previous = useRef(fields);
	useEffect(() => {
		if (previous.current && !fields) toggle.current?.focus({ preventScroll: true });
		previous.current = fields;
	}, [fields]);
	return toggle;
}

/** The same page of records as a summary list or a full table. */
export function Items(
	props: ListProps & {
		count: (range?: { first: number; last: number }) => ReactNode;
		fields: boolean;
		switchMode: () => void;
		Empty?: ComponentType | undefined;
	},
) {
	const format = useDashboards();
	const { view, Empty } = props;
	const toggle = useReturnToSummary(props.fields);
	const page = useRecordPage(props.items);
	const visible = { ...props, start: page.start, items: page.items, loaded: props.items.length };
	if (props.items.length === 0)
		return Empty === undefined ? (
			<p className="dd-tile-state">{format.messages.drillNoItems}</p>
		) : (
			<Empty />
		);
	return (
		<>
			<div className="dd-drill-records-head">
				{props.count(page.paged ? { first: page.start + 1, last: page.end } : undefined)}
				<button
					className="dd-records-switch"
					ref={toggle}
					type="button"
					onClick={props.switchMode}
					aria-expanded={props.fields}
				>
					{props.fields ? format.messages.drillList : format.messages.drillTable}
				</button>
			</div>
			{page.paged && <RecordPager page={page} loaded={props.items.length} />}
			{!props.fields && props.options.renderItem === undefined ? (
				<RecordHeading view={view} noun={props.noun} field={recordField(view)} />
			) : null}
			{props.fields ? <Table {...visible} /> : <List {...visible} />}
		</>
	);
}
