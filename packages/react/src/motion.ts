import { createContext, useContext, useMemo } from "react";

export type MotionMode = "off" | "fast" | "normal";

/** A preset, or a preset with custom timings for the drill dialog. Durations are milliseconds. */
export type DashboardMotion =
	| MotionMode
	| { mode?: MotionMode; openMs?: number; closeMs?: number; easing?: string };

const easing = "cubic-bezier(0.22, 1, 0.36, 1)";
const presets = {
	normal: { mode: "normal", openMs: 520, closeMs: 360, easing },
	fast: { mode: "fast", openMs: 180, closeMs: 120, easing },
	off: { mode: "off", openMs: 0, closeMs: 0, easing },
} as const;

export type MotionSettings = Readonly<{
	mode: MotionMode;
	openMs: number;
	closeMs: number;
	easing: string;
}>;

export const MotionContext = createContext<MotionSettings>(presets.normal);
/** The nearest provider’s selected motion. Custom renderers can read it and honor reduced motion. */
export const useDashboardMotion = () => useContext(MotionContext);

const duration = (value: number | undefined, fallback: number) =>
	value !== undefined && Number.isFinite(value) && value >= 0 ? value : fallback;

/** Web Animations parses easing more strictly than a CSS declaration (for example, no lists). */
export function drillEasing(value: string) {
	if (value === easing || typeof KeyframeEffect === "undefined") return easing;
	try {
		return new KeyframeEffect(null, [], { easing: value }).getTiming().easing ?? easing;
	} catch {
		return easing;
	}
}

function presetFor(mode: MotionMode | undefined) {
	if (mode === "fast") return presets.fast;
	if (mode === "off") return presets.off;
	return presets.normal;
}

/** A fresh options literal with the same values keeps the same context for every tile. */
export function useMotionSettings(setting: DashboardMotion | undefined): MotionSettings {
	const options = typeof setting === "object" ? setting : undefined;
	const preset = presetFor(typeof setting === "string" ? setting : options?.mode);
	const openMs = duration(options?.openMs, preset.openMs);
	const closeMs = duration(options?.closeMs, preset.closeMs);
	const trimmed = options?.easing?.trim() ?? "";
	const selectedEasing = trimmed === "" ? easing : trimmed;
	return useMemo(
		() =>
			preset.mode === "off"
				? preset
				: { mode: preset.mode, openMs, closeMs, easing: selectedEasing },
		[preset, openMs, closeMs, selectedEasing],
	);
}

export const reducedMotionQuery = () => globalThis.matchMedia?.("(prefers-reduced-motion: reduce)");
export const prefersStill = () => reducedMotionQuery()?.matches ?? false;
