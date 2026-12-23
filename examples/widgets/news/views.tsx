import {
	ColumnMenu,
	type EditorProps,
	fitted,
	kindView,
	type OwnData,
	type OwnRequest,
	type OwnRows,
	type OwnTileProps,
	type TileProps,
	useTable,
} from "derive-dashboards/react";
import { useEffect, useState } from "react";
import { DESKS, stories, words } from "./kinds.ts";
import type { Asked, storiesOf } from "./stories.ts";

function Words({ options, editing }: TileProps<typeof words>) {
	const { text } = options;
	if (editing?.active !== true) return <p className="words">{text}</p>;
	return (
		<textarea
			className="words"
			aria-label="Words"
			value={text}
			onChange={(event) => {
				editing.update({ text: event.target.value }, { step: "text" });
			}}
		/>
	);
}

/** The newsroom's own endpoint, asked however its app asks for anything. */
async function ask(asked: Asked): Promise<ReturnType<typeof storiesOf>> {
	const response = await fetch(`/news/stories?asked=${encodeURIComponent(JSON.stringify(asked))}`);
	if (!response.ok) throw new Error("The stories could not be read.");
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the newsroom's own server, whose answer this is
	return (await response.json()) as ReturnType<typeof storiesOf>;
}

const open = (id: string) => {
	window.location.hash = `story/${id}`;
};

const COLUMNS = [
	{ id: "title", label: "Story", type: "text", sortable: true },
	{ id: "readers", label: "Readers", type: "number", sortable: true },
	{ id: "edited", label: "Edited", type: "time", sortable: true },
] as const;

function useStories(at: { options: { desk: Asked["desk"] }; request: OwnRequest }): OwnData {
	const { desk } = at.options;
	const { key, sort } = at.request;
	const [most, setMost] = useState(4);
	const [again, setAgain] = useState(0);
	const [data, setData] = useState<OwnData>({ state: "loading" });
	// biome-ignore lint/correctness/useExhaustiveDependencies: `key` is the desk, the order and all else the request holds; `again` asks once more.
	useEffect(() => {
		let left = false;
		const order = sort === undefined ? {} : { by: sort.id, down: sort.way === "descending" };
		const asked = { desk, ...order };
		const read = async () => {
			try {
				const { stories: found, count } = await ask({ ...asked, most });
				if (left) return;
				const rows: OwnRows = {
					for: key,
					columns: COLUMNS,
					rows: found.map(({ id, title, readers, edited }) => ({
						id,
						cells: { title, readers, edited },
						open: () => {
							open(id);
						},
					})),
					count,
					...(count > found.length
						? {
								more: () => {
									setMost((now) => now + 4);
								},
							}
						: {}),
					csv: async () => {
						const every = await ask({ ...asked, most: count });
						return [
							["Story", "Readers"],
							...every.stories.map((story) => [story.title, String(story.readers)]),
						];
					},
				};
				setData({ state: "ready", rows });
			} catch (error) {
				if (left) return;
				setData({
					state: "failed",
					error: { message: error instanceof Error ? error.message : "The stories were not read." },
					retry: () => {
						setAgain((now) => now + 1);
					},
				});
			}
		};
		void read();
		return () => {
			left = true;
		};
	}, [key, most, again]);
	return data;
}

function Stories({ data, options, editing, locale, fit }: OwnTileProps<typeof stories>) {
	const table = useTable(data.own, { ...options, editing, locale });
	const { sorted, sort, edit } = table;
	return (
		<div {...fitted(fit)} className="stories" aria-busy={data.own.updating === true}>
			<table>
				<thead>
					<tr>
						{table.columns.map((column) => (
							<th key={column.id} style={{ width: column.width }}>
								{edit === undefined ? (
									<button
										type="button"
										onClick={() => {
											const down = sorted?.id === column.id && sorted.way === "descending";
											sort({ id: column.id, way: down ? "ascending" : "descending" });
										}}
									>
										{column.label}
									</button>
								) : (
									<ColumnMenu column={column} edit={edit} sorting={{ sorted, sort }} />
								)}
							</th>
						))}
					</tr>
				</thead>
				<tbody>
					{table.rows.map((row) => (
						<tr key={row.id}>
							{table.columns.map(({ id }) => (
								<td key={id} {...(id === "title" ? row.mark(id) : {})}>
									{row.text(id)}
								</td>
							))}
						</tr>
					))}
				</tbody>
			</table>
			{table.more === undefined ? null : (
				<button type="button" onClick={table.more}>
					{table.rows.length} of {table.count}
				</button>
			)}
		</div>
	);
}

function DeskEditor({ options, update }: EditorProps<typeof stories>) {
	return (
		<fieldset>
			<legend>Desk</legend>
			{DESKS.map((desk) => (
				<label key={desk}>
					<input
						type="radio"
						name="desk"
						checked={options.desk === desk}
						onChange={() => {
							update({ desk });
						}}
					/>
					{desk}
				</label>
			))}
		</fieldset>
	);
}

export const views = [
	kindView(words, { Tile: Words, icon: "¶" }),
	kindView(stories, { Tile: Stories, Editor: DeskEditor, useData: useStories, icon: "☰" }),
];
