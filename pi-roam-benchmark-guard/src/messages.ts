import { guard } from "./plugin.ts";

export const messages = guard.messages({
	en: {
		title: "Benchmark Guard",
		read: "Apply guard",
		sessionId: "Session ID",
		sessionNote: "Enter this ID in the reviewer profile.",
		placeId: "Place ID",
		placeNote: (place: string) =>
			`This ID belongs to ${place}. For the reviewer profile, open Benchmark Guard in the session’s own settings.`,
		copy: "Copy session ID",
		copied: "Copied",
		notCopied: "Couldn’t copy. Select the ID instead.",
		active: "Tool calls require an independent model’s approval. Missing reviewer settings, unavailable models, and ambiguous decisions block the call. No human fallback. The selected provider receives tool arguments. This is not an OS sandbox.",
	},
	de: {
		title: "Benchmark Guard",
		read: "Schutz anwenden",
		sessionId: "Sitzungs-ID",
		sessionNote: "Diese ID im Prüferprofil eintragen.",
		placeId: "Orts-ID",
		placeNote: (place: string) =>
			`Diese ID gehört zu ${place}. Für das Prüferprofil Benchmark Guard in den Einstellungen der Sitzung selbst öffnen.`,
		copy: "Sitzungs-ID kopieren",
		copied: "Kopiert",
		notCopied: "Kopieren fehlgeschlagen. Die ID stattdessen markieren.",
		active: "Ein separates Modell prüft Werkzeugaufrufe. Bei fehlender Konfiguration, Modellfehlern oder unklarer Antwort wird blockiert. Keine manuelle Freigabe. Der Anbieter erhält die Werkzeugargumente. Dies ist keine Betriebssystem-Sandbox.",
	},
});
