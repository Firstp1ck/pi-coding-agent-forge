import { arr, method, obj, plugin, Session, SessionId, unknown } from "@earendil-works/pi-roam/v1";

/** Appends entries to a session's main conversation as they are, for the server alone. */
export const Seed = plugin("firstpick.prompt-rail-seed").remote("seed", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	state: {},
	methods: { append: method(obj({ entries: arr(unknown()) }), obj({ ids: arr(unknown()) })) },
});
