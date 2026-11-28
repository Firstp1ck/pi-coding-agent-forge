import { completeSimple } from "@oh-my-pi/pi-ai";
import { createSessionSummaryExtension } from "./session-summary-core.ts";

export default createSessionSummaryExtension({ completeFn: completeSimple, settledEvent: "session_settled" });
