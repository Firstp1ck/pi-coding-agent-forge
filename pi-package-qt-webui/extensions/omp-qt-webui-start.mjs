import { registerQtWebUiStartCommand } from "./qt-webui-start.mjs";

export default function ompQtWebUiStart(omp) {
  registerQtWebUiStartCommand(omp, { agent: "omp" });
}
