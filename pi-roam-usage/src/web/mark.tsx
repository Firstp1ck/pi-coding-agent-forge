// A program's mark: its maker's logo as Pi Roam draws the model providers', and Pi's own for both Pis.

import { builtInKindOf } from "@earendil-works/pi-roam/v1/providers";
import { PiMark, useComponent } from "@earendil-works/pi-roam/v1/web";
import { ProviderMark } from "@earendil-works/pi-roam/v1/web/providers";
import type { Source } from "../own.ts";
import styles from "./usage.module.css";

const MAKERS: Partial<Record<Source | "google", string>> = {
	codex: "openai",
	claude: "anthropic",
	antigravity: "google",
	google: "google-ai-ultra",
};

export function Mark({ source }: { readonly source: Source | "google" }) {
	const Logo = useComponent(ProviderMark);
	const maker = MAKERS[source];
	const kind = maker === undefined ? undefined : builtInKindOf(maker)?.name;
	return (
		<span aria-hidden="true" className={styles.mark} data-source={source}>
			{maker === undefined ? (
				<PiMark size={14} />
			) : kind === undefined || Logo === undefined ? null : (
				<Logo kind={kind} size="1rem" />
			)}
		</span>
	);
}
