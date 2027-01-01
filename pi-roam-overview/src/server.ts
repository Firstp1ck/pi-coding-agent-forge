// The overview plugin on the server: what it keeps, `Overview`, the picked base in Changes, and what the Browser surface needs of the page's CSP.

import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { Http } from "@earendil-works/pi-roam/v1/server";
import { contributeCompare } from "./compare.ts";
import { serveOverview } from "./object.ts";
import { overviewPlugin } from "./plugin.ts";
import { serveStore } from "./store.ts";

/** The page may frame programs on the device it is read on, and nothing else of the web (`web/local-url.ts`). */
const FRAMES: Readonly<Record<string, readonly string[]>> = {
	"frame-src": ["http://localhost:*", "http://127.0.0.1:*"],
};

export default defineFacet((host) => {
	serveStore(host);
	serveOverview(host);
	contributeCompare(host);
	contribute(host, overviewPlugin.id("frames"), (self) => self.contribute(Http, { csp: FRAMES }));
});
