// The icons Pi Roam's set doesn't have. The fork as code hosts draw it: two branches coming from one line. Pi Roam's icon set has only arrows that part.

export function ForkIcon() {
	return (
		<svg aria-hidden="true" fill="none" height="1em" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24" width="1em">
			<circle cx="6.5" cy="5.5" r="2.5" />
			<circle cx="17.5" cy="5.5" r="2.5" />
			<circle cx="12" cy="18.5" r="2.5" />
			<path d="M6.5 8v1.5a2.5 2.5 0 0 0 2.5 2.5h6a2.5 2.5 0 0 0 2.5-2.5V8M12 12v4" />
		</svg>
	);
}

/** Two sheets, as Pi Roam's own Copy under an answer: the plugin API doesn't export that icon. */
export function CopyIcon() {
	return (
		<svg aria-hidden="true" fill="none" height="1em" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24" width="1em">
			<rect height="13.8" rx="0.9" width="11.4" x="8.1" y="3.3" />
			<path d="M4.5 6v13.8c0 .5.4.9.9.9h11.4" />
		</svg>
	);
}

export function RunIcon() {
	return (
		<svg aria-hidden="true" fill="currentColor" height="20" viewBox="0 0 24 24" width="20">
			<path d="M8 5.2v13.6c0 .8.9 1.3 1.6.8l10-6.8a1 1 0 0 0 0-1.6l-10-6.8A1 1 0 0 0 8 5.2z" />
		</svg>
	);
}
