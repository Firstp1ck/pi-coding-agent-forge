import { StringEnum } from "@earendil-works/pi-ai";
import { withFileMutationQueue, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { registerDocx } from "./src/extension.ts";
import { compactRenderCall, compactRenderResult } from "./src/tools/render.ts";
import { DOCX_CONTRACT_VERSION } from "./src/contracts.ts";

export default function docxExtension(pi: ExtensionAPI): void {
  registerDocx(pi, withFileMutationQueue, (label) => ({ renderCall: compactRenderCall(label), renderResult: compactRenderResult }));
}

export { DocumentService } from "./src/backends/document-service.ts";
export { OpenXmlSidecar } from "./src/backends/openxml-sidecar.ts";
export { OoxmlPackage } from "./src/ooxml/package.ts";
export { DOCX_CONTRACT_VERSION, ARTIFACT_SCHEMA } from "./src/contracts.ts";
export const DocxBackendSchema = StringEnum(["openxml-sidecar", "typescript-reader", "libreoffice-renderer", "liteparse-reader"] as const);
export const DocxContractSchema = Type.Literal(DOCX_CONTRACT_VERSION);
