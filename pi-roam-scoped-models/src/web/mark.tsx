// A provider's mark as Pi Roam draws it, with its letters where two sign-ins of one provider would look the same.

import { BUILT_IN_PROVIDERS, builtInKindOf, CompatibleKind } from "@earendil-works/pi-roam/v1/providers";
import { useComponent } from "@earendil-works/pi-roam/v1/web";
import { ProviderMark } from "@earendil-works/pi-roam/v1/web/providers";
import type { ProviderTab } from "../models.ts";
import styles from "./picker.module.css";

const TYPE_OF: ReadonlyMap<string, string> = new Map(
	BUILT_IN_PROVIDERS.map(({ name, providerType }) => [name, providerType]),
);

/** Whether the mark alone tells people which provider it is. */
export const hasLogo = ({ providerName, badge }: ProviderTab): boolean =>
	badge === undefined && TYPE_OF.has(providerName);

export function Mark({ tab, size }: { readonly tab: ProviderTab; readonly size: string }) {
	const Logo = useComponent(ProviderMark);
	const type = TYPE_OF.get(tab.providerName);
	const kind = (type === undefined ? undefined : builtInKindOf(type)?.name) ?? CompatibleKind.name;
	return (
		<span aria-hidden="true" className={styles.mark}>
			{Logo === undefined ? null : <Logo kind={kind} name={tab.label} size={size} />}
			{tab.badge === undefined ? null : <span className={styles.badge}>{tab.badge}</span>}
		</span>
	);
}
