import assert from "node:assert/strict";
import test from "node:test";
import { formatResultPreview } from "../omp-render.ts";

test("OMP renders search text and HTTP error text instead of only the call header", () => {
	assert.equal(formatResultPreview([{ type: "text", text: "1. [web] Synthetic evidence\nhttps://example.test/guide\nIndependent excerpt." }], false),
		"1. [web] Synthetic evidence\nhttps://example.test/guide\nIndependent excerpt.");
	assert.equal(formatResultPreview([{ type: "text", text: "Brave Search API failed: 429 Too Many Requests - Synthetic quota exhausted" }], false),
		"Brave Search API failed: 429 Too Many Requests - Synthetic quota exhausted");
});

test("OMP bounds collapsed text while expanded text retains every line", () => {
	const text = "one\ntwo\nthree\nfour\nfive\nsix\nseven\neight\nnine\nten\neleven\ntwelve\nthirteen";
	assert.equal(formatResultPreview([{ type: "text", text }], false),
		"one\ntwo\nthree\nfour\nfive\nsix\nseven\neight\nnine\nten\neleven\ntwelve\n[More lines. Ctrl+O to expand.]");
	assert.equal(formatResultPreview([{ type: "text", text }], true), text);
});
