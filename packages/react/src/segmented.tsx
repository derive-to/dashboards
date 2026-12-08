import type { ReactNode } from "react";

/** One segment: its id, and the words it shows. */
export type Segment<T extends string> = { id: T; label: string };

/**
 * A segmented control: a few buttons that share one edge, one of them pressed (`aria-pressed`),
 * named as a group for a screen reader ("Drawn as"). The pressed one is marked the kit's one way
 * (`.dd-seg`): ink and a raised ground, never the accent and never filled. `after` is drawn
 * inside the same edge, after the segments, such as a "More" menu.
 */
export function Segmented<T extends string>(props: {
	label: string;
	segments: readonly Segment<T>[];
	chosen: T | undefined;
	onPick: (id: T) => void;
	after?: ReactNode;
}) {
	return (
		<fieldset aria-label={props.label} className="dd-seg dd-seg-bar">
			{props.segments.map((s) => (
				<button
					key={s.id}
					type="button"
					aria-pressed={s.id === props.chosen}
					onClick={() => {
						if (s.id !== props.chosen) props.onPick(s.id);
					}}
				>
					{s.label}
				</button>
			))}
			{props.after}
		</fieldset>
	);
}
