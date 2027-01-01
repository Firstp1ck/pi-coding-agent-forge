// The picker's window: the favorites and the providers at the side, the models with their search, and the reasoning
// levels of the chosen one. It stays open after a choice, so the level can be set with it; Escape or a press outside
// closes it.

import { announce, KeyboardKey, SearchableDropdown } from "@earendil-works/elanor-react";
import { CheckIcon, ErrorLine, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { ModelPickerProps } from "@earendil-works/pi-roam/v1/web/providers";
import { type KeyboardEvent, memo, type RefObject, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { DEFAULT_LEVEL } from "../levels.ts";
import { messages } from "../messages.ts";
import { favoritesIn, keyOf, type Listed, moved, type ProviderTab, search as searched, toggled } from "../models.ts";
import type { Favorite } from "../own.ts";
import type { Mine } from "./favorites.ts";
import { StarIcon } from "./icons.tsx";
import { useAsked, usePickKey, useStarKey } from "./keys.ts";
import { Levels } from "./levels.tsx";
import { hasLogo, Mark } from "./mark.tsx";
import styles from "./picker.module.css";
import { type Chosen, TOUCH } from "./picker.tsx";
import { FAVORITES, Rail, type Tab } from "./rail.tsx";
import { ScopeOffer } from "./scope-offer.tsx";

const asFavorite = ({ provider, info }: Listed): Favorite => ({ provider, model: info.model });

export function ModelWindow({
	mine,
	tabs,
	chosen,
	value,
	onChange,
	onNone,
	onAdd,
	onClose,
	search,
}: {
	readonly mine: Mine;
	readonly tabs: readonly ProviderTab[];
	readonly chosen: Chosen | undefined;
	readonly value: ModelPickerProps["value"];
	readonly onChange: NonNullable<ModelPickerProps["onChange"]>;
	readonly onNone: (() => void) | undefined;
	readonly onAdd: (() => void) | undefined;
	readonly onClose: () => void;
	readonly search: RefObject<HTMLInputElement | null>;
}) {
	const { t } = useMessages(messages);
	const { favorites, change, error } = mine;
	const keys = useMemo(() => new Set(favorites.map(keyOf)), [favorites]);
	const starred = useMemo(() => favoritesIn(tabs, favorites), [tabs, favorites]);
	const [query, setQuery] = useState("");
	// Chosen as the window opens: a first star or a removed last one doesn't switch what is shown.
	const [picked, setTab] = useState<Tab>(() => (starred.length > 0 ? FAVORITES : (chosen?.tab ?? tabs[0])?.provider));
	const open = tabs.find(({ provider }) => provider === picked);
	const tab: Tab = open === undefined ? FAVORITES : open.provider;
	const found = useMemo(() => searched(tabs, query, keys), [tabs, query, keys]);
	const shown = found ?? open?.models ?? starred;
	const all = useMemo(() => tabs.flatMap(({ models }) => models), [tabs]);
	const tabOf = useMemo(() => new Map(tabs.map((each) => [each.provider, each])), [tabs]);
	const window = useRef<HTMLDivElement>(null);
	const highlighted = useRef<Listed>(undefined);

	const focusLevel = () =>
		window.current?.querySelector<HTMLElement>('[role="radio"][tabindex="0"]')?.focus({ preventScroll: true });
	// The levels are the new model's once the choice comes back.
	const awaited = useRef<string>(undefined);
	const current = chosen?.model.key;
	useLayoutEffect(() => {
		if (awaited.current === undefined || awaited.current !== current) return;
		awaited.current = undefined;
		focusLevel();
	});

	const choose = (model: Listed) => {
		if (model.key === current) return focusLevel();
		awaited.current = model.key;
		onChange({ provider: model.provider, model: model.info.model, thinking: value?.thinking ?? DEFAULT_LEVEL });
	};
	const say = (text: string) => {
		if (window.current !== null) announce(text, window.current);
	};
	const star = (model: Listed) => {
		say(t(keys.has(model.key) ? "unstarred" : "starred", model.info.name));
		change((now) => toggled(now, asFavorite(model)));
	};
	const move = (model: Listed, by: 1 | -1) => {
		const shownKeys = starred.map(({ key }) => key);
		const to = shownKeys.indexOf(model.key) + by;
		if (to < 0 || to >= shownKeys.length) return;
		say(t("movedTo", model.info.name, to + 1, shownKeys.length));
		change((now) => moved(now, model.key, by, shownKeys));
		// The list marks a place, not a model, and has no other way to move the mark along than its own arrow key.
		const key = by === 1 ? "ArrowDown" : "ArrowUp";
		search.current?.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
	};

	const asked = useAsked();
	const onKeys = (event: KeyboardEvent) => {
		if (event.nativeEvent.isComposing) return;
		const wish = asked(event.nativeEvent);
		if (wish === undefined) return;
		const moves = wish.kind === "up" || wish.kind === "down";
		event.preventDefault();
		event.stopPropagation();
		if (event.repeat && !moves) return;
		if (wish.kind === "pick") {
			const model = shown[wish.at];
			if (model === undefined) return;
			choose(model);
			say(t("picked", model.info.name, model.providerLabel));
			return;
		}
		const model = highlighted.current;
		if (model === undefined) return;
		if (wish.kind === "star") star(model);
		else if (tab === FAVORITES && found === undefined) move(model, wish.kind === "up" ? -1 : 1);
	};
	const onSearchKeys = (event: KeyboardEvent<HTMLInputElement> & { preventBaseUIHandler: () => void }) => {
		if (event.nativeEvent.isComposing) return event.preventBaseUIHandler();
		const plain = !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey;
		const { selectionStart, selectionEnd } = event.currentTarget;
		const atEnd = selectionStart === query.length && selectionEnd === query.length;
		const act =
			event.key === "Escape"
				? onClose
				: event.key === "Enter" && highlighted.current !== undefined
					? () => choose(highlighted.current as Listed)
					: event.key === "ArrowRight" && plain && atEnd
						? focusLevel
						: event.key === "ArrowLeft" && plain && query === ""
							? () =>
									window.current
										?.querySelector<HTMLElement>('[data-scoped-models-rail] [tabindex="0"]')
										?.focus()
							: undefined;
		if (act === undefined) return;
		event.preventBaseUIHandler();
		event.preventDefault();
		event.stopPropagation();
		act();
	};
	const focusSearch = () => search.current?.focus({ preventScroll: true });
	const openTab = (next: Tab) => {
		setTab(next);
		setQuery("");
		// On a touch screen that would raise the keyboard at each provider.
		if (!matchMedia(TOUCH).matches) focusSearch();
	};

	const rows = useRowActs({ choose, star });
	const list = useRef<HTMLDivElement>(null);
	const searching = found !== undefined;
	// biome-ignore lint/correctness/useExhaustiveDependencies: another list shows, so it starts at its chosen model.
	useEffect(() => {
		const at = list.current?.querySelector('[data-scoped-models-chosen="true"]');
		if (at === null || at === undefined || searching) list.current?.scrollTo({ top: 0 });
		else at.scrollIntoView({ block: "nearest" });
	}, [tab, searching]);

	return (
		<div className={styles.window} onKeyDownCapture={onKeys} ref={window}>
			<Rail focusSearch={focusSearch} onAdd={onAdd} onOpen={openTab} open={tab} searching={searching} tabs={tabs} />
			<div className={styles.models}>
				<SearchableDropdown.Root
					autoHighlight
					filteredItems={shown}
					inline
					inputValue={query}
					isItemEqualToValue={(a: Listed, b: Listed) => a.key === b.key}
					items={all}
					itemToStringLabel={({ info }: Listed) => info.name}
					// A press on a model would write its name into the search.
					onInputValueChange={(next, { reason }) => {
						if (reason !== "item-press") setQuery(next);
					}}
					onItemHighlighted={(model: Listed | undefined) => {
						highlighted.current = model;
					}}
					open
					value={chosen?.model ?? null}
				>
					<SearchableDropdown.InputGroup className={styles.head}>
						<SearchableDropdown.Input
							aria-label={t("search")}
							data-providers-search=""
							onKeyDown={onSearchKeys}
							placeholder={t("search")}
							ref={search}
						/>
					</SearchableDropdown.InputGroup>
					{onNone === undefined || searching ? null : (
						<button
							className={styles.none}
							data-providers-no-model=""
							onClick={() => {
								if (value !== null) onNone();
								onClose();
							}}
							type="button"
						>
							{t("noModel")}
							{value === null ? <CheckIcon /> : null}
						</button>
					)}
					{shown.length > 0 ? null : (
						<div className={styles.empty} data-scoped-models-empty="">
							<p>
								{t(
									searching
										? "noneFound"
										: tabs.length === 0
											? "noneHere"
											: favorites.length === 0
												? "noFavorites"
												: "noneOffered",
								)}
							</p>
							{searching || tabs.length === 0 ? null : (
								<ScopeOffer
									onTake={(scope) => {
										change((now) => [
											...now,
											...scope.filter((each) => !now.some((has) => keyOf(has) === keyOf(each))),
										]);
										focusSearch();
									}}
									tabs={tabs}
								/>
							)}
						</div>
					)}
					<SearchableDropdown.List
						aria-label={t("models")}
						className={styles.list}
						data-scoped-models-list={searching ? "found" : tab === FAVORITES ? "favorites" : "provider"}
						ref={list}
					>
						{shown.map((model, at) => (
							<ModelRow
								acts={rows}
								at={at}
								chosen={model.key === current}
								key={model.key}
								model={model}
								own={open !== undefined && !searching}
								starred={keys.has(model.key)}
								tab={tabOf.get(model.provider)}
							/>
						))}
					</SearchableDropdown.List>
				</SearchableDropdown.Root>
				<ErrorLine text={error} />
			</div>
			<Levels chosen={chosen} focusSearch={focusSearch} onChange={onChange} value={value} />
		</div>
	);
}

type RowActs = { readonly choose: (model: Listed) => void; readonly star: (model: Listed) => void };

/** One object for the window's life, so a key typed in the search draws only the rows that came. */
function useRowActs(acts: RowActs): RowActs {
	const latest = useRef(acts);
	useLayoutEffect(() => {
		latest.current = acts;
	});
	const [stable] = useState<RowActs>(() => ({
		choose: (model) => latest.current.choose(model),
		star: (model) => latest.current.star(model),
	}));
	return stable;
}

const ModelRow = memo(function ModelRow({
	model,
	tab,
	at,
	chosen,
	starred,
	own,
	acts,
}: {
	readonly model: Listed;
	readonly tab: ProviderTab | undefined;
	readonly at: number;
	readonly chosen: boolean;
	readonly starred: boolean;
	/** In its provider's own list, which names the provider. */
	readonly own: boolean;
	readonly acts: RowActs;
}) {
	const { t } = useMessages(messages);
	const key = usePickKey(at);
	const starKey = useStarKey();
	const label = t(starred ? "unstar" : "star", model.info.name);
	const named = !own && tab !== undefined && !hasLogo(tab);
	return (
		<SearchableDropdown.Item
			className={styles.row}
			data-providers-model={model.info.model}
			data-scoped-models-chosen={chosen}
			onClick={() => acts.choose(model)}
			value={model}
		>
			{tab === undefined ? null : <Mark size="1rem" tab={tab} />}
			<span className={styles.rowText}>
				<span>
					{model.info.name}
					{named ? null : <span className={styles.unseen}>, {model.providerLabel}</span>}
				</span>
				{named ? <span className={styles.rowProvider}>{model.providerLabel}</span> : null}
			</span>
			{chosen ? <CheckIcon /> : null}
			<button
				aria-label={label}
				aria-pressed={starred}
				className={styles.star}
				data-scoped-models-star=""
				onClick={(event) => {
					event.stopPropagation();
					acts.star(model);
				}}
				// The search keeps the focus, and with it the arrow keys.
				onPointerDown={(event) => event.preventDefault()}
				tabIndex={-1}
				title={starKey === null ? label : `${label} (${starKey})`}
				type="button"
			>
				<StarIcon filled={starred} />
			</button>
			{key === null ? null : (
				<KeyboardKey aria-hidden="true" className={styles.key}>
					{key}
				</KeyboardKey>
			)}
		</SearchableDropdown.Item>
	);
});
