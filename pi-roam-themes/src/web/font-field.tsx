// A font's name, typed or picked. Browsers that can list the device's fonts (Chromium, after they ask the person) offer
// them; in the others the name is typed.

import { type RefObject, useId, useRef, useState } from "react";
import styles from "./appearance.module.css";

type LocalFonts = { queryLocalFonts?: () => Promise<readonly { readonly family: string }[]> };

/** The device's font families, once a field learned them. */
let known: readonly string[] | undefined;

export function FontField({
	label,
	value,
	standard,
	onChange,
	onRest,
}: {
	readonly label: string;
	readonly value: string;
	/** Pi Roam's own font, shown while none is chosen. */
	readonly standard: string;
	readonly onChange: (family: string) => void;
	/** The name is typed: the field is left, or Enter pressed. */
	readonly onRest: () => void;
}) {
	const list = useId();
	const [families, setFamilies] = useState(known ?? []);
	const asked: RefObject<boolean> = useRef(known !== undefined);
	const ask = async () => {
		const page = window as LocalFonts;
		if (asked.current || page.queryLocalFonts === undefined) return;
		asked.current = true;
		try {
			known = [...new Set((await page.queryLocalFonts()).map(({ family }) => family))].sort();
			setFamilies(known);
		} catch {
			// Not allowed: the name can still be typed.
		}
	};
	return (
		<>
			<input
				aria-label={label}
				autoComplete="off"
				className={styles.field}
				list={list}
				maxLength={100}
				onBlur={onRest}
				onChange={(event) => onChange(event.currentTarget.value)}
				onClick={() => void ask()}
				onKeyDown={(event) => {
					if (event.key === "Enter") onRest();
				}}
				placeholder={standard}
				spellCheck={false}
				type="text"
				value={value}
			/>
			<datalist id={list}>
				{families.map((family) => (
					<option key={family} value={family} />
				))}
			</datalist>
		</>
	);
}
