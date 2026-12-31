import { formatNumber } from "@earendil-works/pi-roam/v1";
import { messageActionsPlugin } from "./plugin.ts";

export const messages = messageActionsPlugin.messages({
	en: {
		fork: "Fork from this response",
		forkFailed: (why: string) => `The fork failed: ${why}`,
		noParent: "This session can't be forked here.",
		notAnswer: "Only a finished answer of this conversation can be forked.",
		copy: "Copy message",
		copied: "Copied",
		copyFailed: "Couldn't copy",
		run: "Run in terminal",
		runFailed: (why: string) => `The command didn't start: ${why}`,
		unseen: "This block has hidden control characters, so it isn't run.",
		noTerminals: "This Pi Roam's terminals don't answer this plugin. Copy the command instead.",
		noShell: (name: string) => `This block is written for ${name}, which couldn't be started here.`,
		nowhere: "This conversation works in no folder.",
		skillOpen: "View instructions",
		skillUnknown: "No description is available for this skill here.",
		skillNoFile: "The agent finds no skill of this name where this conversation works.",
		edit: "Edit from here",
		title: "Edit from here?",
		text: "Rewind chat to before this message. Your prompt and attachments return to the composer. “Revert files too” also undoes your own edits.",
		cancel: "Cancel",
		revert: "Revert files too",
		keep: "Revert and keep changes",
		checking: "Checking whether files can be reverted…",
		changes: (count: number) =>
			count === 0
				? "No files changed since this message."
				: count === 1
					? "1 file will change."
					: `${formatNumber(count)} files will change.`,
		uploading: "Wait until the files in the composer have uploaded.",
		busy: "The agent is working. Stop it or wait until it is done.",
		queued: "Messages are waiting for the agent. Let it answer them or take them back first.",
		moved: "The conversation changed. Close this and try again.",
		notYours: "Only your own messages in the session's main conversation can be edited.",
		"files-failed": "Files can't be reverted: the check failed.",
		"no-location": "Files can't be reverted: this session has no folder.",
		"not-git": "Files can't be reverted: this folder is not in a Git worktree.",
		"main-folder": "Files can only be reverted in a separate Git worktree, not in the project's main folder.",
		"no-commit": "Files can't be reverted: the repository has no commit yet.",
		"in-progress": "Files can't be reverted while a merge, a rebase or another Git command is in progress.",
		unsupported: "Files can't be reverted in a worktree with submodules, nested repositories or skipped files.",
		"no-snapshot": "Files can't be reverted: none were saved before this message.",
		"head-moved": "Files can't be reverted: the branch or its commits changed after this message.",
		shared: "Files can't be reverted: another session has worked in this folder since this message.",
		working: "Files can't be reverted while a subagent or another task of this session is working.",
		changed: "Files changed after they were checked, so nothing was reverted. Try again.",
	},
	de: {
		fork: "Ab dieser Antwort verzweigen",
		forkFailed: (why: string) => `Das Verzweigen ist fehlgeschlagen: ${why}`,
		noParent: "Diese Sitzung lässt sich hier nicht verzweigen.",
		notAnswer: "Nur eine fertige Antwort dieser Unterhaltung lässt sich verzweigen.",
		copy: "Nachricht kopieren",
		copied: "Kopiert",
		copyFailed: "Kopieren fehlgeschlagen",
		run: "Im Terminal ausführen",
		runFailed: (why: string) => `Der Befehl wurde nicht gestartet: ${why}`,
		unseen: "Dieser Block enthält unsichtbare Steuerzeichen und wird darum nicht ausgeführt.",
		noTerminals: "Die Terminals dieses Pi Roam antworten dem Plugin nicht. Kopiere den Befehl stattdessen.",
		noShell: (name: string) => `Dieser Block ist für ${name} geschrieben, das hier nicht gestartet werden konnte.`,
		nowhere: "Diese Unterhaltung arbeitet in keinem Ordner.",
		skillOpen: "Anleitung anzeigen",
		skillUnknown: "Zu diesem Skill gibt es hier keine Beschreibung.",
		skillNoFile: "Der Agent findet keinen Skill mit diesem Namen, wo diese Unterhaltung arbeitet.",
		edit: "Ab hier bearbeiten",
		title: "Ab hier bearbeiten?",
		text: "Setzt den Chat auf den Stand vor dieser Nachricht zurück. Dein Text und die Anhänge kommen zurück ins Eingabefeld. „Auch Dateien zurücksetzen“ verwirft auch deine eigenen Änderungen.",
		cancel: "Abbrechen",
		revert: "Auch Dateien zurücksetzen",
		keep: "Zurücksetzen, Änderungen behalten",
		checking: "Prüfe, ob sich Dateien zurücksetzen lassen …",
		changes: (count: number) =>
			count === 0
				? "Seit dieser Nachricht wurde keine Datei geändert."
				: count === 1
					? "1 Datei wird geändert."
					: `${formatNumber(count)} Dateien werden geändert.`,
		uploading: "Warte, bis die Dateien im Eingabefeld hochgeladen sind.",
		busy: "Der Agent arbeitet. Stoppe ihn oder warte, bis er fertig ist.",
		queued: "Es warten noch Nachrichten auf den Agenten. Lass sie beantworten oder nimm sie zuerst zurück.",
		moved: "Die Unterhaltung hat sich geändert. Schließe das Fenster und versuche es noch einmal.",
		notYours: "Nur deine eigenen Nachrichten in der Hauptunterhaltung der Sitzung lassen sich bearbeiten.",
		"files-failed": "Dateien lassen sich nicht zurücksetzen: Die Prüfung ist fehlgeschlagen.",
		"no-location": "Dateien lassen sich nicht zurücksetzen: Diese Sitzung hat keinen Ordner.",
		"not-git": "Dateien lassen sich nicht zurücksetzen: Dieser Ordner liegt in keinem Git-Worktree.",
		"main-folder":
			"Dateien lassen sich nur in einem eigenen Git-Worktree zurücksetzen, nicht im Hauptordner des Projekts.",
		"no-commit": "Dateien lassen sich nicht zurücksetzen: Das Repository hat noch keinen Commit.",
		"in-progress": "Dateien lassen sich nicht zurücksetzen, solange ein Merge, Rebase oder anderer Git-Befehl läuft.",
		unsupported:
			"Dateien lassen sich in einem Worktree mit Submodulen, verschachtelten Repositorys oder übersprungenen Dateien nicht zurücksetzen.",
		"no-snapshot": "Dateien lassen sich nicht zurücksetzen: Vor dieser Nachricht wurden keine gesichert.",
		"head-moved":
			"Dateien lassen sich nicht zurücksetzen: Der Branch oder seine Commits haben sich nach dieser Nachricht geändert.",
		shared: "Dateien lassen sich nicht zurücksetzen: Eine andere Sitzung hat seitdem in diesem Ordner gearbeitet.",
		working: "Dateien lassen sich nicht zurücksetzen, solange ein Subagent oder eine andere Aufgabe dieser Sitzung läuft.",
		changed: "Dateien haben sich nach der Prüfung geändert. Es wurde nichts zurückgesetzt. Versuche es noch einmal.",
	},
});
