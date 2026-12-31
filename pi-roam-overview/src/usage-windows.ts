// Which of a kept answer's limits still say something: plain data, for the server and the page.

import type { UsageWindow } from "./contract.ts";

/** The longest window there is, in seconds. */
const WEEK = 7 * 24 * 3600;

/** The windows read at `at` that haven't ended by `now`: a limit that was reset since has another share left. */
export function runningWindows(windows: readonly UsageWindow[], at: number, now: number): UsageWindow[] {
	return windows.filter(({ resetsAt, seconds }) => {
		// Without an end, a window can't outlast its own length, nor any window a week.
		return (resetsAt > 0 ? resetsAt : at + (seconds > 0 ? seconds : WEEK) * 1000) > now;
	});
}
