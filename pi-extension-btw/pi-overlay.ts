import { matchesKey, truncateToWidth, visibleWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import type { Theme } from "@earendil-works/pi-coding-agent";
import type { BtwStatus, BtwOverlayResult } from "./core.ts";

function padded(text: string, width: number): string {
  const truncated = truncateToWidth(text, width, "…", true);
  return truncated + " ".repeat(Math.max(0, width - visibleWidth(truncated)));
}

function wrapBlock(text: string, width: number): string[] {
  const source = String(text || "").replace(/\r\n?/g, "\n");
  const lines = source.split("\n");
  const wrapped = lines.flatMap((line) => wrapTextWithAnsi(line || " ", Math.max(1, width)));
  return wrapped.length > 0 ? wrapped : [""];
}

export class BtwOverlayComponent {
  private scroll = 0;
  private answer = "";
  private status: BtwStatus = "loading";
  private error = "";
  private requestRender: (() => void) | undefined;
  private readonly theme: Theme;
  private readonly title: string;
  private readonly question: string;
  private readonly model: string | undefined;
  private readonly done: (result: BtwOverlayResult) => void;

  constructor(theme: Theme, title: string, question: string, model: string | undefined, done: (result: BtwOverlayResult) => void) {
    this.theme = theme;
    this.title = title;
    this.question = question;
    this.model = model;
    this.done = done;
  }

  setRequestRender(requestRender: () => void) {
    this.requestRender = requestRender;
  }

  update(status: BtwStatus, answer: string, error = "") {
    this.status = status;
    this.answer = answer;
    this.error = error;
    this.requestRender?.();
  }

  handleInput(data: string): void {
    if (matchesKey(data, "escape") || matchesKey(data, "ctrl+c")) {
      this.done(this.status === "loading" || this.status === "streaming" ? "abort" : "dismiss");
      return;
    }
    if (matchesKey(data, "return") || matchesKey(data, "space")) {
      this.done(this.status === "loading" || this.status === "streaming" ? "abort" : "dismiss");
      return;
    }
    if (matchesKey(data, "up")) {
      this.scroll = Math.max(0, this.scroll - 1);
      this.requestRender?.();
      return;
    }
    if (matchesKey(data, "down")) {
      this.scroll += 1;
      this.requestRender?.();
      return;
    }
    if (matchesKey(data, "pageup")) {
      this.scroll = Math.max(0, this.scroll - 8);
      this.requestRender?.();
      return;
    }
    if (matchesKey(data, "pagedown")) {
      this.scroll += 8;
      this.requestRender?.();
      return;
    }
    if (matchesKey(data, "home")) {
      this.scroll = 0;
      this.requestRender?.();
      return;
    }
    if (matchesKey(data, "end")) {
      this.scroll = Number.MAX_SAFE_INTEGER;
      this.requestRender?.();
    }
  }

  render(width: number): string[] {
    const th = this.theme;
    const innerWidth = Math.max(12, width - 2);
    const contentWidth = Math.max(8, innerWidth - 2);
    const maxAnswerLines = 18;
    const title = ` ${this.title} `;
    const titleText = th.fg("accent", title);
    const titleWidth = visibleWidth(title);
    const leftRule = "─".repeat(Math.max(0, Math.floor((innerWidth - titleWidth) / 2)));
    const rightRule = "─".repeat(Math.max(0, innerWidth - titleWidth - leftRule.length));
    const border = (value: string) => th.fg("border", value);
    const row = (value = "") => `${border("│")}${padded(` ${value}`, innerWidth)}${border("│")}`;

    const statusLabel = this.error
      ? th.fg("error", "error")
      : this.status === "done"
        ? th.fg("success", "done")
        : this.status === "aborted"
          ? th.fg("warning", "aborted")
          : th.fg("warning", "thinking…");
    const model = this.model ? th.fg("dim", ` · ${this.model}`) : "";
    const questionLines = wrapBlock(this.question, contentWidth).slice(0, 4);
    const answerText = this.error || this.answer || (this.status === "loading" ? "Starting side request…" : "Waiting for model output…");
    const answerLines = wrapBlock(answerText, contentWidth);
    const maxScroll = Math.max(0, answerLines.length - maxAnswerLines);
    this.scroll = Math.min(Math.max(0, this.scroll), maxScroll);
    const visibleAnswer = answerLines.slice(this.scroll, this.scroll + maxAnswerLines);
    const scrollInfo = answerLines.length > maxAnswerLines
      ? th.fg("dim", ` lines ${this.scroll + 1}-${Math.min(answerLines.length, this.scroll + maxAnswerLines)} of ${answerLines.length}`)
      : "";

    const lines = [`${border("╭" + leftRule)}${titleText}${border(rightRule + "╮")}`];
    lines.push(row(`${statusLabel}${model}${scrollInfo}`));
    lines.push(row(th.fg("dim", "Question")));
    for (const line of questionLines) lines.push(row(th.fg("text", line)));
    lines.push(row(""));
    lines.push(row(th.fg("dim", "Answer")));
    for (const line of visibleAnswer) lines.push(row(line));
    lines.push(row(""));
    lines.push(row(th.fg("dim", "↑↓/Pg scroll · Enter/Esc close (aborts while running)")));
    lines.push(`${border("╰" + "─".repeat(innerWidth) + "╯")}`);
    return lines.map((line) => truncateToWidth(line, width, "", true));
  }

  invalidate(): void {}
}

