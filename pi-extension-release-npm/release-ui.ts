export type ReleaseOutputSnapshot = {
  title: string;
  lines: string[];
  // While following, keep this line in view (about a third from the top) instead of
  // showing the newest lines at the bottom.
  focusLine?: number;
  // Lines pinned below the scrolling area, such as a progress summary.
  footer?: string[];
};

export type ReleaseOutputWindow = {
  refresh(): void;
  /** Hide the window and return the keyboard to Pi, or show and focus it again. */
  toggle(): void;
  close(): void;
};

