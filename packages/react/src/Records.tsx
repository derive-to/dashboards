import type { RecordsResponse, Widget } from "@derive-to/dashboards-core";
import { useEffect, useRef } from "react";
import useSWRInfinite from "swr/infinite";
import { useDashboards } from "./context";
import { formatCell } from "./format";
import { useDashboardScope } from "./scope";

const PAGE = 50;

type Props = { widgetId: string; widget: Widget; onClose: () => void };

/**
 * Pages of the rows behind a tile, fetched as the viewer asks for more: each after the last row
 * of the page before (its `next` cursor), so a deep page costs what the first does.
 */
function usePages(widgetId: string) {
	const { client } = useDashboards();
	const { dashboardId, picks, draft } = useDashboardScope();
	return useSWRInfinite<RecordsResponse>(
		(index, previous: RecordsResponse | null) =>
			index > 0 && previous?.next === undefined
				? null
				: ["dd-records", dashboardId, widgetId, picks, previous?.next ?? null, draft],
		([, , , , after]: readonly [string, string, string, unknown, string | null, unknown]) =>
			client.records({
				dashboardId,
				widgetId,
				picks,
				...(after === null ? {} : { after }),
				limit: PAGE,
				...(draft === undefined ? {} : { draft }),
			}),
	);
}

function RowsTable({ page, rows }: { page: RecordsResponse; rows: RecordsResponse["rows"] }) {
	const format = useDashboards();
	if (rows.length === 0) return <p className="dd-tile-state">{format.messages.noRows}</p>;
	return (
		<div className="dd-records-scroll">
			<table className="dd-table">
				<thead>
					<tr>
						{page.columns.map((c) => (
							<th key={c.member} scope="col">
								{c.label}
							</th>
						))}
					</tr>
				</thead>
				<tbody>
					{rows.map((row, i) => (
						// biome-ignore lint/suspicious/noArrayIndexKey: the server orders rows by the source's key, so a row's place is its identity.
						<tr key={i}>
							{row.map((cell, j) => (
								<td key={page.columns[j]?.member ?? j}>
									{formatCell(cell, page.columns[j], format)}
								</td>
							))}
						</tr>
					))}
				</tbody>
			</table>
		</div>
	);
}

/**
 * The rows behind a tile, in a modal dialog: the same tenant, policy, lock and filters as the
 * tile, a page at a time. Escape or Close closes it.
 */
export function RecordsPanel({ widgetId, widget, onClose }: Props) {
	const dialog = useRef<HTMLDialogElement>(null);
	const pages = usePages(widgetId);
	const { messages } = useDashboards();
	useEffect(() => {
		dialog.current?.showModal();
	}, []);
	const first = pages.data?.[0];
	const more = pages.data?.at(-1)?.next !== undefined;
	return (
		<dialog
			ref={dialog}
			className="dd-records"
			aria-label={messages.rowsBehind(widget.title)}
			onClose={onClose}
		>
			<header className="dd-records-header">
				<h3>{widget.title}</h3>
				<button type="button" onClick={() => dialog.current?.close()}>
					{messages.close}
				</button>
			</header>
			{pages.error === undefined ? null : (
				<p role="alert" className="dd-tile-error">
					{messages.rowsFailed}
				</p>
			)}
			{first === undefined ? (
				<p aria-busy="true">{messages.loading}</p>
			) : (
				<RowsTable page={first} rows={(pages.data ?? []).flatMap((p) => p.rows)} />
			)}
			{more ? (
				<button
					type="button"
					className="dd-records-more"
					onClick={() => void pages.setSize(pages.size + 1)}
				>
					{messages.showMore}
				</button>
			) : null}
		</dialog>
	);
}
