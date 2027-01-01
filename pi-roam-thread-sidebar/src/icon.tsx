import styles from "./icon.module.css";

export type IconName = keyof typeof NAMES;

const NAMES = {
	filter: styles.filter,
	panel: styles.panel,
	unread: styles.unread,
	working: styles.working,
	needed: styles.needed,
	failed: styles.failed,
	noProject: styles.noProject,
	chevron: styles.chevron,
	pin: styles.pin,
	close: styles.close,
	layers: styles.layers,
	settings: styles.settings,
	inbox: styles.inbox,
	branch: styles.branch,
	folder: styles.folder,
	clock: styles.clock,
	settle: styles.settle,
	reopen: styles.reopen,
	wake: styles.wake,
	draft: styles.draft,
} as const;

/** One of the plugin's line icons in the text's colour. Decorative: its control or the text beside it says the words. */
export function Icon({ name }: { readonly name: IconName }) {
	return <span aria-hidden="true" className={`${styles.icon} ${NAMES[name]}`} />;
}
