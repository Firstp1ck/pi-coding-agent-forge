import { registerGrillMe } from "./index.ts";

export default function grillMeExtension(omp: Parameters<typeof registerGrillMe>[0]) {
	registerGrillMe(omp, "exclusive");
}
