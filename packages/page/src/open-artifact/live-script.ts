/** The tool a live page calls for its answers. open-artifact's own tools all start `artifact_`. */
export const TOOL = "artifact_dd_answers";

/**
 * What runs in an artifact before the page script, where the host turned live pages on: it
 * tells the page script how to ask (`globalThis.deriveDataPage`, which the script reads as it
 * starts). `window.artifact` is open-artifact's own object in the frame; its `call` reaches
 * the host's tools as whoever is viewing, and fails with a reason where the page is opened on
 * its own.
 */
export const LIVE_SCRIPT = `globalThis.deriveDataPage={live:function(questions){return window.artifact.call(${JSON.stringify(TOOL)},{questions:questions}).then(function(result){return result&&result.answers})}};`;
