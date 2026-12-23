import {
	type Issue,
	isRecord,
	partedDisplay,
	readOptions,
	type Widget,
	type WidgetKind,
} from "@derive-to/dashboards-core";
import { useMemo, useRef } from "react";

type Read = { options?: unknown; issues?: readonly Issue[] };

type Values = Readonly<Record<string, unknown>>;
type Fitted = { typed: Values; options: Values };

/**
 * What a kind reads of options that do not all fit: each as it last fitted, or as it reads now
 * where it changed and fits, and only what does not fit as it was typed.
 */
function overFitted(kind: WidgetKind, { typed: was, options }: Fitted, typed: Values): Values {
	const changed = [...new Set([...Object.keys(was), ...Object.keys(typed)])].filter(
		(name) => typed[name] !== was[name],
	);
	const read = changed.map((name): [string, unknown] => {
		const alone = readOptions(kind, { ...was, [name]: typed[name] });
		return [name, alone.ok ? asValues(alone.options)[name] : typed[name]];
	});
	return { ...options, ...Object.fromEntries(read) };
}

const asValues = (options: unknown): Values => (isRecord(options) ? options : {});

/**
 * A widget's options as its kind reads them; none where they do not fit. While they are being
 * edited they may not fit yet (a required name cleared to type another), so what was typed is
 * given over the last that did, and the field it is typed in stays where it is.
 */
export function useOptions(kind: WidgetKind, display: Widget["display"], editing: boolean): Read {
	const fitted = useRef<Fitted | undefined>(undefined);
	return useMemo(() => {
		const read = readOptions(kind, display);
		const typed = partedDisplay(display).own;
		if (read.ok) {
			fitted.current = { typed, options: asValues(read.options) };
			return { options: read.options };
		}
		const { issues } = read;
		if (!editing || fitted.current === undefined) return { issues };
		return { options: overFitted(kind, fitted.current, typed), issues };
	}, [kind, display, editing]);
}
