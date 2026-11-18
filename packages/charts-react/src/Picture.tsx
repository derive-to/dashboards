import type { Scene } from "@derive-to/dashboards-charts";
import { memo } from "react";
import { usePicture } from "./useScene";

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
			{noPlot !== undefined && scene?.nodes.length === 0 ? (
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
