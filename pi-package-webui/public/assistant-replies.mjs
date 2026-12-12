export function isCompletedAssistantReply(message) {
  if (message?.role !== "assistant" || (message.stopReason && message.stopReason !== "stop")) return false;
  if (typeof message.content === "string") return !!message.content.trim();
  if (!Array.isArray(message.content) || message.content.some(part => part?.type === "toolCall" || part?.toolCall)) return false;
  return message.content.some(part => {
    if (part?.type === "image") return true;
    const text = part?.type === "text" ? part.text ?? part.content : part;
    return typeof text === "string" && !!text.trim();
  });
}
