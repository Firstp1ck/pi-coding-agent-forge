// One read of a branch, and what of it may show: plain functions, so the rules are tested without a page.

/** What a read answers, as the page's calls do: its value, or a refusal. */
export type StackAnswer =
	| {
			readonly kind: "done";
			readonly value:
				| { readonly kind: "none" }
				| { readonly kind: "repository"; readonly stack: { readonly branch: string } };
	  }
	| { readonly kind: "failed" };

/** A finished read: the scope it was made in, by identity, and the branch it found (`undefined`: none, or refused). */
export type BranchRead<Scope> = { readonly scope: Scope; readonly branch: string | undefined };

/**
 * Reads once and tells `show` the branch; `undefined` for no repository, a detached head or a refusal, which so takes an
 * earlier branch away. Calling what it returns ends the read: an answer arriving later is dropped.
 */
export function readBranch(
	stack: () => Promise<StackAnswer>,
	show: (branch: string | undefined) => void,
): () => void {
	let ended = false;
	void stack().then(
		(answer) => {
			if (ended) return;
			const found = answer.kind === "done" && answer.value.kind === "repository" ? answer.value.stack.branch : "";
			show(found === "" ? undefined : found);
		},
		() => {
			if (!ended) show(undefined);
		},
	);
	return () => {
		ended = true;
	};
}

/** The branch to show in `scope`: only what was read in that very scope, nothing without one. */
export function branchIn<Scope>(read: BranchRead<Scope> | undefined, scope: Scope | undefined): string | undefined {
	return scope !== undefined && read !== undefined && read.scope === scope ? read.branch : undefined;
}
