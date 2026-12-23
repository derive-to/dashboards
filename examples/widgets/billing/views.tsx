import { kitKinds } from "derive-dashboards/kinds";
import {
	ColumnMenu,
	fitted,
	kindView,
	MenuStep,
	type TileProps,
	useDashboardEditor,
	useTable,
} from "derive-dashboards/react";

/** Billing's rates from dollars: its own, so nothing the server is told of. */
const RATES: Readonly<Record<string, number>> = { USD: 1, EUR: 0.92, GBP: 0.79 };

/** What billing keeps of a widget that is no concern of the library's: the currency it is shown in. */
type Kept = { v: number; widgets?: Record<string, { currency?: string }> };

function useCurrency(dashboardId = "", widgetId = "") {
	const currency = useDashboardEditor(dashboardId, ({ doc }) => {
		const kept: Kept | undefined = doc?.ext?.["billing"];
		return kept?.widgets?.[widgetId]?.currency ?? "USD";
	});
	const { apply } = useDashboardEditor(dashboardId);
	const show = (to: string) => {
		const edit = { in: "widgets", set: { [widgetId]: { currency: to } } };
		void apply([{ type: "ext.set", app: "billing", v: 1, edit }]);
	};
	return { currency, show };
}

/** The library's table, drawn as billing draws its tables: the numbers and the builder stay the library's. */
function HouseTable(props: TileProps<typeof kitKinds.table>) {
	const { data, options, editing, locale, fit, widgetId, dashboardId } = props;
	const table = useTable(data.main, { ...options, editing, locale });
	const { currency, show } = useCurrency(dashboardId, widgetId);
	const inDollars = new Set(
		data.main.answer.columns.flatMap((column, i) =>
			column.unit === "USD" ? [data.main.columns[i]?.id] : [],
		),
	);
	const money = new Intl.NumberFormat(locale, { style: "currency", currency });
	return (
		<table {...fitted(fit)} className="house">
			<thead>
				<tr>
					{table.columns.map((column) => (
						<th key={column.id} style={{ width: column.width }} data-type={column.type}>
							{table.edit === undefined ? (
								column.label
							) : (
								<ColumnMenu column={column} edit={table.edit} sorting={table}>
									{(close) =>
										inDollars.has(column.id)
											? Object.keys(RATES).map((to) => (
													<MenuStep
														key={to}
														label={`Show in ${to}`}
														off={to === currency}
														onPick={() => {
															close();
															show(to);
														}}
													/>
												))
											: null
									}
								</ColumnMenu>
							)}
						</th>
					))}
				</tr>
			</thead>
			<tbody>
				{table.rows.map((row) => (
					<tr key={row.id}>
						{table.columns.map(({ id, type }) => (
							<td key={id} data-type={type} {...row.mark(id)}>
								{inDollars.has(id) && currency !== "USD"
									? money.format(Number(row.value(id)) * (RATES[currency] ?? 1))
									: row.text(id)}
							</td>
						))}
					</tr>
				))}
			</tbody>
		</table>
	);
}

export const views = [kindView(kitKinds.table, { Tile: HouseTable })];
