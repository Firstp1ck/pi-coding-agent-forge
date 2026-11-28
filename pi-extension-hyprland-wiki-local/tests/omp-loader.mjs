const host = new URL("./omp-host.mjs", import.meta.url).href;

export async function resolve(specifier, context, nextResolve) {
  if (specifier === "@oh-my-pi/pi-coding-agent") return { url: host, shortCircuit: true };
  return nextResolve(specifier, context);
}
