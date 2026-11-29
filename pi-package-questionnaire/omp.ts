import { registerQuestionnaire } from "./index.ts";

export default function questionnaireExtension(omp: Parameters<typeof registerQuestionnaire>[0]): void {
  registerQuestionnaire(omp, "exclusive");
}
