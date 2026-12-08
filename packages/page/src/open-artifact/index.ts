// Data pages inside open-artifact (npm: @aniraga/open-artifact-server): a plugin for its
// server, so a report is kept in a company's own admin with comments, versions and access by
// role. The page script comes with the plugin; a page is checked against the dashboards
// endpoint as it is published; and, where the host says so, a page that holds no answers asks
// for them as it opens, as whoever opens it. Node only: the plugin reads the page script from
// this package. Nothing here imports open-artifact: the host passes its module in, so the
// plugin's tool is built with the kit's own schema library and no second copy.

import { pageScript } from "../fill/runtime";
import { type ArtifactKit, type DataPagesOptions, dataPagesWith } from "./plugin";

export type { ArtifactActor, ArtifactKit, DataPagesOptions } from "./plugin";

/**
 * Data pages as an open-artifact plugin. With it in a server's `plugins`:
 *
 * - `<dd-chart>` and `<dd-value>` draw in every artifact, from the page script this package
 *   ships. A page needs no script tag of its own; one it has is left out as it is served.
 * - Publishing a version checks its data elements against the dashboards endpoint as the
 *   publisher (`checkPage`) and refuses it with each problem named.
 * - Each chart can be commented on, named in the comment by its widget's title.
 * - With `live`, a page whose elements hold no answers asks for them as it opens, as whoever
 *   opens it; such a version is refused for export, since a saved copy would hold no numbers.
 *
 * A filled page shows what its filler could read to everyone who may open the artifact. A live
 * page runs its questions as its reader, so whoever may publish to an artifact decides what
 * its readers' own access is used to ask: give `edit` to people you would let see what those
 * readers see.
 */
export function dataPages<Plugin>(kit: ArtifactKit<Plugin>, options: DataPagesOptions): Plugin {
	return dataPagesWith(kit, options, { script: pageScript });
}
