/** A formatted headline. The host owns the unit, supporting text and choice of metric. */
export type MetricCardProps = {
	label: string;
	value: string | number | null;
	detail?: string;
	className?: string;
	/** Choosing the card: what it opens or shows. */
	onSelect?: () => void;
	/** Whether it is the one chosen, for a card that stays chosen. Left out where it opens something. */
	selected?: boolean;
};

/** A single focus target when selectable, ordinary text when read-only. */
export function MetricCard({
	label,
	value,
	detail,
	className,
	selected,
	onSelect,
}: MetricCardProps) {
	const style = className === undefined ? "dd-metric-card" : `dd-metric-card ${className}`;
	const shown = typeof value === "number" && !Number.isFinite(value) ? null : value;
	const content = (
		<>
			<span className="dd-metric-label">{label}</span>
			<strong className="dd-metric-value">{shown ?? "—"}</strong>
			{detail === undefined ? null : <small className="dd-metric-detail">{detail}</small>}
		</>
	);
	return onSelect === undefined ? (
		<div className={style}>{content}</div>
	) : (
		<button type="button" className={style} aria-pressed={selected} onClick={onSelect}>
			{content}
		</button>
	);
}
