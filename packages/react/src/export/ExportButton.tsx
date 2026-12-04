import type { TileAnswer } from "@derive-to/dashboards-core";
import { useDashboards } from "../context";
import { csvOf } from "./csv";
import { downloadCsv } from "./download";

/**
 * A tile's button that saves its answer as a CSV file named by the tile's title: the rows and
 * columns the tile shows, as data. Not drawn where the provider turns exports off. It is one of
 * the tile's roving stops (`data-roving`), reached by the arrow keys past its data.
 */
export function ExportButton({
	title,
	answer,
	disabled = false,
}: {
	title: string;
	answer: TileAnswer;
	/** While the tile reads its next answer: the one on screen is no longer the one asked for. */
	disabled?: boolean;
}) {
	const { messages, csv } = useDashboards();
	if (!csv) return null;
	return (
		<button
			type="button"
			className="dd-tile-rows"
			data-roving=""
			tabIndex={-1}
			aria-label={messages.csvLabel(title)}
			disabled={disabled}
			onClick={() => {
				downloadCsv(title, csvOf(answer, messages));
			}}
		>
			{messages.csv}
		</button>
	);
}
