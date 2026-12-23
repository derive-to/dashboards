import { type ReactNode, useState } from "react";
import { useDashboards } from "./context";
import type { AddWidgetProps } from "./Dashboard";
import { kindName, offeredKinds } from "./kinds/opens";
import { Panel } from "./Panel";
import { Widths } from "./Widths";

type Entry = { kind?: string; label: string; icon?: ReactNode };

/** What can be added, in groups: the builder's charts, then the host's kinds as it lists them. */
function useGroups(): [string, Entry[]][] {
	const { renderers, messages } = useDashboards();
	const groups = new Map<string, Entry[]>([["", []]]);
	const put = (group: string, entry: Entry) => {
		groups.set(group, [...(groups.get(group) ?? []), entry]);
	};
	put(messages.charts, { label: messages.chart });
	for (const view of offeredKinds(renderers)) {
		const { kind, icon } = view;
		put(kind.add?.group ?? "", { kind: kind.name, label: kindName(view, messages), icon });
	}
	return [...groups].filter(([, entries]) => entries.length > 0);
}

/** The panel Add widget opens where a host has kinds of its own: every component there is to add. */
export function AddPanel(props: AddWidgetProps) {
	const { messages } = useDashboards();
	// None picked, each kind comes at its own width.
	const [w, setW] = useState<number>();
	return (
		<Panel title={messages.addWidgetTitle} onClose={props.onClose}>
			<Widths
				role="radio"
				now={w}
				pick={(picked) => {
					setW(picked === w ? undefined : picked);
				}}
			/>
			{useGroups().map(([group, entries]) => (
				<fieldset key={group} className="dd-add" {...(group === "" ? {} : { "aria-label": group })}>
					{group === "" ? null : <legend>{group}</legend>}
					{entries.map(({ kind, label, icon }) => (
						<button
							key={kind ?? ""}
							type="button"
							onClick={() => {
								props.onAdd(kind, w);
							}}
						>
							{icon === undefined ? null : (
								<span className="dd-add-icon" aria-hidden="true">
									{icon}
								</span>
							)}
							{label}
						</button>
					))}
				</fieldset>
			))}
		</Panel>
	);
}
