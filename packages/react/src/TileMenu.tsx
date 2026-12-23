import { useContext, useRef, useState } from "react";
import { useDashboards } from "./context";
import { Popover } from "./filters/popover";
import { MenuItem, moveInMenu } from "./menu-items";
import { type TileSteps, TileStepsContext } from "./steps-context";
import { offersOf, stepOf, type TileStep } from "./tile-steps";
import { Widths } from "./Widths";

function Items(props: {
	widgetId: string;
	steps: TileSteps;
	close: () => void;
	onRemove: () => void;
}) {
	const { messages } = useDashboards();
	const { widgetId, steps } = props;
	const now = steps.now();
	if (now === undefined) return null;
	const { doc, tab, selected } = now;
	const offers = offersOf(doc, tab, widgetId);
	const pick = (run: () => void) => () => {
		props.close();
		run();
	};
	const step = (what: TileStep) =>
		pick(() => {
			steps.take((draft, on) => stepOf(draft, on, [widgetId], what));
		});
	return (
		<>
			<Widths
				role="menuitemradio"
				now={offers.width}
				pick={(w) => {
					step({ do: "width", w })();
				}}
			/>
			<MenuItem label={messages.sameWidths} off={!offers.even} onPick={step({ do: "even" })} />
			<MenuItem
				label={messages.stackLeft}
				off={!offers.left}
				onPick={step({ do: "stack", side: "left" })}
			/>
			<MenuItem
				label={messages.stackRight}
				off={!offers.right}
				onPick={step({ do: "stack", side: "right" })}
			/>
			<MenuItem label={messages.moveRowUp} off={!offers.up} onPick={step({ do: "row", by: -1 })} />
			<MenuItem
				label={messages.moveRowDown}
				off={!offers.down}
				onPick={step({ do: "row", by: 1 })}
			/>
			<MenuItem label={messages.duplicate} off={false} onPick={step({ do: "duplicate" })} />
			<MenuItem
				label={messages.addBelow}
				off={false}
				onPick={pick(() => {
					steps.addBelow(widgetId);
				})}
			/>
			<MenuItem
				label={selected.includes(widgetId) ? messages.deselect : messages.select}
				off={false}
				onPick={pick(() => {
					steps.toggle(widgetId);
				})}
			/>
			{offers.tabs.map(({ id, title }) => (
				<MenuItem
					key={id}
					label={messages.moveToTab(title)}
					off={false}
					onPick={step({ do: "tab", to: id })}
				/>
			))}
			<MenuItem label={messages.remove} off={false} onPick={pick(props.onRemove)} />
		</>
	);
}

/**
 * What can be done to a tile beyond editing it, behind one button. Remove is here too: a narrow
 * tile has no room for a button of it.
 */
export function TileMenu(props: { widgetId: string; title: string; onRemove: () => void }) {
	const { widgetId, title, onRemove } = props;
	const { messages } = useDashboards();
	const steps = useContext(TileStepsContext);
	const [open, setOpen] = useState(false);
	const anchor = useRef<HTMLButtonElement>(null);
	const label = messages.arrangeWidget(title);
	const close = () => {
		setOpen(false);
	};
	return (
		<>
			<button
				ref={anchor}
				type="button"
				className="dd-tile-rows dd-tile-arrange"
				aria-label={label}
				aria-haspopup="menu"
				aria-expanded={open}
				onClick={(event) => {
					// Focused as it opens (Safari does not focus a pressed button), so Escape comes back to it.
					event.currentTarget.focus({ preventScroll: true });
					setOpen(!open);
				}}
				onKeyDown={(event) => {
					if (event.key !== "ArrowDown") return;
					event.preventDefault();
					setOpen(true);
				}}
			>
				<span aria-hidden>⋯</span>
			</button>
			<Popover
				anchor={anchor}
				open={open}
				onClose={close}
				label={label}
				role="none"
				align="end"
				className="dd-tab-menu-pop dd-tile-menu-pop"
			>
				<div
					role="menu"
					aria-label={label}
					className="dd-fb-menu"
					onKeyDown={(event) => {
						moveInMenu(event, () => {
							anchor.current?.focus({ preventScroll: true });
							close();
						});
					}}
				>
					{steps === undefined ? null : (
						<Items widgetId={widgetId} steps={steps} close={close} onRemove={onRemove} />
					)}
				</div>
			</Popover>
		</>
	);
}
