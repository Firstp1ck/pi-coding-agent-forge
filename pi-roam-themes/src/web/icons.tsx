// Icons Pi Roam's set doesn't have, in the text's color.

import type { ReactNode } from "react";

function Icon({ children }: { readonly children: ReactNode }) {
	return (
		<svg
			aria-hidden="true"
			fill="none"
			height="1em"
			stroke="currentColor"
			strokeLinecap="round"
			strokeLinejoin="round"
			strokeWidth="1.8"
			viewBox="0 0 24 24"
			width="1em"
		>
			{children}
		</svg>
	);
}

export function BrushIcon() {
	return (
		<Icon>
			<path d="m14.6 17.9-9.5-9.5M20.8 3.2a2.1 2.1 0 0 0-3 0L13.9 7l-1.5-1.5a1.4 1.4 0 0 0-2 0L8.7 7.3l8 8 1.8-1.7a1.4 1.4 0 0 0 0-2L17 10.100l3.800-3.900a2.100 2.100 0 0 0 0-3Z" />
			<path d="M8.700 7.300c-1.500 2-3.500 2.500-5.700 2.700l7.500 9.200c.6.7 1.600.8 2.300.2 1.500-1.200 2.700-2.500 3.900-4.100" />
		</Icon>
	);
}

export function SunIcon() {
	return (
		<Icon>
			<circle cx="12" cy="12" r="4" />
			<path d="M12 2v2M12 20v2M4.900 4.900l1.400 1.400M17.700 17.700l1.400 1.400M2 12h2M20 12h2M4.900 19.100l1.400-1.400M17.700 6.300l1.400-1.400" />
		</Icon>
	);
}

export function MoonIcon() {
	return (
		<Icon>
			<path d="M20.500 14A8.500 8.500 0 1 1 10 3.500a6.600 6.600 0 0 0 10.500 10.500Z" />
		</Icon>
	);
}

export function CopyIcon() {
	return (
		<Icon>
			<rect height="13" rx="2" width="13" x="8" y="8" />
			<path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3" />
		</Icon>
	);
}
