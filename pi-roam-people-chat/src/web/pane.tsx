import type { SidePartProps } from "@earendil-works/pi-roam/v1/web/transcript";
import styles from "./chat.module.css";
import { ChatView } from "./chat-view.tsx";
import { useChat } from "./state.ts";

export function ChatPane({ session }: SidePartProps<undefined>) {
	return (
		<div className={styles.pane}>
			<ChatView chat={useChat(session, "tab")} session={session} />
		</div>
	);
}
