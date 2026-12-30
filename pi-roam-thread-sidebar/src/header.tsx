// The rail's top: the collapse control and the name, and the project filter among the host's Search, New and New menu.

import { IconButton, Sidebar } from "@earendil-works/elanor-react";
import { compareNames, Pi, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { messages as coding } from "@earendil-works/pi-roam/v1/coding";
import {
	ActionRow,
	ArchiveIcon,
	CheckIcon,
	FolderIcon,
	LayersIcon,
	Menu,
	PiMark,
	RowList,
	RowSheet,
	useMessages,
	useNarrowViewport,
	usePageSlot,
	useRolePlaces,
	useTargetNames,
	ViewAgendaIcon,
} from "@earendil-works/pi-roam/v1/web";
import { type ComponentType, type ReactNode, useState } from "react";
import { type Collapse, useCollapse } from "./collapse.ts";
import styles from "./header.module.css";
import { Icon } from "./icon.tsx";
import { messages } from "./messages.ts";
import { Scope, ShowArchive, View } from "./state.ts";

export function Header({ root, collapse }: { readonly root: WorkspaceId; readonly collapse: Collapse }) {
	const narrow = useNarrowViewport();
	return (
		<>
			<div className={styles.brand} data-thread-sidebar-brand="">
				{narrow ? <PiMark size={16} /> : <CollapseButton collapse={collapse} />}
				<span aria-hidden="true">
					<b>Pi</b> Roam
				</span>
			</div>
			<ProjectFilter root={root} />
		</>
	);
}

/** Collapses the sidebar; the compact rail's Expand takes the focus and the place, as this one goes out of view. */
function CollapseButton({ collapse }: { readonly collapse: Collapse }) {
	const { t } = useMessages(coding);
	const ref = useCollapse(collapse, "open");
	return (
		<Sidebar.Trigger
			aria-expanded
			aria-label={t("collapseRail")}
			aria-pressed={undefined}
			className={styles.collapse}
			data-coding-rail-collapse=""
			onClick={() => collapse.pass("collapsed")}
			ref={ref}
		>
			<Icon name="panel" />
		</Sidebar.Trigger>
	);
}

type Choice = {
	readonly key: string;
	readonly label: string;
	readonly Icon: ComponentType;
	/** For one of several, or with `toggles` for a switch of its own; left out: an action. */
	readonly checked?: boolean;
	readonly toggles?: true;
	readonly choose: () => void;
};

function ProjectFilter({ root }: { readonly root: WorkspaceId }) {
	const { t } = useMessages(messages);
	const narrow = useNarrowViewport();
	const [view] = usePageSlot(View);
	const [scope] = usePageSlot(Scope, root);
	const [open, setOpen] = useState(false);
	const filtered = view === "threads" && scope !== null ? scope : undefined;
	const { workspaces } = useTargetNames({ workspaces: filtered === undefined ? [] : [filtered] });
	const name = filtered === undefined ? undefined : workspaces.get(filtered)?.name;
	const button = {
		"aria-label": name === undefined ? t("options") : t("optionsOf", name),
		className: styles.filter,
		"data-filtered": filtered === undefined ? undefined : "",
		"data-thread-filter": view,
		hierarchy: "tertiary",
	} as const;
	if (narrow)
		return (
			<>
				<IconButton {...button} onClick={() => setOpen(true)}>
					<Icon name="filter" />
				</IconButton>
				{open ? (
					<RowSheet
						data={{ "data-thread-filter-menu": "" }}
						Icon={FolderIcon}
						line={null}
						onClose={() => setOpen(false)}
						title={t("options")}
					>
						{({ close }) => (
							<Choices root={root}>
								{(groups) =>
									groups.map((group, index) => (
										// biome-ignore lint/suspicious/noArrayIndexKey: two fixed groups, never reordered.
										<RowList key={index}>
											{group.map((choice) => (
												<ActionRow
													data={{ "data-thread-choice": choice.key }}
													Icon={choice.checked === true ? CheckIcon : choice.Icon}
													key={choice.key}
													label={choice.label}
													onChoose={() => {
														choice.choose();
														close();
													}}
													plain
												/>
											))}
										</RowList>
									))
								}
							</Choices>
						)}
					</RowSheet>
				) : null}
			</>
		);
	return (
		<Menu.Root>
			<Menu.Trigger render={<IconButton {...button} density="compact" />}>
				<Icon name="filter" />
			</Menu.Trigger>
			<Menu.Portal>
				<Menu.Positioner align="end" sideOffset={4}>
					<Menu.Popup data-thread-filter-menu="">
						<Choices root={root}>
							{([places, views]) => (
								<>
									{places.map((choice) => (
										<Choose choice={choice} key={choice.key} />
									))}
									{places.length === 0 ? null : <Menu.Separator />}
									{views.map((choice) => (
										<Choose choice={choice} key={choice.key} />
									))}
								</>
							)}
						</Choices>
					</Menu.Popup>
				</Menu.Positioner>
			</Menu.Portal>
		</Menu.Root>
	);
}

function Choose({ choice }: { readonly choice: Choice }) {
	const role = choice.toggles === true ? "menuitemcheckbox" : "menuitemradio";
	const checks = choice.checked === undefined ? undefined : { role, "aria-checked": choice.checked };
	return (
		<Menu.Item
			closeOnClick
			data-thread-choice={choice.key}
			icon={choice.checked === true ? <CheckIcon /> : <choice.Icon />}
			onClick={choice.choose}
			{...checks}
		>
			{choice.label}
		</Menu.Item>
	);
}

/** What the open menu offers: the projects the reader has a role in, read only while it is open, Archive and the other view. */
function Choices({
	root,
	children,
}: {
	readonly root: WorkspaceId;
	readonly children: (groups: readonly [readonly Choice[], readonly Choice[]]) => ReactNode;
}) {
	const { t } = useMessages(messages);
	const [view, setView] = usePageSlot(View);
	const [scope, setScope] = usePageSlot(Scope, root);
	const [archiveShown, showArchive] = usePageSlot(ShowArchive);
	const listed = useRolePlaces(root, { containers: true });
	const places =
		listed.kind === "ready"
			? listed.rows.filter(({ kind, workspace }) => kind !== Pi.name && workspace !== root).toSorted(compareNames)
			: [];
	const projects: readonly Choice[] =
		view === "folders"
			? []
			: [
					{ key: "all", label: t("allProjects"), Icon: ViewAgendaIcon, checked: scope === null, choose: () => setScope(null) },
					...places.map(({ workspace, name }) => ({
						key: workspace,
						label: name,
						Icon: FolderIcon,
						checked: scope === workspace,
						choose: () => setScope(workspace),
					})),
				];
	const other: Choice =
		view === "threads"
			? { key: "folders", label: t("showFolders"), Icon: LayersIcon, choose: () => setView("folders") }
			: { key: "threads", label: t("showThreads"), Icon: ViewAgendaIcon, choose: () => setView("threads") };
	const archive: Choice = {
		key: "archive",
		label: t("showArchive"),
		Icon: ArchiveIcon,
		checked: archiveShown,
		toggles: true,
		choose: () => showArchive(!archiveShown),
	};
	// The folders have Pi's Archive always.
	return children([projects, view === "threads" ? [archive, other] : [other]]);
}
