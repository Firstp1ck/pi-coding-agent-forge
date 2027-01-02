// "Edit from here?": what a rewind does, asked before it is done. The files' answer takes longer than the rest, so the
// button for them waits for it, and says why where they can't go back.

import { Button, Composer, type ComposerChip, Modal } from "@earendil-works/elanor-react";
import { isChordError, type PersonId, type SessionId, uuidv7 } from "@earendil-works/pi-roam/v1";
import { type Access, ErrorLine, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useEffectEvent, useState } from "react";
import { before, draftOf, dropHanded, hand, handedKey, isUploading } from "./draft.ts";
import styles from "./message-actions.module.css";
import { messages } from "./messages.ts";
import type { Files, Look, Rewind, Target } from "./own.ts";

type Found<T> = { readonly kind: "done"; readonly value: T } | { readonly kind: "failed"; readonly error: string };

export function EditDialog(props: {
	readonly session: SessionId;
	readonly person: PersonId;
	readonly target: Target;
	readonly rewind: Access<typeof Rewind, "configure">;
	readonly open: boolean;
	readonly onClose: () => void;
}) {
	const { session, person, target, rewind, open, onClose } = props;
	const { t } = useMessages(messages);
	const actions = Composer.useActions<ComposerChip>();
	const asking = useAction(rewind);
	const [look, setLook] = useState<Found<Look>>();
	const [files, setFiles] = useState<Files>();
	const [failed, setFailed] = useState<string>();
	const [doing, setDoing] = useState<"keep" | "revert">();

	const ask = useEffectEvent(async (isStill: () => boolean) => {
		const looked = await asking.overlap((ctx) => rewind.look(target, ctx));
		if (!isStill()) return;
		setLook(looked);
		if (looked.kind !== "done") return;
		const checked = await asking.overlap((ctx) => rewind.files(target, ctx));
		if (isStill()) setFiles(checked.kind === "done" ? checked.value : { kind: "none", why: "files-failed" });
	});
	const [asked, askAgain] = useState(0);
	// biome-ignore lint/correctness/useExhaustiveDependencies: `asked` asks again after a refusal.
	useEffect(() => {
		if (!open) return;
		let still = true;
		setLook(undefined);
		setFiles(undefined);
		void ask(() => still);
		return () => {
			still = false;
		};
	}, [open, asked]);
	useEffect(() => {
		if (open) setFailed(undefined);
	}, [open]);

	const go = async (how: "keep" | "revert") => {
		if (look?.kind !== "done" || doing !== undefined || (how === "revert" && files?.kind !== "ready")) return;
		const draft = actions.getValue();
		if (isUploading(draft)) return setFailed(t("uploading"));
		setDoing(how);
		setFailed(undefined);
		const { last } = look.value;
		const id = uuidv7();
		const at = handedKey(person, session);
		await hand(at, { id, left: target.conversation, last, draft: before(draftOf(look.value), draft) });
		const state = how === "revert" && files?.kind === "ready" ? { files: files.state } : {};
		const done = await asking.overlap((ctx) =>
			rewind.rewind({ ...target, id, last, ...state }, ctx).catch((error: unknown) => {
				// Any other failure, such as a lost connection, doesn't say whether the chat was rewound.
				if (isChordError(error, "invalid") || isChordError(error, "forbidden")) dropHanded(at, id);
				throw error;
			}),
		);
		setDoing(undefined);
		if (done.kind === "done") return onClose();
		setFailed(done.error);
		askAgain((times) => times + 1);
	};

	const problem = failed ?? (look?.kind === "failed" ? look.error : undefined);
	const ready = look?.kind === "done" && doing === undefined;
	return (
		<Modal.Root onOpenChange={(next) => (next || doing !== undefined ? undefined : onClose())} open={open}>
			<Modal.Portal>
				<Modal.Backdrop />
				<Modal.Viewport>
					<Modal.Popup className={styles.dialog} data-message-actions-dialog="" role="alertdialog">
						<Modal.Title>{t("title")}</Modal.Title>
						<Modal.Description>{t("text")}</Modal.Description>
						<Modal.Body>
							{problem === undefined ? null : (
								<div data-message-actions-problem="" role="alert">
									<ErrorLine text={problem} />
								</div>
							)}
							{look?.kind === "failed" ? null : (
								<p className={styles.files} data-message-actions-files={files?.kind ?? "checking"} role="status">
									{files === undefined ? t("checking") : files.kind === "ready" ? t("changes", files.count) : t(files.why)}
								</p>
							)}
						</Modal.Body>
						<Modal.Actions className={styles.actions}>
							<Button data-message-actions-cancel="" disabled={doing !== undefined} hierarchy="tertiary" onClick={onClose}>
								{t("cancel")}
							</Button>
							<Button
								data-message-actions-revert=""
								disabled={!ready || files?.kind !== "ready"}
								hierarchy="secondary"
								onClick={() => void go("revert")}
								pending={doing === "revert"}
								semantic="negative"
							>
								{t("revert")}
							</Button>
							<Button
								data-message-actions-keep=""
								disabled={!ready}
								hierarchy="primary"
								onClick={() => void go("keep")}
								pending={doing === "keep"}
							>
								{t("keep")}
							</Button>
						</Modal.Actions>
					</Modal.Popup>
				</Modal.Viewport>
			</Modal.Portal>
		</Modal.Root>
	);
}
