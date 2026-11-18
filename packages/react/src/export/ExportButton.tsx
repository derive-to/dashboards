import type { TileAnswer } from "@derive-to/dashboards-core";
import { useDashboards } from "../context";
import { csvOf } from "./csv";
import { download, fileName } from "./download";

/**
 * A tile's button that saves its answer as a CSV file named by the tile's title: the rows and
 * columns the tile shows, as data. Not drawn where the provider turns exports off.
 */
export function ExportButton({ title, answer }: { title: string; answer: TileAnswer }) {
	const { messages, csv } = useDashboards();
	if (!csv) return null;
	return (
		<button
			type="button"
			className="dd-tile-rows"
			aria-label={messages.csvLabel(title)}
			onClick={() => {
				download(fileName(title, "csv"), csvOf(answer, messages), "text/csv;charset=utf-8");
			}}
		>
			{messages.csv}
		</button>
	);
}
