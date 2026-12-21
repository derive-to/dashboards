import { useHostComponents } from "./context";

/** The host's icon for a dimension's value, when it draws one (`components.ValueIcon`). */
export function ValueIcon(props: { dimension: string; value: string }) {
	const Icon = useHostComponents().ValueIcon;
	return Icon ? (
		<span className="dd-value-icon" aria-hidden="true">
			<Icon {...props} />
		</span>
	) : null;
}
