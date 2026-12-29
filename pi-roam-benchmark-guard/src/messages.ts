import { guard } from "./plugin.ts";

export const messages = guard.messages({
	en: {
		title: "Benchmark Guard",
		read: "Apply guard",
		place: "Current place ID (use the session ID):",
		active: "Tool calls require an independent model’s approval. Missing reviewer settings, unavailable models, and ambiguous decisions block the call. No human fallback. The selected provider receives tool arguments. This is not an OS sandbox.",
	},
	de: {
		title: "Benchmark Guard",
		read: "Schutz anwenden",
		place: "Aktuelle Orts-ID (die Sitzungs-ID verwenden):",
		active: "Ein separates Modell prüft Werkzeugaufrufe. Bei fehlender Konfiguration, Modellfehlern oder unklarer Antwort wird blockiert. Keine manuelle Freigabe. Der Anbieter erhält die Werkzeugargumente. Dies ist keine Betriebssystem-Sandbox.",
	},
});
