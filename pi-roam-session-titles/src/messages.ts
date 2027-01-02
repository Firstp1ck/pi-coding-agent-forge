// The page's texts, in English and German.

import { sessionTitles } from "./plugin.ts";

/** Why no title was generated, in English: the worker's log says these too. */
export const refusals = {
	sessionEnded: "This session is no longer active.",
	modelUnavailable: "This title model is not available to the session. Choose another model.",
	sessionChanged: "The session changed. Try generating the title again.",
	timedOut: "Title generation timed out. Try again.",
	requestFailed: "The title model could not complete the request. Check its sign-in or choose another model.",
	noMessage: "Send a text message in the main conversation before generating a title.",
	noTitle: "The model didn't return a usable title. Try again or choose another model.",
	alreadyRunning: "Another title request is running in this session. Wait until it is done, then try again.",
	noChatModel: "The session has no model.",
};

export const messages = sessionTitles.messages({
	en: {
		...refusals,
		generateTitle: "Generate session title",
		sendsTo: (model: string, provider: string) =>
			`Generate sends text from across the main conversation to ${model} (${provider}). Long conversations are shortened. Review the title before applying it.`,
		generatingWith: (model: string, provider: string) =>
			`Generating with ${model} (${provider}) from text across the main conversation. Long conversations are shortened. Review the title before applying it.`,
		lastAttempt: (model: string, provider: string) => `Last attempt: ${model} (${provider})`,
		sentTo: (model: string, provider: string) =>
			`Text from across the main conversation was sent to ${model} (${provider}). Long conversations are shortened. Review the title before applying it.`,
		regenerateSendsTo: (model: string, provider: string) => `Regenerate sends the text to ${model} (${provider}).`,
		sends: "Generate sends text from across the main conversation to the title model. Long conversations are shortened. Review the title before applying it.",
		titleModel: "Title model",
		latestLuna: "Latest GPT Luna",
		latestLunaIs: (model: string) => `Latest GPT Luna · ${model}`,
		unavailableModel: (model: string) => `${model} (unavailable)`,
		loading: "Loading title models…",
		savedUnavailable: "Your saved model is unavailable here. Choose another title model.",
		noLuna: "No GPT Luna is available here. Choose a title model.",
		editorsOnly: "Only session editors can generate titles.",
		suggested: "Suggested title",
		renamed: "The session was renamed while you were reviewing. Generate a fresh suggestion to continue.",
		newerMessages: "There are newer messages since this suggestion. Regenerate to include them.",
		generate: "Generate",
		generating: "Generating…",
		regenerate: "Regenerate",
		apply: "Apply title",
	},
	de: {
		sessionEnded: "Diese Sitzung ist nicht mehr aktiv.",
		modelUnavailable: "Dieses Titelmodell ist für die Sitzung nicht verfügbar. Wähle ein anderes Modell.",
		sessionChanged: "Die Sitzung hat sich geändert. Versuche erneut, den Titel zu generieren.",
		timedOut: "Zeitlimit beim Generieren des Titels erreicht. Versuche es erneut.",
		requestFailed:
			"Das Titelmodell konnte die Anfrage nicht abschließen. Prüfe seine Anmeldung oder wähle ein anderes Modell.",
		noMessage: "Sende eine Textnachricht in der Hauptunterhaltung, bevor du einen Titel generierst.",
		noTitle: "Das Modell hat keinen brauchbaren Titel geliefert. Versuche es erneut oder wähle ein anderes Modell.",
		alreadyRunning:
			"In dieser Sitzung wird gerade schon ein Titel generiert. Warte, bis das fertig ist, und versuche es dann erneut.",
		noChatModel: "Die Sitzung hat kein Modell.",
		generateTitle: "Sitzungstitel generieren",
		sendsTo: (model: string, provider: string) =>
			`Beim Generieren wird Text aus der gesamten Hauptunterhaltung an ${model} (${provider}) gesendet. Lange Unterhaltungen werden gekürzt. Prüfe den Titel, bevor du ihn übernimmst.`,
		generatingWith: (model: string, provider: string) =>
			`Der Titel wird mit ${model} (${provider}) aus Text der gesamten Hauptunterhaltung generiert. Lange Unterhaltungen werden gekürzt. Prüfe den Titel, bevor du ihn übernimmst.`,
		lastAttempt: (model: string, provider: string) => `Letzter Versuch: ${model} (${provider})`,
		sentTo: (model: string, provider: string) =>
			`Text aus der gesamten Hauptunterhaltung wurde an ${model} (${provider}) gesendet. Lange Unterhaltungen werden gekürzt. Prüfe den Titel, bevor du ihn übernimmst.`,
		regenerateSendsTo: (model: string, provider: string) =>
			`„Neu generieren“ sendet den Text an ${model} (${provider}).`,
		sends: "Beim Generieren wird Text aus der gesamten Hauptunterhaltung an das Titelmodell gesendet. Lange Unterhaltungen werden gekürzt. Prüfe den Titel, bevor du ihn übernimmst.",
		titleModel: "Titelmodell",
		latestLuna: "Neuestes GPT Luna",
		latestLunaIs: (model: string) => `Neuestes GPT Luna · ${model}`,
		unavailableModel: (model: string) => `${model} (nicht verfügbar)`,
		loading: "Titelmodelle werden geladen…",
		savedUnavailable: "Dein gespeichertes Modell ist hier nicht verfügbar. Wähle ein anderes Titelmodell.",
		noLuna: "Hier ist kein GPT Luna verfügbar. Wähle ein Titelmodell.",
		editorsOnly: "Nur Bearbeiter der Sitzung können Titel generieren.",
		suggested: "Vorgeschlagener Titel",
		renamed:
			"Die Sitzung wurde umbenannt, während du den Titel geprüft hast. Generiere einen neuen Vorschlag, um fortzufahren.",
		newerMessages: "Seit diesem Vorschlag gibt es neuere Nachrichten. Generiere den Titel neu, um sie einzubeziehen.",
		generate: "Generieren",
		generating: "Wird generiert…",
		regenerate: "Neu generieren",
		apply: "Titel übernehmen",
	},
});
