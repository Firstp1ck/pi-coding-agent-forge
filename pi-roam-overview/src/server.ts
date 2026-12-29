// The overview plugin on the server: what it keeps, and `Overview`.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { serveOverview } from "./object.ts";
import { serveStore } from "./store.ts";

export default defineFacet((host) => {
	serveStore(host);
	serveOverview(host);
});
