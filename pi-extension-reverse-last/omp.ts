import { EditTool, SettingsManager, WriteTool } from "@oh-my-pi/pi-coding-agent";
import { isAbsolute } from "node:path";
import { extractUriScheme, InternalUrlRouter } from "@oh-my-pi/pi-coding-agent/internal-urls";
import { selectTuiResources } from "@firstpick/pi-utils/omp/tui-resource-selector";
import reverseLastExtension from "./core.ts";

export default function reverseLastOmp(pi: any) {
  let current: any;
  let lifetime = new AbortController();
  pi.on("session_shutdown", () => lifetime.abort());
  pi.on("session_start", (_event: unknown, ctx: any) => { current = ctx; });
  pi.on("before_agent_start", (_event: unknown, ctx: any) => { current = ctx; });
  pi.on("before_provider_request", (_event: unknown, ctx: any) => { current = ctx; });
  for (const event of ["session_switch", "session_branch"]) {
    pi.on(event, (_event: unknown, ctx: any) => {
      current = ctx;
      lifetime.abort();
      lifetime = new AbortController();
    });
  }

  const inspection = (name: "write" | "edit", ctx = current) => {
    if (!ctx) throw new Error("reverse-last requires an active session");
    const session = {
      cwd: ctx.cwd,
      settings: SettingsManager.create(ctx.cwd),
      tuiTranscript: ctx.mode === "tui",
      taskDepth: ctx.agent.depth,
      getActiveModelString: () => ctx.model ? `${ctx.model.provider}/${ctx.model.id}` : undefined,
      getActiveModel: () => ctx.model,
    };
    return name === "write" ? new WriteTool(session as any) : new EditTool(session as any);
  };

  reverseLastExtension(pi, {
    assertActive(ctx) {
      lifetime.signal.throwIfAborted();
      ctx.signal?.throwIfAborted();
    },
    installCapture(run) {
      pi.on("session_start", () => {
        const nativeTools = new Set(pi.getAllTools()
          .filter((tool: any) => tool.sourceInfo?.source === "builtin")
          .map((tool: any) => tool.name));
        for (const name of ["write", "edit"] as const) {
          // A wrapper cannot delegate to a built-in excluded by this session.
          if (!nativeTools.has(name)) continue;
          // The inspection instances supply native metadata only. invokeTool runs the
          // real session-owned built-in, including its approvals and edit bookkeeping.
          pi.registerTool({
            name,
            get label() { return inspection(name).label; },
            get description() { return inspection(name).description; },
            get parameters() { return inspection(name).parameters; },
            get strict() { return inspection(name).strict; },
            get customFormat() { return (inspection(name) as any).customFormat; },
            get customWireName() { return (inspection(name) as any).customWireName; },
            get examples() { return (inspection(name) as any).examples; },
            loadMode: "essential",
            concurrency: "exclusive",
            approval: (args: unknown) => inspection(name).approval(args),
            approvalCacheTargets: (args: unknown) => inspection(name).approvalCacheTargets(args),
            formatApprovalDetails: (args: unknown) => inspection(name).formatApprovalDetails(args),
            matcherPaths: (args: unknown) => (inspection(name) as any).matcherPaths?.(args),
            matcherDigest: (args: unknown) => inspection(name).matcherDigest(args),
            matcherEntries: (args: unknown) => (inspection(name) as any).matcherEntries?.(args),
            async execute(id: string, args: Record<string, unknown>, signal: AbortSignal | undefined, _update: unknown, ctx: any) {
              signal = signal ? AbortSignal.any([signal, lifetime.signal]) : lifetime.signal;
              current = ctx;
              const sessionId = ctx.sessionManager.getSessionId();
              if (!ctx.invokeTool) throw new Error(`reverse-last requires native ${name} delegation`);
              signal?.throwIfAborted();
              const targets = inspection(name, ctx).approvalCacheTargets(args) ?? [];
              const paths: string[] = [];
              const router = InternalUrlRouter.instance();
              for (const target of targets) {
                const normalized = router.normalize(target);
                if (!router.canHandle(normalized)) {
                  if (isAbsolute(target)) paths.push(target);
                  continue;
                }
                const spec = router.spec(extractUriScheme(normalized)!);
                if (spec?.write?.via !== "file") continue;
                paths.push(await router.requireLocal(normalized, "write", {
                  cwd: ctx.cwd, settings: SettingsManager.create(ctx.cwd), signal,
                  sessionId: ctx.sessionManager.getSessionId(),
                  sessionFile: ctx.sessionManager.getSessionFile() ?? undefined,
                  localProtocolOptions: ctx.localProtocolOptions ?? {
                    getArtifactsDir: () => ctx.sessionManager.getArtifactsDir(),
                    getSessionId: () => ctx.sessionManager.getSessionId(),
                  },
                  skills: pi.getActiveSkills?.(),
                }, { create: true }));
              }
              signal?.throwIfAborted();
              return run(name, id, paths, ctx, () => {
                if (ctx.sessionManager.getSessionId() !== sessionId) throw new Error("reverse-last session changed before mutation");
                return ctx.invokeTool(args, { signal });
              }, signal);
            },
          });
        }
      });
    },
    canSelect(ctx) {
      return ctx.mode === "tui";
    },
    async select(ctx, operations) {
      const signal = ctx.signal ? AbortSignal.any([ctx.signal, lifetime.signal]) : lifetime.signal;
      signal?.throwIfAborted();
      const selected = await selectTuiResources({ ui: {
        custom: (factory: any) => ctx.ui.custom(factory, { signal }),
      } }, {
        title: "Select changes to reverse",
        subtitle: "Toggle changes, then Save to restore them. Escape cancels.",
        resources: operations.map((operation) => operation.id),
        enabledResourceNames: [],
        resourcePresentation: operations.map((operation) => ({ name: operation.id, label: operation.label })),
      });
      signal?.throwIfAborted();
      return selected;
    },
  });
}
