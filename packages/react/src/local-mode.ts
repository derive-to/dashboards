import type { LocalOptions } from "./local-tiles";

/** Local answers off, drawn, or only checked against the server's (`onMismatch` or `onCheck`). */
export const modeOf = (local?: LocalOptions) => {
	if (local === undefined) return "off";
	return local.onMismatch === undefined && local.onCheck === undefined ? "on" : "check";
};
