import { drawsItself, type TileRendererProps } from "./props";

/** A text tile's words, as paragraphs split by blank lines. */
const paragraphsOf = (body: unknown): string[] =>
	typeof body === "string"
		? body
				.split(/\n\s*\n/u)
				.map((p) => p.trim())
				.filter((p) => p !== "")
		: [];

/**
 * A text tile: a card of words beside the charts (what a tab shows, how to read it). It reads
 * nothing, so it draws itself, in the same card as every tile.
 */
export const TextTile = drawsItself(function TextTile({ widget }: TileRendererProps) {
	const paragraphs = paragraphsOf(widget.display?.["body"]);
	return (
		<section className="dd-tile dd-text-tile" data-kind="text">
			<header className="dd-tile-header">
				<h3 className="dd-tile-title" title={widget.title}>
					{widget.title}
				</h3>
			</header>
			<div className="dd-tile-body dd-text-body">
				{paragraphs.map((p, i) => (
					// The paragraphs of one text have no id but their place, which never moves.
					// oxlint-disable-next-line react/no-array-index-key -- a text's paragraphs keep their order
					<p key={i}>{p}</p>
				))}
			</div>
		</section>
	);
});
