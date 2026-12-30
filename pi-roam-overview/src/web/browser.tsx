// The Browser surface: a page of a program on this device (a dev server) in a frame beside the chat. The frame is of
// another origin than Pi Roam's page, so where it goes by itself can't be read: the address shown is the one opened.

import { IconButton } from "@earendil-works/elanor-react";
import {
	ExpandMoreIcon,
	OpenInNewIcon,
	plugin,
	RefreshIcon,
	useHost,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import type { SidePartProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useState } from "react";
import { messages } from "../messages.ts";
import { approve, useIsApproved } from "./approved.ts";
import { useFacts } from "./facts.ts";
import { isLoopback, localUrl } from "./local-url.ts";
import styles from "./overview.module.css";
import { Menu, MenuItem } from "./ui.tsx";

export const BrowserPane = plugin("firstpick.overview").sidePart<string | undefined>("browser");

const WANTS = { pullRequest: false } as const;

export function Browser(props: SidePartProps<string | undefined>) {
	const { t } = useMessages(messages);
	// `localhost` is the machine the page is read on, not the one Pi Roam runs on.
	return isLoopback(window.location.hostname) ? (
		<Local {...props} />
	) : (
		<p className={styles.note}>{t("browserRemote")}</p>
	);
}

function Local({ session, conversation, route }: SidePartProps<string | undefined>) {
	const { t } = useMessages(messages);
	const { servers } = useFacts(session, conversation, WANTS);
	const host = useHost();
	const shown = route.value;
	const approved = useIsApproved(shown);
	const [typed, setTyped] = useState<{ readonly over: string | undefined; readonly text: string }>();
	const [refused, setRefused] = useState(false);
	const [loads, setLoads] = useState(0);
	const text = typed?.over === shown && typed !== undefined ? typed.text : (shown ?? "");
	const open = (address: string) => {
		const url = localUrl(address);
		// Pi Roam itself lets no page frame it.
		const bad = url === undefined || new URL(url).port === window.location.port;
		setRefused(bad);
		if (bad) return;
		setTyped(undefined);
		approve(host, url);
		if (url === shown) setLoads((count) => count + 1);
		else route.replace(url);
	};
	const choices = (pick: (address: string) => void) =>
		servers.map((server) => (
			<MenuItem key={server.port} onPress={() => pick(`http://localhost:${server.port}/`)}>
				:{server.port} <span className={styles.versus}>{server.command}</span>
			</MenuItem>
		));
	return (
		<div className={styles.browser}>
			<form
				className={styles.browserBar}
				onSubmit={(event) => {
					event.preventDefault();
					open(text);
				}}
			>
				<IconButton
					aria-label={t("reload")}
					disabled={shown === undefined}
					hierarchy="tertiary"
					onClick={() => setLoads((count) => count + 1)}
					title={t("reload")}
					type="button"
				>
					<RefreshIcon />
				</IconButton>
				<input
					aria-invalid={refused || undefined}
					aria-label={t("browserAddress")}
					autoCapitalize="off"
					autoComplete="off"
					className={styles.search}
					onChange={(event) => {
						setRefused(false);
						setTyped({ over: shown, text: event.target.value });
					}}
					onFocus={(event) => event.target.select()}
					placeholder="localhost:5173"
					spellCheck={false}
					value={text}
				/>
				{servers.length === 0 ? null : (
					<Menu className={styles.splitMore} label={t("servers")} trigger={<ExpandMoreIcon />}>
						{(close) =>
							choices((address) => {
								close();
								open(address);
							})
						}
					</Menu>
				)}
				<IconButton
					aria-label={t("openInTab")}
					disabled={shown === undefined}
					hierarchy="tertiary"
					onClick={() => window.open(shown, "_blank", "noreferrer")}
					title={t("openInTab")}
					type="button"
				>
					<OpenInNewIcon />
				</IconButton>
			</form>
			{refused ? (
				<p className={styles.note} role="alert">
					{t("browserLocalOnly")}
				</p>
			) : null}
			{shown === undefined ? (
				<div className={styles.browserStart}>
					<p className={styles.note}>{servers.length === 0 ? t("browserNoServers") : t("servers")}</p>
					{choices(open)}
				</div>
			) : !approved ? (
				<div className={styles.browserStart}>
					<p className={styles.note}>{t("browserAsk", shown)}</p>
					<button className={styles.primary} onClick={() => open(shown)} type="button">
						{t("browserOpen")}
					</button>
				</div>
			) : (
				<iframe
					className={styles.browserFrame}
					key={`${shown}\n${loads}`}
					referrerPolicy="no-referrer"
					// No navigation of the page around it; its own origin is not Pi Roam's.
					sandbox="allow-downloads allow-forms allow-modals allow-popups allow-same-origin allow-scripts"
					src={shown}
					title={shown}
				/>
			)}
		</div>
	);
}
