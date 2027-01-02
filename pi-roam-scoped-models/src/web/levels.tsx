// The thinking levels of the chosen model.

import { CheckIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { ModelPickerProps } from "@earendil-works/pi-roam/v1/web/providers";
import { DEFAULT_LEVEL, levelRunAt, levelsOf } from "../levels.ts";
import { messages } from "../messages.ts";
import { arrows } from "./arrows.ts";
import styles from "./picker.module.css";
import type { Chosen } from "./picker.tsx";

export function Levels({
	chosen,
	value,
	onChange,
	focusSearch,
}: {
	readonly chosen: Chosen | undefined;
	readonly value: ModelPickerProps["value"];
	readonly onChange: NonNullable<ModelPickerProps["onChange"]>;
	readonly focusSearch: () => void;
}) {
	const { t } = useMessages(messages);
	const model = chosen?.model.info;
	const levels = value === null ? [] : levelsOf(model);
	const now = value === null ? undefined : levelRunAt(value.thinking, model);
	const standard = levelRunAt(DEFAULT_LEVEL, model);
	return (
		<div className={styles.levels} data-scoped-models-levels="">
			<div className={`${styles.head} ${styles.levelsHead}`}>
				<span>{t("thinkingLevel")}</span>
				<span className={styles.levelsModel}>{model?.name ?? value?.model}</span>
			</div>
			{value === null || levels.length === 0 ? (
				<p className={styles.empty}>
					{t(value === null ? "chooseFirst" : model === undefined ? "notOffered" : "noLevels")}
				</p>
			) : (
				<div
					aria-label={t("thinkingLevel")}
					className={styles.levelList}
					onKeyDown={(event) => arrows(event, { key: "ArrowLeft", leave: focusSearch })}
					role="radiogroup"
				>
					{levels.map((level) => (
						// biome-ignore lint/a11y/useSemanticElements: a radio input would change the level as the arrows pass it.
						<button
							aria-checked={level === now}
							className={styles.levelRow}
							data-scoped-models-level={level}
							key={level}
							onClick={() => {
								if (level !== now) onChange({ ...value, thinking: level });
							}}
							role="radio"
							tabIndex={level === now ? 0 : -1}
							type="button"
						>
							<span>{t(level)}</span>
							{level === now ? (
								<CheckIcon />
							) : level === standard ? (
								<span className={styles.standard}>{t("standard")}</span>
							) : null}
						</button>
					))}
				</div>
			)}
		</div>
	);
}
