// The same list and variable as pi-extension-conditional-system-prompts, so one setting covers both.
const LOCAL_PROVIDERS = "lmstudio,ollama,llama.cpp,llm-gateway";

function isLoopback(baseUrl: string | undefined): boolean {
  if (!baseUrl || !URL.canParse(baseUrl)) return false;
  const { hostname } = new URL(baseUrl);
  return hostname === "localhost" || hostname === "[::1]" || /^127\.\d+\.\d+\.\d+$/.test(hostname);
}

/** Whether replies from this provider are watched. `baseUrl` finds local servers under any provider name. */
export function isGuarded(provider: string, baseUrl?: string, env: NodeJS.ProcessEnv = process.env): boolean {
  const mode = env.PI_LOOP_GUARD?.trim().toLowerCase();
  if (mode === "off") return false;
  if (mode === "all") return true;
  const custom = env.PI_LOCAL_MODEL_PROVIDERS;
  const names = (custom ?? LOCAL_PROVIDERS).split(",").map((name) => name.trim());
  return names.includes(provider) || (custom === undefined && isLoopback(baseUrl));
}
