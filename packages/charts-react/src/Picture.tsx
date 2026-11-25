import type { Scene } from "@derive-to/dashboards-charts";
import { memo } from "react";
import { usePicture } from "./useScene";

/**
 * Whether a scene draws nothing past its header: no mark, and no words of its own saying why
 * (a chart with no room for its plot, under its title or with none). There the host's words for
 * a chart too small to draw (`noPlot`) stand in for the picture; a chart that says why it draws
 * nothing keeps its own words.
 */
const headerAlone = (scene: Scene | undefined) =>
	scene?.nodes.every((node) => node.part === "header") === true;

/** The SVG is stable while the pointer moves. The overlay is its sibling. */
export const Picture = memo(function Picture({
	scene,
	noPlot,
	markKeys,
}: {
	scene: Scene | undefined;
	noPlot: string | undefined;
	markKeys: boolean;
}) {
	const svg = usePicture(scene, markKeys);
	return (
		<>
			<div
				className="dd-chart-picture"
				aria-hidden="true"
				// biome-ignore lint/security/noDangerouslySetInnerHtml: renderSvg escapes every text and attribute it writes
				dangerouslySetInnerHTML={{ __html: svg }}
			/>
			{noPlot !== undefined && headerAlone(scene) ? (
				<span
					className="dd-tile-state"
					style={{ position: "absolute", inset: 0, lineHeight: "normal" }}
				>
					{noPlot}
				</span>
			) : null}
		</>
	);
});
