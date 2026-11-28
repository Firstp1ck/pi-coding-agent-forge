/** Keep OMP cards readable while allowing the complete tool text to expand. */
export function formatResultPreview(content: Array<{ type: string; text?: string }>, expanded: boolean): string {
	const text = content.filter((block) => block.type === "text").map((block) => block.text ?? "").join("\n");
	const lines = text.split("\n");
	if (expanded || lines.length <= 12) return text;
	return `${lines.slice(0, 12).join("\n")}\n[More lines. Ctrl+O to expand.]`;
}
