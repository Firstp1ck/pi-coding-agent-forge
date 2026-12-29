// A card for each start screen the reader left a message on, above the threads. It is a link to Pi's own start screen at
// that place, whose composer has the message: nothing is made, written or sent from here.

import { compareNames, Pi, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { homePath, useLinkHref, useMessages, useRolePlaces } from "@earendil-works/pi-roam/v1/web";
import { pageOf, useRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { useUnsent } from "./drafts.ts";
import { Icon } from "./icon.tsx";
import { messages } from "./messages.ts";
import { ProjectBadge } from "./project-badge.tsx";
import styles from "./threads.module.css";

/** The drafts at and below `workspace`. Which places there are is asked only while there is a draft at all. */
export function DraftCards({ workspace }: { readonly workspace: WorkspaceId }) {
	return useUnsent(({ starts }) => starts.size > 0) ? <Cards workspace={workspace} /> : null;
}

function Cards({ workspace }: { readonly workspace: WorkspaceId }) {
	const { t } = useMessages(messages);
	const starts = useUnsent((unsent) => unsent.starts);
	const shown = useUnsent((unsent) => unsent.shown);
	// Where the reader may start a session now: another place's draft has no card, and no name is known here.
	const places = useRolePlaces(workspace, { makes: SessionWorkspace });
	const link = useLinkHref();
	useRoute();
	if (places.kind !== "ready") return null;
	const drafts = places.rows
		.filter((row) => starts.has(row.workspace))
		.toSorted((a, b) => Number(b.kind === Pi.name) - Number(a.kind === Pi.name) || compareNames(a, b));
	if (drafts.length === 0) return null;
	return (
		<ul aria-label={t("drafts")} className={`${styles.cards} ${styles.drafts}`} data-thread-drafts="">
			{drafts.map(({ workspace: place, kind, name }) => {
				const project = kind !== Pi.name;
				const current = shown.has(place);
				// Pi's own address of a new session's screen. The one on the page now leads to itself: a phone's drawer closes,
				// and what is picked there stays.
				const to = current ? pageOf(location.pathname + location.search) : homePath(["~new", place], CodingApp);
				return (
					<li className={styles.draft} data-thread-draft={place} key={place}>
						<a aria-current={current ? "page" : undefined} href={link(to)}>
							<span className={styles.context}>
								{project ? <ProjectBadge name={name} project={place} /> : <Icon name="noProject" />}
								<span className={styles.place}>{project ? name : t("noProject")}</span>{" "}
								<span className={styles.slot} data-thread-draft-end="">
									<Icon name="draft" />
									{t("draft")}
								</span>{" "}
							</span>
							<span className={styles.preview} data-thread-draft-preview="" dir="auto">
								{starts.get(place)}
							</span>
						</a>
					</li>
				);
			})}
		</ul>
	);
}
