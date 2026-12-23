import {
	type Issue,
	partedDisplay,
	readOptions,
	type Widget,
	type WidgetKind,
} from "@derive-to/dashboards-core";
import { useMemo, useRef } from "react";

type Read = { options?: unknown; issues?: readonly Issue[] };

/**
 * A widget's options as its kind reads them; none where they do not fit. While they are being
 * edited they may not fit yet (a required name cleared to type another), so what was typed is
 * given over the last that did, and the field it is typed in stays where it is.
 */
export function useOptions(kind: WidgetKind, display: Widget["display"], editing: boolean): Read {
	const fitted = useRef<unknown>(undefined);
	return useMemo(() => {
		const read = readOptions(kind, display);
		if (read.ok) {
			fitted.current = read.options;
			return { options: read.options };
		}
		const { issues } = read;
		if (!editing || fitted.current === undefined) return { issues };
		return { options: { ...fitted.current, ...partedDisplay(display).own }, issues };
	}, [kind, display, editing]);
}
