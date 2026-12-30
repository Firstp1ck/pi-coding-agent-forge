// What stands before the chat: choosing one's own password, entering it, starting the chat, and waiting to be let in.
// A password is used in this browser alone; what is kept of it is the private key, for the page's life.

import { Button } from "@earendil-works/elanor-react";
import type { PersonId, SessionId } from "@earendil-works/pi-roam/v1";
import { ErrorLine, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type FormEvent, type ReactNode, useState } from "react";
import { messages } from "../messages.ts";
import { canSeal, grantsFor, newEpoch, newIdentity, unlock } from "../sealing.ts";
import styles from "./chat.module.css";
import { type HeldChat, usePrivate } from "./state.ts";

export const PASSWORD_MIN = 12;

type Problem = "short" | "differ" | "wrong";
export type Stage = "locked" | "start" | "waiting";

type Props = {
	readonly session: SessionId;
	readonly person: PersonId;
	readonly held: HeldChat;
	readonly stage: Stage;
	readonly onStarted: (() => void) | undefined;
};

export function Gate({ session, person, held, stage, onStarted }: Props) {
	const { t } = useMessages(messages);
	if (!canSeal()) return <p className={styles.empty}>{t("noCrypto")}</p>;
	if (stage === "locked") return <Password held={held} key={held.data.me?.id ?? ""} person={person} />;
	if (stage === "start") return <Start held={held} onStarted={onStarted} person={person} session={session} />;
	return <Waiting held={held} person={person} />;
}

/** The reader's own password: a first one, the one they have, or a new one in place of one they forgot. */
function Password({ held, person }: Pick<Props, "held" | "person">) {
	const { t } = useMessages(messages);
	const [, setPrivate] = usePrivate();
	const action = useAction(held);
	const [forgotten, setForgotten] = useState(false);
	const { me } = held.data;
	const setUp = async (password: string) => {
		const { identity, privateKey } = await newIdentity(password, person);
		const done = await action.run((ctx) => held.can.read?.setUp({ identity, replaces: me?.id ?? "" }, ctx) ?? null);
		if (done.kind === "done") setPrivate({ id: identity.id, key: privateKey });
		return undefined;
	};
	const fresh = me === null || forgotten;
	return (
		<>
			{fresh ? (
				<PasswordForm
					again
					cancel={forgotten ? () => setForgotten(false) : undefined}
					key="new"
					submit={setUp}
					title={t("choose")}
					why={t(forgotten ? "forgotWhy" : "chooseWhy")}
				/>
			) : (
				<>
					<PasswordForm
						again={false}
						key="unlock"
						submit={async (password) => {
							const key = await unlock(password, me, person);
							if (key === undefined) return "wrong";
							setPrivate({ id: me.id, key });
							return undefined;
						}}
						title={t("locked")}
						why={t("lockedWhy")}
					/>
					<Button data-people-chat-forgot="" hierarchy="tertiary" onClick={() => setForgotten(true)}>
						{t("forgot")}
					</Button>
				</>
			)}
			<ErrorLine text={action.error} />
		</>
	);
}

function Start({ session, person, held, onStarted }: Omit<Props, "stage">) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const { send } = held.can;
	const { me } = held.data;
	if (send === undefined || me === null) return <p className={styles.empty}>{t("notStarted")}</p>;
	const start = async () => {
		const done = await action.run(async (ctx) => {
			const { key, epoch } = await newEpoch(session);
			const self = { person, name: "", identity: me.id, publicKey: me.publicKey, has: false, older: false };
			const [grant] = await grantsFor(key, epoch.epoch, [self], session);
			if (grant !== undefined) await send.start({ epoch, grant }, ctx);
		});
		if (done.kind === "done") onStarted?.();
	};
	return (
		<div className={styles.gate} data-people-chat-gate="start">
			<strong>{t("notStarted")}</strong>
			<p>{t("startWhy")}</p>
			<ErrorLine text={action.error} />
			<Button disabled={action.pending} onClick={() => void start()}>
				{t("start")}
			</Button>
		</div>
	);
}

/** No key of the chat's newest yet, or one that doesn't fit it. */
export function Waiting({ held, person }: Pick<Props, "held" | "person">) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const { read, configure } = held.can;
	const { epochs, grants, readers } = held.data;
	const newest = epochs[0]?.epoch;
	if (newest === undefined) return null;
	const bad = grants.find(({ epoch }) => epoch === newest);
	const others = readers.filter((each) => each.has && each.person !== person);
	const older = readers.filter((each) => each.older);
	const gate = bad !== undefined ? "bad" : others.length > 0 ? "waiting" : "lost";
	return (
		<div className={styles.gate} data-people-chat-gate={gate}>
			<strong>{t(gate === "bad" ? "badKey" : gate)}</strong>
			{bad !== undefined ? (
				<Button
					disabled={action.pending || read === undefined}
					onClick={() =>
						void action.run((ctx) => read?.discard({ epoch: newest, from: bad.box.from }, ctx) ?? null)
					}
				>
					{t("askAgain")}
				</Button>
			) : gate === "waiting" ? (
				<>
					<p>{t("waitingWhy")}</p>
					<p>{t("canLetIn", others.map(({ name }) => name).join(", "))}</p>
				</>
			) : (
				<>
					<p>{t("lostWhy")}</p>
					{older.length === 0 ? null : <p>{t("lostOlder", older.map(({ name }) => name).join(", "))}</p>}
					{configure === undefined ? null : (
						<Button
							disabled={action.pending}
							hierarchy="tertiary"
							onClick={() =>
								void action.run((ctx) => configure.startOver({ epoch: newest, older: older.length > 0 }, ctx))
							}
						>
							{t("startOver")}
						</Button>
					)}
				</>
			)}
			<ErrorLine text={action.error} />
		</div>
	);
}

type FormProps = {
	readonly title: string;
	readonly why: ReactNode;
	/** Asks for the password twice: a new one. */
	readonly again: boolean;
	readonly submit: (password: string) => Promise<Problem | undefined>;
	readonly cancel?: (() => void) | undefined;
};

function PasswordForm({ title, why, again, submit, cancel }: FormProps) {
	const { t } = useMessages(messages);
	const [password, setPassword] = useState("");
	const [repeated, setRepeated] = useState("");
	const [problem, setProblem] = useState<Problem>();
	const [working, setWorking] = useState(false);
	const send = async (event: FormEvent) => {
		event.preventDefault();
		if (working) return;
		if (again && password.length < PASSWORD_MIN) return setProblem("short");
		if (again && password !== repeated) return setProblem("differ");
		setProblem(undefined);
		setWorking(true);
		try {
			const refused = await submit(password);
			setProblem(refused);
			if (refused !== undefined) setPassword("");
		} finally {
			setWorking(false);
		}
	};
	const field = (label: string, value: string, set: (value: string) => void) => (
		<label>
			{label}
			<input
				autoComplete={again ? "new-password" : "current-password"}
				onChange={(event) => set(event.target.value)}
				required
				type="password"
				value={value}
			/>
		</label>
	);
	return (
		<form className={styles.gate} data-people-chat-gate={again ? "new" : "unlock"} onSubmit={send}>
			<strong>{title}</strong>
			<p>{why}</p>
			{field(t("password"), password, setPassword)}
			{again ? field(t("again"), repeated, setRepeated) : null}
			<ErrorLine
				text={problem === undefined ? undefined : problem === "short" ? t("short", PASSWORD_MIN) : t(problem)}
			/>
			<Button disabled={working || password === ""} type="submit">
				{working ? t("working") : t(again ? "save" : "unlock")}
			</Button>
			{cancel === undefined ? null : (
				<Button disabled={working} hierarchy="tertiary" onClick={cancel} type="button">
					{t("cancel")}
				</Button>
			)}
		</form>
	);
}
