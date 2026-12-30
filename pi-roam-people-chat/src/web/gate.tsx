// The password: choosing one for a new chat, and entering it. It is used in this browser alone; what is kept of it is
// the chat's key, for the page's life. A stored key would lie on the disk of the very machine an agent may work on.

import { Button } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { ErrorLine, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type FormEvent, type ReactNode, useState } from "react";
import type { Lock } from "../contract.ts";
import { messages } from "../messages.ts";
import { canSeal, newLock, unlock } from "../sealing.ts";
import styles from "./chat.module.css";

export const PASSWORD_MIN = 12;

type Problem = "short" | "differ" | "wrong";

type Props = {
	readonly session: SessionId;
	readonly lock: Lock | null;
	/** Starts the chat with a lock; `undefined` for a person who may only read. */
	readonly start: ((lock: Lock) => Promise<{ readonly kind: string }>) | undefined;
	/** Deletes the chat; `undefined` for a person who may not. */
	readonly startOver: (() => void) | undefined;
	readonly onKey: (salt: string, key: string, started: boolean) => void;
};

export function Gate({ session, lock, start, startOver, onKey }: Props) {
	const { t } = useMessages(messages);
	if (!canSeal()) return <p className={styles.empty}>{t("noCrypto")}</p>;
	if (lock !== null)
		return (
			<>
				<PasswordForm
					again={false}
					key={lock.salt}
					submit={async (password) => {
						const key = await unlock(password, lock, session);
						if (key === undefined) return "wrong";
						onKey(lock.salt, key, false);
					}}
					title={t("locked")}
					why={t("lockedWhy")}
				/>
				{startOver === undefined ? null : (
					<details className={styles.forgot}>
						<summary>{t("forgot")}</summary>
						<p>{t("forgotWhy")}</p>
						<Button hierarchy="tertiary" onClick={startOver}>
							{t("startOver")}
						</Button>
					</details>
				)}
			</>
		);
	if (start === undefined) return <p className={styles.empty}>{t("waiting")}</p>;
	return (
		<PasswordForm
			again
			submit={async (password) => {
				const made = await newLock(password, session);
				if ((await start(made.lock)).kind === "done") onKey(made.lock.salt, made.key, true);
			}}
			title={t("start")}
			why={t("startWhy")}
		/>
	);
}

type FormProps = {
	readonly title: string;
	readonly why: ReactNode;
	/** Asks for the password twice: a new one. */
	readonly again: boolean;
	readonly submit: (password: string) => Promise<Problem | undefined>;
};

function PasswordForm({ title, why, again, submit }: FormProps) {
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
		<form className={styles.gate} data-people-chat-gate={again ? "start" : "unlock"} onSubmit={send}>
			<strong>{title}</strong>
			<p>{why}</p>
			{field(t("password"), password, setPassword)}
			{again ? field(t("again"), repeated, setRepeated) : null}
			<ErrorLine
				text={problem === undefined ? undefined : problem === "short" ? t("short", PASSWORD_MIN) : t(problem)}
			/>
			<Button disabled={working || password === ""} type="submit">
				{working ? t("working") : t(again ? "startNow" : "unlock")}
			</Button>
		</form>
	);
}
