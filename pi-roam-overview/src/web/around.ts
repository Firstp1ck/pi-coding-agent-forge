// Puts a component of ours around the page's own for a token. A token gives its replacement no `BuiltIn`, so the
// implementation is taken from the registry first; another plugin replacing the same token conflicts with this one.

import { contribute, type FacetHost, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { Components, componentOf } from "@earendil-works/pi-roam/v1/web";
import type { ComponentType } from "react";
import { overviewPlugin } from "../plugin.ts";

/** A component's token, by its shape: Pi Roam doesn't export the type. */
type Token<Props> = { readonly name: string; readonly "~props"?: (props: Props) => Props };

export function contributeAround<Props>(
	host: FacetHost<PiRoamPrincipal>,
	name: string,
	token: Token<Props>,
	around: (BuiltIn: ComponentType<Props>) => ComponentType<Props>,
): void {
	contribute(host, overviewPlugin.id(name), (self) => {
		const components = self.registry(Components);
		const ours = self.writable<readonly ReturnType<typeof componentOf>[]>([]);
		self.contribute(Components, ours);
		let theirs: ComponentType<Props> | undefined;
		let mine: ComponentType<Props> | undefined;
		const wrap = (value: typeof components.value) => {
			const found = value?.get(token.name)?.value.component as ComponentType<Props> | undefined;
			if (found === undefined || found === mine || found === theirs) return;
			theirs = found;
			mine = around(found);
			ours.set([componentOf(token, mine, { replaces: true })]);
		};
		wrap(components.value);
		self.on(components, ({ value }) => wrap(value));
	});
}
