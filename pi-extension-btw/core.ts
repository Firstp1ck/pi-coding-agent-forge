import { randomUUID } from "node:crypto";
import type { Message } from "@earendil-works/pi-ai";
import {
  buildSessionContext,
  convertToLlm,
  type ExtensionAPI,
  type ExtensionCommandContext,
  type Theme,
} from "@earendil-works/pi-coding-agent";
import { truncate as truncatePlain } from "@firstpick/pi-utils";
import {
  buildSideQuestionMessages,
  commitSideQuestion,
  cancelSideThread,
  abortSideThreadRuns,
  createSideThread,
  enqueueSideThreadRun,
  type SideThread,
} from "./side-thread.ts";

export type BtwRuntime = {
  stream: typeof import("@earendil-works/pi-ai/compat").stream;
  systemPrompt: (original: string, suffix: string) => string;
  names: { question: string; status: string; transfer: string };
  createOverlay: (theme: Theme, title: string, question: string, model: string | undefined,
    done: (result: BtwOverlayResult) => void) => {
      view: Awaited<ReturnType<Parameters<ExtensionCommandContext["ui"]["custom"]>[0]>>;
      update(status: BtwStatus, answer: string, error?: string): void;
      setRequestRender(requestRender: () => void): void;
    };
  overlayOptions: Parameters<ExtensionCommandContext["ui"]["custom"]>[1];
  transferLatest?: boolean;
};

const WEBUI_STATUS_KEY = "btw-webui";
const WEBUI_OUTPUT_WIDGET_KEY = "btw:output";
const WEBUI_FOOTER_WIDGET_KEY = "btw:footer";
const WEBUI_WIDGET_PAYLOAD_PREFIX = "BTW_WEBUI_PAYLOAD ";
const WEBUI_PAYLOAD_TYPE = "firstpick.pi-extension-btw.output";
const WEBUI_PAYLOAD_VERSION = 2;
const SIDE_SYSTEM_PROMPT = `\n\n[/btw SIDE QUESTION MODE]\nAnswer the user's /btw side question using the main-session transcript and prior /btw turns included in the request.\nDo not call tools, ask to inspect files, run commands, or search. You have no tool access in this side request.\nKeep the answer concise unless the question explicitly asks for detail.\nThis side thread is separate from the main conversation, but earlier /btw questions and answers in the request are normal conversation context and must be remembered.`;
const STATUS_REQUEST = `Summarize the current main session status concisely using only evidence in the transcript.
Cover:
- the current goal;
- completed work;
- active work;
- remaining todos and the next step;
- blockers and uncertainty.
Do not invent progress, plans, blockers, or certainty. Clearly mark anything that is missing or uncertain.`;
const TRANSFER_SUMMARY_SYSTEM_PROMPT = `\n\n[/btw TRANSFER SUMMARY MODE]\nSummarize a /btw side question and side answer for transfer back into the main agent conversation as steering context.\nReturn only a concise steering summary. Preserve actionable facts, decisions, constraints, caveats, and requested behavior relevant to the main task.\nDo not add new facts, do not call tools, and do not re-answer the original side question.`;
const MAX_TOOL_ARGS_CHARS = 2000;
const WEBUI_UPDATE_INTERVAL_MS = 90;

export type BtwStatus = "loading" | "streaming" | "done" | "error" | "aborted";
export type BtwOverlayResult = "dismiss" | "abort";
type BtwTransferMode = "full" | "summary";
type BtwPresentation = {
  displayQuestion?: string;
  overlayTitle?: string;
  footerText?: string;
  commandName?: string;
  requestName?: string;
  errorPrefix?: string;
  onSettled?: () => void;
};

const STATUS_PRESENTATION = {
  displayQuestion: "Current session, goal, and todo status",
  overlayTitle: "/btw session status",
  footerText: "Fresh session snapshot · not appended to main transcript · continue chatting while it streams",
  commandName: "/btw-status",
  requestName: "Status request",
  errorPrefix: "/btw-status failed",
} as const;

type BtwTransferPayload = {
  question?: string;
  answer?: string;
  summary?: string;
  status?: BtwStatus;
  model?: string;
  generatedAt?: number;
  updatedAt?: number;
  transferMode?: BtwTransferMode;
};

let activeWebuiBtwId = "";

type WebuiPayload = {
  type: typeof WEBUI_PAYLOAD_TYPE;
  version: typeof WEBUI_PAYLOAD_VERSION;
  id: string;
  question: string;
  answer: string;
  status: BtwStatus;
  error?: string;
  model?: string;
  generatedAt: number;
  updatedAt: number;
  open: boolean;
};

function safeStringify(value: unknown, maxChars = MAX_TOOL_ARGS_CHARS): string {
  let text: string;
  try {
    text = JSON.stringify(value);
  } catch {
    text = String(value);
  }
  if (!text) return "{}";
  return text.length > maxChars ? `${text.slice(0, maxChars)}…` : text;
}

function textFromContent(content: any): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((part) => {
      if (part?.type === "text") return String(part.text || "");
      if (part?.type === "image") return `[image omitted: ${part.mimeType || "image"}]`;
      if (part?.type === "toolCall") return `[tool call: ${part.name || "tool"} ${safeStringify(part.arguments)}]`;
      return "";
    })
    .filter(Boolean)
    .join("\n");
}

function transcriptLineForMessage(message: { role: string; content: unknown; toolName?: string }): string {
  if (message.role === "user") {
    return `User:\n${textFromContent(message.content)}`;
  }
  if (message.role === "assistant") {
    return `Assistant:\n${textFromContent(message.content)}`;
  }
  if (message.role === "developer" || message.role === "system") {
    return `${message.role === "developer" ? "Developer context" : "System context"}:\n${textFromContent(message.content)}`;
  }
  if (message.role === "toolResult") {
    return `Tool result (${message.toolName || "tool"}):\n${textFromContent(message.content)}`;
  }
  return "";
}

function buildTranscript(ctx: ExtensionCommandContext): string {
  const sessionContext = buildSessionContext(ctx.sessionManager.getEntries(), ctx.sessionManager.getLeafId());
  const messages = convertToLlm(sessionContext.messages).map(transcriptLineForMessage).filter((line) => line.trim());
  return messages.length > 0 ? messages.join("\n\n---\n\n") : "No prior session transcript is available.";
}

function buildTransferSummaryMessages(payload: BtwTransferPayload): Message[] {
  const question = String(payload.question || "").trim();
  const answer = String(payload.answer || "").trim();
  return [
    {
      role: "user",
      content: [
        {
          type: "text",
          text: [
            "Create a concise steering summary from this /btw side thread.",
            "Return only the summary text; no preamble.",
            "",
            "Side question:",
            question || "(empty)",
            "",
            "Side answer:",
            answer || "(empty)",
            "",
            "Summary requirements:",
            "- Prefer 3-6 short bullets, or one short paragraph if that is clearer.",
            "- Preserve concrete decisions, constraints, caveats, file names, commands, and next actions.",
            "- Omit irrelevant chatter and do not add facts that are not present above.",
          ].join("\n"),
        },
      ],
      timestamp: Date.now(),
    },
  ];
}

function assistantText(message: { content?: any[] } | undefined): string {
  return (message?.content || [])
    .filter((part): part is { type: "text"; text: string } => part?.type === "text")
    .map((part) => part.text)
    .join("\n");
}

function modelLabel(ctx: ExtensionCommandContext): string | undefined {
  return ctx.model ? `${ctx.model.provider}/${ctx.model.id}` : undefined;
}

function decodeTransferPayload(args: string): BtwTransferPayload {
  const encoded = args.trim();
  if (!encoded) throw new Error("Missing transfer payload.");
  try {
    return JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
  } catch (error) {
    throw new Error(`Invalid transfer payload: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function normalizeTransferMode(value: unknown): BtwTransferMode {
  return value === "summary" ? "summary" : "full";
}

function formatTransferredContext(payload: BtwTransferPayload, summaryText = ""): string {
  const question = String(payload.question || "").trim();
  const answer = String(payload.answer || "").trim();
  const summary = String(summaryText || payload.summary || "").trim();
  const mode = normalizeTransferMode(payload.transferMode);
  const intro = mode === "summary"
    ? "The following /btw side-thread summary was explicitly transferred as steering context. Treat it as user steering for the main task and incorporate it at the next safe point."
    : "The following /btw side-question context was explicitly transferred as steering context. Treat it as user steering for the main task and incorporate it at the next safe point.";
  const lines = [
    mode === "summary" ? "[/btw transferred steering summary]" : "[/btw transferred context]",
    intro,
    payload.model ? `Model: ${payload.model}` : "",
    payload.status ? `Status: ${payload.status}` : "",
    "",
  ];
  if (mode === "summary") {
    lines.push("Steering summary:", summary || "(empty)", "", "Original side question:", question || "(empty)");
  } else {
    lines.push("Side question:", question || "(empty)", "", "Side answer:", answer || "(empty)");
  }
  return lines.filter((line, index, allLines) => line || allLines[index - 1] !== "").join("\n");
}

function webuiStatusLabel(status: BtwStatus): string {
  switch (status) {
    case "done": return "done";
    case "error": return "error";
    case "aborted": return "aborted";
    case "streaming": return "answering";
    default: return "starting";
  }
}

function createWebuiPublisher(ctx: ExtensionCommandContext, id: string, question: string, footerText: string) {
  let answer = "";
  let status: BtwStatus = "loading";
  let error = "";
  let lastEmitAt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const generatedAt = Date.now();
  if (ctx.mode === "rpc") activeWebuiBtwId = id;

  const emit = () => {
    if (ctx.mode === "rpc" && activeWebuiBtwId !== id) return;
    lastEmitAt = Date.now();
    const payload: WebuiPayload = {
      type: WEBUI_PAYLOAD_TYPE,
      version: WEBUI_PAYLOAD_VERSION,
      id,
      question,
      answer,
      status,
      ...(error ? { error } : {}),
      ...(modelLabel(ctx) ? { model: modelLabel(ctx) } : {}),
      generatedAt,
      updatedAt: Date.now(),
      open: true,
    };
    const outputText = error || answer || (status === "loading" ? "Starting side request…" : "Waiting for model output…");
    const outputLines = String(outputText || "").replace(/\r\n?/g, "\n").split("\n");
    ctx.ui.setStatus(WEBUI_STATUS_KEY, undefined);
    ctx.ui.setWidget(WEBUI_OUTPUT_WIDGET_KEY, [
      `${WEBUI_WIDGET_PAYLOAD_PREFIX}${JSON.stringify(payload)}`,
      ...outputLines,
    ], { placement: "aboveEditor" });
    ctx.ui.setWidget(WEBUI_FOOTER_WIDGET_KEY, [
      `btw: ${webuiStatusLabel(status)} · ${truncatePlain(question, 90)}${modelLabel(ctx) ? ` · ${modelLabel(ctx)}` : ""}`,
      footerText,
    ], { placement: "belowEditor" });
  };

  const schedule = (force = false) => {
    if (ctx.mode !== "rpc") return;
    if (timer) {
      clearTimeout(timer);
      timer = undefined;
    }
    const elapsed = Date.now() - lastEmitAt;
    if (force || elapsed >= WEBUI_UPDATE_INTERVAL_MS) {
      emit();
      return;
    }
    timer = setTimeout(emit, WEBUI_UPDATE_INTERVAL_MS - elapsed);
    timer.unref?.();
  };

  return {
    update(nextStatus: BtwStatus, nextAnswer: string, nextError = "", force = false) {
      status = nextStatus;
      answer = nextAnswer;
      error = nextError;
      schedule(force);
    },
    dispose() {
      if (timer) clearTimeout(timer);
    },
  };
}

async function summarizeTransferPayload(runtime: BtwRuntime, ctx: ExtensionCommandContext, payload: BtwTransferPayload, signal: AbortSignal): Promise<string> {
  const providedSummary = String(payload.summary || "").trim();
  if (providedSummary) return providedSummary;
  const question = String(payload.question || "").trim();
  const answer = String(payload.answer || "").trim();
  if (!question && !answer) return "";
  if (!ctx.model) throw new Error("No model selected for /btw transfer summary.");
  const auth = await ctx.modelRegistry.getApiKeyAndHeaders(ctx.model);
  if (!auth.ok) throw new Error(auth.error);

  const responseStream = runtime.stream(
    ctx.model,
    {
      systemPrompt: runtime.systemPrompt(ctx.getSystemPrompt(), TRANSFER_SUMMARY_SYSTEM_PROMPT),
      messages: buildTransferSummaryMessages(payload),
    },
    {
      apiKey: auth.apiKey,
      headers: auth.headers,
      signal,
      maxTokens: 1024,
      cacheRetention: "short",
      sessionId: `btw-transfer:${ctx.sessionManager.getSessionId()}`,
    },
  );

  let summary = "";
  for await (const event of responseStream) {
    if (event.type === "text_delta") {
      summary += event.delta;
    } else if (event.type === "done") {
      summary = assistantText(event.message) || summary;
    } else if (event.type === "error") {
      throw new Error(event.error.errorMessage || "Transfer summary failed.");
    }
  }

  const final = await responseStream.result();
  if (signal.aborted || final.stopReason === "aborted") throw new Error("Transfer summary aborted.");
  if (final.stopReason === "error") throw new Error(final.errorMessage || "Transfer summary failed.");
  return (assistantText(final) || summary || answer || question).trim();
}

async function runSideQuestion(
  runtime: BtwRuntime,
  ctx: ExtensionCommandContext,
  sideThread: SideThread,
  question: string,
  signal: AbortSignal,
  onUpdate: (status: BtwStatus, answer: string, error?: string, force?: boolean) => void,
  requestName = "Side question",
): Promise<string> {
  const model = ctx.model;
  if (!model) throw new Error("No model selected.");
  const transcript = sideThread.messages.length === 0 ? buildTranscript(ctx) : "";
  const auth = await ctx.modelRegistry.getApiKeyAndHeaders(model);
  if (!auth.ok) throw new Error(auth.error);

  const requestMessages = buildSideQuestionMessages(
    transcript,
    question,
    sideThread.messages,
  );
  const responseStream = runtime.stream(
    model,
    {
      systemPrompt: runtime.systemPrompt(ctx.getSystemPrompt(), SIDE_SYSTEM_PROMPT),
      messages: requestMessages,
    },
    {
      apiKey: auth.apiKey,
      headers: auth.headers,
      signal,
      maxTokens: 2048,
      cacheRetention: "short",
      sessionId: `btw:${ctx.sessionManager.getSessionId()}`,
    },
  );

  let answer = "";
  let completedMessage: Message | undefined;
  onUpdate("streaming", answer, undefined, true);
  for await (const event of responseStream) {
    if (event.type === "text_delta") {
      answer += event.delta;
      onUpdate("streaming", answer);
    } else if (event.type === "done") {
      completedMessage = event.message;
      answer = assistantText(event.message) || answer;
    } else if (event.type === "error") {
      throw new Error(event.error.errorMessage || (event.reason === "aborted" ? `${requestName} aborted.` : `${requestName} failed.`));
    }
  }

  const final = await responseStream.result();
  const assistantMessage = final || completedMessage;
  if (!assistantMessage || assistantMessage.role !== "assistant") {
    throw new Error(`${requestName} completed without an assistant response.`);
  }
  answer = assistantText(assistantMessage) || answer;
  if (signal.aborted || assistantMessage.stopReason === "aborted") throw new Error(`${requestName} aborted.`);
  if (assistantMessage.stopReason === "error") throw new Error(assistantMessage.errorMessage || `${requestName} failed.`);
  commitSideQuestion(sideThread, requestMessages, assistantMessage);
  sideThread.latestTurn = { question, answer: answer.trim(), model: `${model.provider}/${model.id}` };
  return answer.trim();
}

async function handleBtw(
  runtime: BtwRuntime,
  args: string,
  ctx: ExtensionCommandContext,
  sideThread: SideThread,
  presentation: BtwPresentation = {},
) {
  const question = args.trim();
  const displayQuestion = presentation.displayQuestion || question;
  const overlayTitle = presentation.overlayTitle || "/btw side question";
  const footerText = presentation.footerText || "Continuous side thread · not appended to main transcript · continue chatting while it streams";
  const commandName = presentation.commandName || "/btw";
  const requestName = presentation.requestName || "Side question";
  let settled = false;
  const settle = () => {
    if (settled) return;
    settled = true;
    presentation.onSettled?.();
  };
  const formatError = (error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    return presentation.errorPrefix ? `${presentation.errorPrefix}: ${message}` : message;
  };

  if (!question) {
    ctx.ui.notify(`Usage: ${commandName} <side question>`, "warning");
    settle();
    return;
  }
  if (!ctx.model) {
    ctx.ui.notify(`${commandName} needs a selected model.`, "error");
    settle();
    return;
  }

  const id = randomUUID();
  const controller = new AbortController();
  const wasAborted = (error: unknown) => controller.signal.aborted || error instanceof Error && error.name === "AbortError";
  const webuiPublisher = createWebuiPublisher(ctx, id, displayQuestion, footerText);
  const publish = (status: BtwStatus, answer: string, error = "", force = false) => {
    if (!sideThread.cancelled) webuiPublisher.update(status, answer, error, force);
  };

  if (ctx.mode === "tui") {
    let component: ReturnType<BtwRuntime["createOverlay"]> | undefined;
    let sidePromise: Promise<void> | undefined;
    let overlayOpen = true;
    let finished = false;
    const updateComponent = (status: BtwStatus, answer: string, error = "") => {
      if (overlayOpen) component?.update(status, answer, error);
    };

    try {
      const overlayResult = await ctx.ui.custom<BtwOverlayResult>((tui, theme, _keybindings, done) => {
        component = runtime.createOverlay(theme, overlayTitle, displayQuestion, modelLabel(ctx), done);
        component.setRequestRender(() => tui.requestRender());
        updateComponent("loading", "");
        publish("loading", "", "", true);

        sidePromise = enqueueSideThreadRun(sideThread, (threadSignal) => runSideQuestion(runtime, ctx, sideThread, question, threadSignal, (status, answer, error, force) => {
          if (threadSignal.aborted) return;
          updateComponent(status, answer, error || "");
          publish(status, answer, error || "", force);
        }, requestName), controller.signal)
          .then((answer) => {
            finished = true;
            updateComponent("done", answer || "(no text answer)");
            publish("done", answer || "(no text answer)", "", true);
          })
          .catch((error) => {
            finished = true;
            if (sideThread.cancelled) return;
            const aborted = wasAborted(error);
            const message = aborted ? `${requestName} aborted.` : formatError(error);
            updateComponent(aborted ? "aborted" : "error", "", message);
            publish(aborted ? "aborted" : "error", "", message, true);
          })
          .finally(settle);

        return component.view;
      }, runtime.overlayOptions);

      overlayOpen = false;
      if (overlayResult === "abort" || !finished) {
        controller.abort();
        abortSideThreadRuns(sideThread);
      }
      await sidePromise?.catch(() => undefined);
    } finally {
      if (!finished) {
        controller.abort();
        abortSideThreadRuns(sideThread);
      }
      await sidePromise?.catch(() => undefined);
      webuiPublisher.dispose();
      settle();
    }
    return;
  }

  if (ctx.mode === "rpc") {
    publish("loading", "", "", true);
    void enqueueSideThreadRun(sideThread, (threadSignal) => runSideQuestion(runtime, ctx, sideThread, question, threadSignal, (status, answer, error, force) => {
      if (!threadSignal.aborted) publish(status, answer, error, force);
    }, requestName), controller.signal)
      .then((answer) => publish("done", answer || "(no text answer)", "", true))
      .catch((error) => {
        if (sideThread.cancelled) return;
        const aborted = wasAborted(error);
        publish(aborted ? "aborted" : "error", "", aborted ? `${requestName} aborted.` : formatError(error), true);
      })
      .finally(() => {
        webuiPublisher.dispose();
        settle();
      });
    return;
  }

  publish("loading", "", "", true);
  try {
    const answer = await enqueueSideThreadRun(sideThread, (threadSignal) => runSideQuestion(runtime, ctx, sideThread, question, threadSignal, (status, answer, error, force) => {
      if (!threadSignal.aborted) publish(status, answer, error, force);
    }, requestName), controller.signal);
    publish("done", answer || "(no text answer)", "", true);
    ctx.ui.notify(answer || "(no text answer)", "info");
  } catch (error) {
    if (!sideThread.cancelled) {
      const aborted = wasAborted(error);
      const message = aborted ? `${requestName} aborted.` : formatError(error);
      publish(aborted ? "aborted" : "error", "", message, true);
      ctx.ui.notify(aborted ? `${commandName} aborted.` : presentation.errorPrefix ? message : `${commandName} failed: ${message}`, aborted ? "info" : "error");
    }
  } finally {
    webuiPublisher.dispose();
    settle();
  }
}

export function registerBtw(pi: ExtensionAPI, runtime: BtwRuntime) {
  const sideThread = createSideThread();
  const statusThreads = new Set<SideThread>();
  const transferThread = createSideThread();

  pi.on("session_shutdown", () => {
    cancelSideThread(sideThread);
    cancelSideThread(transferThread);
    for (const statusThread of statusThreads) cancelSideThread(statusThread);
  });

  pi.registerCommand(runtime.names.question, {
    description: `Ask in a continuous side thread without adding it to the main conversation. Usage: /${runtime.names.question} <question>`,
    handler: (args, ctx) => handleBtw(runtime, args, ctx, sideThread, { commandName: `/${runtime.names.question}`, overlayTitle: `/${runtime.names.question} side question` }),
  });

  pi.registerCommand(runtime.names.transfer, {
    description: `Transfer a /${runtime.names.question} side answer, optionally summarized, into the main conversation context.`,
    handler: async (args, ctx) => {
      let payload: BtwTransferPayload;
      if (runtime.transferLatest && !args.trim()) {
        ctx.ui.notify(`Usage: /${runtime.names.transfer} full|summary`, "info");
        return;
      }
      if (runtime.transferLatest && ["full", "summary"].includes(args.trim())) {
        if (!sideThread.latestTurn) {
          ctx.ui.notify("No completed side answer to transfer. Ask a side question first.", "warning");
          return;
        }
        payload = { ...sideThread.latestTurn, transferMode: args.trim() as BtwTransferMode, status: "done" };
      } else {
        payload = decodeTransferPayload(args);
      }
      const transferMode = normalizeTransferMode(payload.transferMode);
      const summary = transferMode === "summary" ? await enqueueSideThreadRun(transferThread, signal => summarizeTransferPayload(runtime, ctx, payload, signal)) : "";
      const details: BtwTransferPayload = { ...payload, transferMode, ...(summary ? { summary } : {}) };
      const content = formatTransferredContext(details, summary);
      const isIdle = ctx.isIdle();
      pi.sendMessage({
        customType: "btw-transfer",
        content,
        display: true,
        details,
      }, { deliverAs: "steer" });
      ctx.ui.notify(isIdle
        ? (transferMode === "summary" ? `/${runtime.names.question} summary transferred as steering context.` : `/${runtime.names.question} context transferred as steering context.`)
        : (transferMode === "summary" ? `/${runtime.names.question} summary sent as live steering; it will be injected after the next agent action.` : `/${runtime.names.question} context sent as live steering; it will be injected after the next agent action.`), "info");
    },
  });

  pi.registerCommand(runtime.names.status, {
    description: "Summarize the current session, goal, and todo progress in a fresh side request.",
    handler: (_args, ctx) => {
      const statusThread = createSideThread();
      statusThreads.add(statusThread);
      return handleBtw(runtime, STATUS_REQUEST, ctx, statusThread, {
        ...STATUS_PRESENTATION,
        commandName: `/${runtime.names.status}`,
        overlayTitle: `/${runtime.names.question} session status`,
        errorPrefix: `/${runtime.names.status} failed`,
        onSettled: () => statusThreads.delete(statusThread),
      }).catch((error) => {
        statusThreads.delete(statusThread);
        throw error;
      });
    },
  });
}
