// The icons Pi Roam's set for plugins doesn't have, drawn like the ones it has (20 px, one weight).

import type { ReactNode } from "react";

function Outline({ children }: { readonly children: ReactNode }) {
	return (
		<svg
			aria-hidden="true"
			fill="none"
			height="1.25rem"
			stroke="currentColor"
			strokeWidth="1.8"
			viewBox="0 0 24 24"
			width="1.25rem"
		>
			{children}
		</svg>
	);
}

/** A window with a drawer at its bottom. */
export const DrawerIcon = () => (
	<Outline>
		<rect height="17" rx="2" width="17" x="3.5" y="3.5" />
		<path d="M3.5 15h17" />
	</Outline>
);

/** A window with a panel at its right. */
export const PanelIcon = () => (
	<Outline>
		<rect height="17" rx="2" width="17" x="3.5" y="3.5" />
		<path d="M14.5 3.5v17" />
	</Outline>
);

/** A page with a plus and a minus. */
export const ChangesIcon = () => (
	<Outline>
		<path d="M14 2.5H7a2 2 0 0 0-2 2v15a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-12zM12 8.5v5M9.5 11h5M9.5 17h5" />
	</Outline>
);

export const PullRequestIcon = () => (
	<Outline>
		<circle cx="6" cy="5.5" r="2.5" />
		<circle cx="6" cy="18.5" r="2.5" />
		<circle cx="18" cy="18.5" r="2.5" />
		<path d="M6 8v8M18 16V8.5a2.5 2.5 0 0 0-2.5-2.5H11.5M14 3.5 11.5 6l2.5 2.5" />
	</Outline>
);
