import type { DrillItemsView, ItemColumn } from "@derive-to/dashboards-core";
import type { ReactNode } from "react";
import { isNumberType } from "../columns";
import { useDashboards } from "../context";
import { headOf } from "./counts";
import type { recordParts } from "./item-parts";

export function RecordRow(props: {
	parts: ReturnType<typeof recordParts>;
	field?: ItemColumn | undefined;
	value?: ReactNode;
	date?: string | undefined;
	opens: boolean;
}) {
	const { parts, field } = props;
	return (
		<>
			<span className="dd-record-name">
				<strong>{parts.title}</strong>
				{/* The space stays outside the arrow: an inline block drops its own leading space. */}
				{props.opens ? (
					<>
						{" "}
						<span className="dd-direction" aria-hidden="true">
							›
						</span>
					</>
				) : null}
				{parts.value === undefined ? null : (
					<small>
						<span className="dd-sr-only">{props.date} </span>
						{parts.value}
					</small>
				)}
				{parts.badge === undefined ? null : (
					<span className="dd-item-badge" data-tone={parts.badge.tone}>
						{parts.badge.text}
					</span>
				)}
			</span>
			{field === undefined ? null : (
				<span className="dd-record-field" data-numeric={isNumberType(field.type)}>
					<span className="dd-sr-only">{field.label} </span>
					{props.value}
				</span>
			)}
		</>
	);
}

export function RecordHeading(props: {
	view: DrillItemsView;
	noun?: string | undefined;
	field?: ItemColumn | undefined;
}) {
	const { messages, locale } = useDashboards();
	const name =
		props.view.columns.find((c) => c.member === props.view.title)?.label ??
		headOf(props.noun, locale) ??
		messages.drillItem;
	return (
		<div className="dd-record-heading" aria-hidden="true">
			<span>{name}</span>
			{props.field === undefined ? null : (
				<span data-numeric={isNumberType(props.field.type)}>{props.field.label}</span>
			)}
		</div>
	);
}
