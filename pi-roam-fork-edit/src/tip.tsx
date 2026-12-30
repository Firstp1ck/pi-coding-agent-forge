import { Tooltip } from "@earendil-works/elanor-react";
import { useNarrowViewport } from "@earendil-works/pi-roam/v1/web";
import type { ReactElement } from "react";

/** A button's name as its tooltip, as Pi's own buttons under an answer have it: none on a phone. */
export function Tip({ label, children }: { readonly label: string; readonly children: ReactElement }) {
	return (
		<Tooltip.Root disabled={useNarrowViewport()}>
			<Tooltip.Trigger render={children} />
			<Tooltip.Portal>
				<Tooltip.Positioner>
					<Tooltip.Popup>{label}</Tooltip.Popup>
				</Tooltip.Positioner>
			</Tooltip.Portal>
		</Tooltip.Root>
	);
}
