import { z } from "zod";

export const agentDefinitionSchema = z.object({
  description: z.string(),
  prompt: z.string(),
  tools: z.array(z.string()).optional(),
  disallowedTools: z.array(z.string()).optional(),
  model: z.string().optional(),
  skills: z.array(z.string()).optional(),
  mcpServers: z.array(z.union([z.string(), z.record(z.string(), z.unknown())])).optional(),
  maxTurns: z.number().int().positive().optional(),
  // token count at which this agent compacts as a subagent; only lowers the inherited window (v2.1.296)
  autoCompactWindow: z.number().int().min(100_000).optional(),
  // auto-submitted as the first user turn when this agent is the main thread agent (v2.1.83)
  initialPrompt: z.string().optional(),
  // run this agent as a background task (non-blocking, fire-and-forget) when invoked (v2.1.89)
  background: z.boolean().optional(),
  // run without user, project and local CLAUDE.md files when spawned as a subagent; managed policy files still load (v2.1.271)
  omitClaudeMd: z.boolean().optional(),
  // scope for auto-loading agent memory files (v2.1.89)
  memory: z.enum(["user", "project", "local"]).optional(),
  // reasoning effort level: named level or integer (v2.1.89)
  effort: z.union([z.enum(["low", "medium", "high", "xhigh", "max"]), z.number().int()]).optional(),
  // permission mode controlling how tool executions are handled (v2.1.89)
  permissionMode: z
    .enum(["default", "acceptEdits", "auto", "plan", "bypassPermissions", "dontAsk"])
    .optional(),
  // run agent in an isolated git worktree, or a remote CCR sandbox; auto-cleaned when done (worktree v2.1.89, remote v2.1.178)
  isolation: z.enum(["worktree", "remote"]).optional(),
  // agent type auto-spawned as a background observer whenever this agent runs; blank is treated as unset (v2.1.200)
  observer: z.string().optional(),
  // postamble appended after the harness-owned default to each activity digest sent to the observer; blank is treated as unset (v2.1.200)
  observerMessage: z.string().optional(),
  // on an observer's own definition: false leaves tool results, auto-loaded CLAUDE.md content and discovered skills out of its activity digests; defaults to true (v2.1.328)
  observeToolResults: z.boolean().optional(),
  // false stops subagents this agent spawns from inheriting its observer; defaults to true (v2.1.218)
  observeSubagents: z.boolean().optional(),
  // per-agent hooks: same shape as settings.hooks (event name → array of matchers)
  hooks: z
    .record(
      z.string(),
      z.array(
        z.object({
          matcher: z.string().optional(),
          hooks: z.array(z.record(z.string(), z.unknown())),
        }),
      ),
    )
    .optional(),
});

export type AgentDefinition = z.infer<typeof agentDefinitionSchema>;

// marketplace source types for plugin marketplace configuration (v2.1.61)
const marketplaceSourceSchema = z.discriminatedUnion("source", [
  z.object({
    source: z.literal("url"),
    url: z.url(),
    headers: z.record(z.string(), z.string()).optional(),
    // command that prints a JSON object of HTTP headers (e.g. a short-lived auth token);
    // output overrides `headers` and is inherited by same-origin archive downloads (v2.1.238)
    headersHelper: z.string().max(500).optional(),
  }),
  z.object({
    source: z.literal("github"),
    repo: z.string(),
    ref: z.string().optional(),
    path: z.string().optional(),
    // directories to include via git sparse-checkout (v2.1.64)
    sparsePaths: z.array(z.string()).optional(),
    // skip Git LFS smudge during clone and update (GIT_LFS_SKIP_SMUDGE=1)
    skipLfs: z.boolean().optional(),
  }),
  z.object({
    source: z.literal("git"),
    url: z.string(),
    ref: z.string().optional(),
    path: z.string().optional(),
    // directories to include via git sparse-checkout (v2.1.64)
    sparsePaths: z.array(z.string()).optional(),
    // skip Git LFS smudge during clone and update (GIT_LFS_SKIP_SMUDGE=1)
    skipLfs: z.boolean().optional(),
  }),
  z.object({
    source: z.literal("npm"),
    package: z.string(),
  }),
  z.object({
    source: z.literal("file"),
    path: z.string(),
  }),
  z.object({
    source: z.literal("directory"),
    path: z.string(),
  }),
  // ~/.claude/skills auto-loaded as a plugin marketplace; used in managed policy lists
  z.object({
    source: z.literal("skills-dir"),
  }),
  z.object({
    source: z.literal("hostPattern"),
    hostPattern: z.string(),
  }),
  // regex path pattern matching for strict marketplace allowlists (v2.1.69)
  z.object({
    source: z.literal("pathPattern"),
    pathPattern: z.string(),
  }),
  // inline marketplace manifest defined directly in settings.json (v2.1.80)
  z.object({
    source: z.literal("settings"),
    name: z.string(),
    plugins: z.array(z.record(z.string(), z.unknown())),
    owner: z.record(z.string(), z.unknown()).optional(),
  }),
]);

// top-level policyHelper: executable that computes managed settings at startup (v2.1.136)
const policyHelperSchema = z.object({
  // absolute path to the helper executable
  path: z.string(),
  timeoutMs: z.number().int().min(1000).optional(),
  // 0 disables refresh; otherwise minimum 60_000 ms
  refreshIntervalMs: z.union([z.literal(0), z.number().int().min(60_000)]).optional(),
});

// per-OS policyHelpers entry: a helper — a "path" executable, or an inline "script" +
// "interpreter" delivered over stdin — a static defaultSettings payload, or both
// (v2.1.228, defaultSettings v2.1.232, script/interpreter v2.1.234)
const policyHelpersEntrySchema = policyHelperSchema.partial({ path: true }).extend({
  // inline helper script run through the fixed per-OS interpreter; exactly one of
  // path/script, and script requires interpreter; ASCII-only on windows (v2.1.234)
  script: z.string().optional(),
  // fixed per-OS: "pwsh" on the windows entry, "sh" on macos/linux/wsl (v2.1.234)
  interpreter: z.enum(["pwsh", "sh"]).optional(),
  // static managed-settings payload applied when no helper on the platform's chain is
  // configured, or the selected helper fails at startup or refresh
  defaultSettings: z.record(z.string(), z.unknown()).optional(),
  // how the helper's output composes with the settings of the source that delivered it:
  // "replace" (default) uses the output as the policy, "merge" deep-merges it over that
  // source's own settings (v2.1.246)
  outputBehavior: z.enum(["replace", "merge"]).optional(),
  // helper failed at startup with no static payload: "refuse" blocks startup, "continue" starts
  // on the delivering source's settings; any other value acts as "refuse" (v2.1.265)
  onFailure: z.enum(["continue", "refuse"]).optional(),
  // extra helper attempts after launch failure, non-zero exit, or timeout; clamped to 5 (v2.1.265)
  retries: z.number().int().min(0).optional(),
});

const marketplaceEntrySchema = z.object({
  source: marketplaceSourceSchema,
  installLocation: z.string().optional(),
  autoUpdate: z.boolean().optional(),
  // managed settings only: plugin name → "sha256-<base64>" release-folder digests its hooks module must match to load (v2.1.311)
  pluginDigests: z.record(z.string(), z.array(z.string())).optional(),
});

const runtimePatchSchema = z.union([
  z.object({
    find: z.string(),
    replace: z.string(),
  }),
  z.object({
    name: z.string(),
    fn: z.custom<(content: string) => string>((value) => typeof value === "function"),
  }),
]);

// https://docs.anthropic.com/en/docs/claude-code/settings
const baseSettingsSchema = z.object({
  env: z.record(z.string(), z.string()).optional(),

  // cli flags
  cli: z
    .object({
      // specify available tools: array of tool names, "default" for all, or empty array to disable
      tools: z.union([z.array(z.string()), z.literal("default")]).optional(),
      // tools to remove from model context entirely (comma-separated in CLI)
      disallowedTools: z.array(z.string()).optional(),
      // tools that execute without permission prompts (comma-separated in CLI)
      allowedTools: z.array(z.string()).optional(),
      // additional working directories for Claude to access
      addDir: z.array(z.string()).optional(),
      // permission mode to start in: "default", "acceptEdits", "auto", "plan", "bypassPermissions", "dontAsk"
      permissionMode: z
        .enum(["default", "acceptEdits", "auto", "plan", "bypassPermissions", "dontAsk"])
        .optional(),
      // enable verbose logging
      verbose: z.boolean().optional(),
      // enable debug mode with optional category filter (e.g., "api,hooks" or "!statsig")
      debug: z.union([z.boolean(), z.string()]).optional(),
      // enable Chrome browser integration
      chrome: z.boolean().optional(),
      // auto-connect to IDE on startup if available
      ide: z.boolean().optional(),
      // enable verbose LSP logging (logs to ~/.claude/debug/)
      enableLspLogging: z.boolean().optional(),
      // specify agent for the session
      agent: z.string().optional(),
      // custom subagent definitions
      agents: z.record(z.string(), agentDefinitionSchema).optional(),
      // create new session ID when resuming
      forkSession: z.boolean().optional(),
      // fallback model when primary model is overloaded
      fallbackModel: z.string().optional(),
      // config sources to use: user, project, local
      settingSources: z.array(z.enum(["user", "project", "local"])).optional(),
      // only use specified MCP config, ignore others
      strictMcpConfig: z.boolean().optional(),
      // trigger Setup hook
      init: z.boolean().optional(),
      // run Setup hook and exit
      initOnly: z.boolean().optional(),
      // maintenance mode Setup
      maintenance: z.boolean().optional(),
      // specify model directly
      model: z.string().optional(),
      // override system prompt
      systemPrompt: z.string().optional(),
      // load system prompt from file
      systemPromptFile: z.string().optional(),
      // output format: json, text, stream-json
      outputFormat: z.enum(["json", "text", "stream-json"]).optional(),
      // disable slash commands
      disableSlashCommands: z.boolean().optional(),
      // SDK budget limit
      maxBudgetUsd: z.number().optional(),
      // bypass all permissions
      dangerouslySkipPermissions: z.boolean().optional(),
      // custom session ID when forking sessions
      sessionId: z.string().optional(),
      // resume session linked to PR number or URL (v2.1.27)
      fromPr: z.union([z.string(), z.number()]).optional(),
      // agent teams display mode (v2.1.32, iterm2 v2.1.186)
      teammateMode: z.enum(["auto", "in-process", "iterm2", "tmux"]).optional(),
      // append text to system prompt (works in both interactive and print modes)
      appendSystemPrompt: z.string().optional(),
      // load additional system prompt from file and append (print mode only)
      appendSystemPromptFile: z.string().optional(),
      // append to every Task-tool subagent's system prompt, propagated to nested subagents (v2.1.207)
      appendSubagentSystemPrompt: z.string().optional(),
      // read the subagent append prompt from a file; the CLI rejects combining it with appendSubagentSystemPrompt (v2.1.261)
      appendSubagentSystemPromptFile: z.string().optional(),
      // beta headers to include in API requests (API key users only)
      betas: z.array(z.string()).optional(),
      // limit number of agentic turns (print mode only)
      maxTurns: z.number().optional(),
      // disable session persistence (print mode only)
      noSessionPersistence: z.boolean().optional(),
      // MCP tool for permission prompts in non-interactive mode
      permissionPromptTool: z.string().optional(),
      // include partial streaming events (requires print + stream-json)
      includePartialMessages: z.boolean().optional(),
      // input format for print mode: text, stream-json
      inputFormat: z.enum(["text", "stream-json"]).optional(),
      // get validated JSON output matching a JSON schema (print mode only)
      jsonSchema: z.string().optional(),
      // enable permission bypassing without immediately activating
      allowDangerouslySkipPermissions: z.boolean().optional(),
      // load additional settings from file or JSON string
      settings: z.string().optional(),
      // effort level override via CLI (low, medium, high, xhigh, max)
      effort: z.enum(["low", "medium", "high", "xhigh", "max"]).optional(),
      // file resources to download at startup
      file: z.array(z.string()).optional(),
      // write debug logs to a specific file path
      debugFile: z.string().optional(),
      // re-emit user messages in stream-json output
      replayUserMessages: z.boolean().optional(),
      // create a new git worktree for this session (v2.1.49)
      worktree: z.union([z.boolean(), z.string()]).optional(),
      // create a tmux session for the worktree (requires --worktree) (v2.1.49)
      tmux: z.union([z.boolean(), z.string()]).optional(),
      // thinking mode: enabled (= adaptive), adaptive, disabled (v2.1.61)
      thinking: z.enum(["enabled", "adaptive", "disabled"]).optional(),
      // MCP servers whose channel notifications should register this session (v2.1.80)
      channels: z.array(z.string()).optional(),
      // load channel servers not on the approved allowlist; for local development only (v2.1.80)
      dangerouslyLoadDevelopmentChannels: z.array(z.string()).optional(),
    })
    .optional(),

  // response language (e.g., "Japanese", "Spanish")
  language: z.string().optional(),
  // control @-mention file picker behavior per project
  respectGitignore: z.boolean().optional(),
  // customize where plan files are stored
  plansDirectory: z.string().optional(),
  // reduce or disable UI animations (v2.1.30)
  prefersReducedMotion: z.boolean().optional(),
  // release channel: stable (week-old, skips regressions), latest (most recent), or rc (release candidate)
  autoUpdatesChannel: z.enum(["stable", "latest", "rc"]).optional(),
  // disable all hooks globally
  disableAllHooks: z.boolean().optional(),
  // turn off the Claude Tag reply check on self-hosted runners, which disableAllHooks does not
  // cover; read only from managed settings, ignored elsewhere (v2.1.318)
  disableReplyCheck: z.boolean().optional(),
  // disable agent view (`claude agents`, `--bg`, /background, the on-demand daemon)
  // typically set in managed settings; equivalent to CLAUDE_CODE_DISABLE_AGENT_VIEW=1
  // (renamed from disableBackgroundAgents in v2.1.139)
  disableAgentView: z.boolean().optional(),
  // disable inline shell execution in skills and custom slash commands (v2.1.91)
  disableSkillShellExecution: z.boolean().optional(),
  // remove bundled skills + workflows entirely (built-in slash commands stay typable but hidden from the model); plugins and .claude/ skills+commands unaffected; equivalent to CLAUDE_CODE_DISABLE_BUNDLED_SKILLS=1 (v2.1.170)
  disableBundledSkills: z.boolean().optional(),
  // true stops listing and loading the skills of MCP servers Claude Code connects to directly; connectors reached through Anthropic keep theirs; honored only from managed settings (v2.1.330)
  disableDirectMcpSkills: z.boolean().optional(),
  // Windows only: keep each Bash command in one argument to bash so endpoint security tools see it whole; commands of about 7,000 chars or more may arrive cut short; honored only from managed settings (v2.1.319)
  disableWindowsBashCommandSplit: z.boolean().optional(),
  // default shell for ! commands: bash (default) or powershell (v2.1.85)
  defaultShell: z.enum(["bash", "powershell"]).optional(),
  // show a diff of files a Bash command changed (PostToolUse Bash hooks get the changed-file list in tool_response); default on; only user/flag/policy settings can enable it outside auto and bypassPermissions (v2.1.269)
  bashEditDiffEnabled: z.boolean().optional(),
  // inline Bash/PowerShell output cap in chars, clamped to 4000-128000 (default 30000); overrides BASH_MAX_OUTPUT_LENGTH (v2.1.261)
  bashOutputMaxChars: z.number().int().positive().optional(),
  // deprecated, no effect: the TaskOutput tool was removed and background task output is read with Read; TASK_MAX_OUTPUT_LENGTH is gone too (v2.1.261, deprecated v2.1.277)
  taskOutputMaxChars: z.number().int().positive().optional(),
  // customize spinner verbs (v2.1.23)
  spinnerVerbs: z
    .object({
      mode: z.enum(["append", "replace"]),
      verbs: z.array(z.string()),
    })
    .optional(),
  // enable fast mode for faster Opus responses at higher cost (v2.1.36)
  fastMode: z.boolean().optional(),
  // per-session fast mode opt-in (v2.1.59)
  fastModePerSessionOptIn: z.boolean().optional(),
  // persisted effort level for supported models (v2.1.111)
  effortLevel: z.enum(["low", "medium", "high", "xhigh"]).optional(),
  // client-side cap on effort from /effort, /model, --effort, CLAUDE_CODE_EFFORT_LEVEL or a model default; lower of this and the org per-model cap, lowest across settings files wins; CLAUDE_CODE_EXTRA_BODY effort is not clamped (v2.1.269)
  maxEffortLevel: z.enum(["low", "medium", "high", "xhigh", "max"]).optional(),
  // per-model settings keyed by canonical model name (v2.1.239)
  modelSettings: z
    .record(
      z.string(),
      z.object({
        // persisted effort level for this model
        effortLevel: z.enum(["low", "medium", "high", "xhigh"]).optional(),
        // replaces top-level maxEffortLevel for this model within one settings file ("max" exempts it); lowest across files wins; key also matches dated, [1m], Bedrock and Vertex spellings (v2.1.269)
        maxEffortLevel: z.enum(["low", "medium", "high", "xhigh", "max"]).optional(),
        // "auto" uses the window tuned for the model; replaces top-level autoCompactWindow for this model within one settings file; key also matches dated, [1m], Bedrock and Vertex spellings (v2.1.288)
        autoCompactWindow: z.union([z.literal("auto"), z.number().int().min(100_000)]).optional(),
      }),
    )
    .optional(),
  // output style to adjust system prompt (e.g., "Explanatory")
  outputStyle: z.string().optional(),
  // advisor model for server-side advisor tool (v2.1.85)
  advisorModel: z.string().optional(),

  // auto-compact window size in tokens (v2.1.90)
  autoCompactWindow: z.number().int().min(100_000).optional(),

  // @internal emit a <total_tokens>N tokens left</total_tokens> block in the system prompt
  // and after each tool result; 'infinite' = Infinite, 'fixed' = 5000000, 'countdown' = live
  // remaining context tokens, 'padded-countdown' = countdown seeded by totalTokensReminderBudget;
  // env CLAUDE_CODE_TOTAL_TOKENS_REMINDER overrides (v2.1.176, padded-countdown v2.1.196)
  totalTokensReminder: z.enum(["off", "infinite", "fixed", "countdown", "padded-countdown"]).optional(),
  // @internal starting budget (tokens) for totalTokensReminder 'padded-countdown' mode; default 15000000;
  // server-controlled via GrowthBook, env CLAUDE_CODE_TOTAL_TOKENS_REMINDER_BUDGET overrides (v2.1.196)
  totalTokensReminderBudget: z.number().positive().optional(),
  // @internal emit the totalTokensReminder block after each regular user prompt and (for 'padded-countdown')
  // re-anchor the task budget at each user turn; default off; server-controlled via GrowthBook
  // tengu_lapis_anchor_user_turn, env CLAUDE_CODE_TOTAL_TOKENS_REMINDER_AFTER_USER_TURN overrides (v2.1.202)
  totalTokensReminderAfterUserTurn: z.boolean().optional(),

  // blocks startup until remote managed settings are freshly fetched; exits on failure (v2.1.92)
  forceRemoteSettingsRefresh: z.boolean().optional(),
  // how the managed settings sources compose: "first-wins" (default) uses the highest-priority
  // source alone, "merge" deep-merges server-managed > MDM > managed-settings.json. Honored only
  // from the highest-priority source present (v2.1.246)
  managedSourcesBehavior: z.enum(["first-wins", "merge"]).optional(),
  // managed-policy startup gate: exit if the running version is below this minimum (v2.1.163)
  requiredMinimumVersion: z.string().optional(),
  // managed-policy startup gate: exit if the running version is above this maximum (v2.1.163)
  requiredMaximumVersion: z.string().optional(),
  // Anthropic-run mirror that native installs and updates download releases from instead of
  // downloads.claude.ai; any value other than https://claude.fedstart.com/claude-downloads stops
  // installs and updates with an error; read only from managed settings (v2.1.331)
  downloadsMirrorUrl: z.string().optional(),

  // per-skill description character cap in the skill listing sent to Claude (default: 1536) (v2.1.105)
  skillListingMaxDescChars: z.number().int().positive().optional(),
  // fraction of context window reserved for skill listing (default: 0.01 = 1%) (v2.1.105)
  skillListingBudgetFraction: z.number().positive().max(1).optional(),
  // per-skill listing overrides keyed by skill name (v2.1.105)
  skillOverrides: z.record(z.string(), z.enum(["on", "name-only", "user-invocable-only", "off"])).optional(),
  // false turns off syncing the skills enabled on claude.ai; only false is honored, since the
  // feature is enabled server-side. Not read from project settings (v2.1.234)
  syncClaudeAiSkills: z.boolean().optional(),
  // false turns off syncing the plugins enabled on claude.ai; only false is honored, since the
  // feature is enabled server-side. Not read from project settings (v2.1.246)
  syncClaudeAiPlugins: z.boolean().optional(),
  // deprecated in favor of mods but still run: the command gets each subagent row as JSON on stdin and decorates the
  // agent panel; a startup notice names the setting's source (v2.1.105, deprecated v2.1.323, run again v2.1.326)
  subagentStatusLine: z
    .object({
      type: z.literal("command"),
      command: z.string(),
    })
    .optional(),
  // @internal session recap when returning after 5+ min; absent or true = enabled (v2.1.105)
  awaySummaryEnabled: z.boolean().optional(),
  // @internal false stops showing two answers to one message and asking which is better (v2.1.314)
  responseComparisonEnabled: z.boolean().optional(),
  // @internal opt-in break reminder; dismissible nudge after sustained continuous use (v2.1.150)
  breakReminder: z
    .object({
      enabled: z.boolean().optional(),
      // minutes of continuous use before the reminder fires (default 120)
      intervalMinutes: z.number().int().positive().optional(),
      // minutes of inactivity that count as a break and reset the timer (default 15)
      breakThresholdMinutes: z.number().int().positive().optional(),
      // custom reminder text; rotating defaults when unset
      message: z.string().optional(),
    })
    .optional(),
  // @internal opt-in quiet hours; one soft nudge per session inside the window (v2.1.150)
  quietHours: z
    .object({
      enabled: z.boolean().optional(),
      // start of the quiet-hours window, 24-hour local time "HH:MM"
      start: z
        .string()
        .regex(/^([01]?\d|2[0-3]):[0-5]\d$/)
        .optional(),
      // end of the quiet-hours window, 24-hour local time "HH:MM"; may be earlier than start for overnight
      end: z
        .string()
        .regex(/^([01]?\d|2[0-3]):[0-5]\d$/)
        .optional(),
    })
    .optional(),
  // terminal UI renderer: "fullscreen" uses the alt-screen flicker-free renderer (v2.1.110)
  tui: z.enum(["default", "fullscreen"]).optional(),
  // ramp mouse-wheel scroll speed during fast scrolls (fullscreen mode only) (v2.1.174)
  wheelScrollAccelerationEnabled: z.boolean().optional(),

  // @internal voice handsfree settings; gated by VOICE_HANDSFREE feature flag (v2.1.92)
  voice: z
    .object({
      enabled: z.boolean().optional(),
      // 'hold' (default): hold to talk. 'tap': tap to start, tap to stop+submit
      mode: z.enum(["hold", "tap"]).optional(),
      // submit the prompt when hold-to-talk is released (hold mode only)
      autoSubmit: z.boolean().optional(),
    })
    .optional(),

  apiKeyHelper: z.string().optional(),
  // shell command that outputs a Proxy-Authorization header value (EAP) (v2.1.111)
  proxyAuthHelper: z.string().optional(),
  awsAuthRefresh: z.string().optional(),
  // command to refresh GCP authentication
  gcpAuthRefresh: z.string().optional(),
  // corporate launcher argv prefix for the background-agent supervisor and covered background
  // processes; CLAUDE_CODE_PROCESS_WRAPPER env var takes precedence; honored from managed,
  // --settings/SDK, and user settings only (project/local ignored) (v2.1.210)
  processWrapper: z.string().optional(),
  // script outputting JSON with AWS credentials
  awsCredentialExport: z.string().optional(),
  cleanupPeriodDays: z.number().positive().optional(),
  // retention ceiling in days for transcripts written by desktop-host surfaces (Claude
  // Desktop, Cowork), which are exempt from the cleanupPeriodDays sweep; 0 = no ceiling (v2.1.250)
  desktopSessionCleanupPeriodDays: z.number().min(0).optional(),
  // prompt cache TTL for the main conversation; unset = automatic. env
  // CLAUDE_CODE_PROMPT_CACHE_TTL takes precedence (v2.1.246)
  promptCacheTtl: z.enum(["5m", "1h"]).optional(),
  // prompt cache TTL for subagents, workflows and helper requests; unset = automatic. env
  // CLAUDE_CODE_SUBAGENT_PROMPT_CACHE_TTL takes precedence (v2.1.246)
  subagentPromptCacheTtl: z.enum(["5m", "1h"]).optional(),
  companyAnnouncements: z.array(z.string()).optional(),
  enableAllProjectMcpServers: z.boolean().optional(),
  // specific MCP servers from .mcp.json to approve
  enabledMcpjsonServers: z.array(z.string()).optional(),
  // specific MCP servers from .mcp.json to reject
  disabledMcpjsonServers: z.array(z.string()).optional(),
  forceLoginMethod: z.enum(["claudeai", "console", "gateway"]).optional(),
  // @internal cloud gateway URL to pre-fill and auto-connect to during login, paired with forceLoginMethod: "gateway" (v2.1.162)
  forceLoginGatewayUrl: z.string().optional(),
  // IPv4 CIDR blocks (at most 4, /8 to /32, non-overlapping, outside private space) where /login accepts a gateway over a direct connection from an address inside the same block; honored only from managed settings (v2.1.269)
  gatewayInternalNetworks: z.array(z.string()).optional(),
  // organization UUID a login must belong to, or a list of UUIDs where any one is accepted; only a
  // single UUID is preselected during login (requires forceLoginMethod)
  forceLoginOrgUUID: z.union([z.string(), z.array(z.string())]).optional(),
  // self-hosted runner hosts only: lets a Claude Code started by a runner session's command use the runner's model access (--nested-model-access) under forceLoginOrgUUID or forceLoginMethod; honored only from this machine's own administrator sources (v2.1.327)
  allowNestedModelAccessUnderForceLogin: z.boolean().optional(),
  // unset allows every provider, empty allows none; customEndpoint only for a URL pinned in the same managed env; managed settings only (v2.1.285)
  allowedProviders: z
    .array(z.enum(["anthropic", "customEndpoint", "bedrock", "vertex", "foundry", "anthropicAws", "mantle", "gateway"]))
    .optional(),
  // script to generate dynamic OpenTelemetry headers
  otelHeadersHelper: z.string().optional(),
  // git/PR attribution settings (replaces deprecated includeCoAuthoredBy)
  attribution: z
    .object({
      commit: z.string().optional(),
      pr: z.string().optional(),
      // append claude.ai session link trailer to commits/PRs from web or Remote Control sessions; default true (v2.1.183)
      sessionUrl: z.boolean().optional(),
    })
    .optional(),
  // claude.ai Project UUID or claude_proj_ ID for org usage reports; "" names none; CLAUDE_CODE_ATTRIBUTION_PROJECT wins (v2.1.305)
  attributionProject: z.string().optional(),
  // organization default for attributionProject; honored only from managed settings (v2.1.305)
  attributionProjectPolicy: z.object({ default: z.string().optional() }).optional(),
  // deprecated: use attribution instead
  includeCoAuthoredBy: z.boolean().optional(),
  model: z.union([z.enum(["auto", "default", "opus", "opusplan", "sonnet", "haiku", "fable"]), z.string()]).optional(),
  // fallback models tried in order when the primary is overloaded/unavailable; "default" expands to the default model; CLI --fallback-model takes precedence (v2.1.170)
  fallbackModel: z.array(z.string()).optional(),
  // @internal controls the session goal tools SetGoal (tool rules also accept its alias ProposeGoal), GetGoal and PauseGoal; 'auto' (default when absent) lets the model choose per proposal via ask_user, 'alwaysAsk' routes every proposal through the approval dialog, 'disabled' turns the tools off; typed /goal unaffected; consent-affecting, so read from trusted sources only (user/policy/flag) — workspace-resident project/local settings are ignored (v2.1.227)
  modelProposedGoals: z.enum(["auto", "alwaysAsk", "disabled"]).optional(),
  spinnerTipsEnabled: z.boolean().optional(),
  // @internal show Clawd carrying the file on the progress line when a file goes to or from a
  // connector; default false, and never shown in screen reader mode or with reduced motion (v2.1.323)
  clawdFileProgressEnabled: z.boolean().optional(),
  // when false, disables the :emoji: shortcode typeahead in the prompt input (v2.1.218)
  emojiCompletionEnabled: z.boolean().optional(),
  spinnerTipsOverride: z
    .object({
      // strings or {id, text, cooldownSessions?, priority?} objects (v2.1.250)
      tips: z.array(z.union([z.string(), z.record(z.string(), z.unknown())])).optional(),
      // JSON file of the same tip shapes; user/--settings/on-disk managed only, read once per process (v2.1.250)
      tipsFile: z.string().optional(),
      // prefix shown before custom tips in the spinner; default "Tip" (v2.1.250)
      label: z.string().optional(),
      excludeDefault: z.boolean().optional(),
    })
    .optional(),
  skipWebFetchPreflight: z.boolean().optional(),
  alwaysThinkingEnabled: z.boolean().optional(),
  // allow only managed and SDK hooks, block user/project/plugin hooks
  allowManagedHooksOnly: z.boolean().optional(),
  // allowlist of URL patterns for HTTP hooks (supports * wildcard) (v2.1.63)
  allowedHttpHookUrls: z.array(z.string()).optional(),
  // allowlist of env var names HTTP hooks may interpolate into headers (v2.1.63)
  httpHookAllowedEnvVars: z.array(z.string()).optional(),
  // per-plugin configuration
  pluginConfigs: z.record(z.string(), z.unknown()).optional(),
  // enable/disable auto-memory for the project (v2.1.51)
  autoMemoryEnabled: z.boolean().optional(),
  // custom directory for storing auto-memory files (v2.1.74)
  autoMemoryDirectory: z.string().optional(),
  // enable voice mode (hold Space to dictate) (v2.1.59)
  voiceEnabled: z.boolean().optional(),
  // skip confirmation dialog for dangerous mode (v2.1.59)
  skipDangerousModePermissionPrompt: z.boolean().optional(),
  // disable syntax highlighting in diffs (v2.1.51)
  syntaxHighlightingDisabled: z.boolean().optional(),
  // terminal columns that response prose wraps at; tables and code blocks keep the full width (v2.1.282)
  maxProseWidth: z.number().int().min(40).optional(),
  // render screen-reader friendly output (flat text, no decorative borders/animations);
  // overridden by CLAUDE_AX_SCREEN_READER env and --ax-screen-reader flag (v2.1.181)
  axScreenReader: z.boolean().optional(),
  // whether /rename updates terminal tab title (v2.1.51)
  terminalTitleFromRename: z.boolean().optional(),
  // clock format for UI times: "auto" (locale default), "12-hour", "24-hour", "24-hour-utc",
  // or a strftime pattern (any value containing "%"); other values read as "auto" (v2.1.257)
  timeFormat: z.union([z.enum(["auto", "12-hour", "24-hour", "24-hour-utc"]), z.string()]).optional(),
  // IANA time zone for UI times, e.g. "UTC" or "Europe/Dublin"; unknown names fall back to the system zone (v2.1.257)
  timeZone: z.string().optional(),
  // enable/disable prompt suggestions (v2.1.51)
  promptSuggestionEnabled: z.boolean().optional(),
  // minimum version to stay on, prevents downgrades (v2.1.51)
  minimumVersion: z.string().optional(),
  // allowlist of models users can select (v2.1.51)
  availableModels: z.array(z.string()).optional(),
  // when true, also constrains Default model selection to availableModels; no effect
  // when availableModels is unset/empty; typically managed settings (v2.1.175)
  enforceAvailableModels: z.boolean().optional(),
  // "exact" stops an availableModels ID entry from allowing later versions; managed settings only (v2.1.283)
  availableModelsMatch: z.enum(["prefix", "exact"]).optional(),
  // blocks models even when availableModels allows them; managed settings only (v2.1.283)
  deniedModels: z.array(z.string()).optional(),
  // override mapping from Anthropic model ID to provider-specific model ID (v2.1.73)
  modelOverrides: z.record(z.string(), z.string()).optional(),
  // curated /model picker rows, independent of the built-in lineup; honored from managed,
  // --settings/SDK and user settings only, highest-precedence source wins outright (v2.1.246)
  modelPicker: z
    .object({
      options: z.array(
        z.object({
          model: z.string(),
          label: z.string().optional(),
          description: z.string().optional(),
          // for a model this CLI version does not know: ID of a known model whose client-side
          // handling (prompt profile, capability/effort defaults) applies; label and sent model
          // ID are unchanged (v2.1.257)
          behavesAs: z.string().optional(),
        }),
      ),
      // true shows only Default plus these rows, hiding the built-in lineup
      replaceBuiltInOptions: z.boolean().optional(),
    })
    .optional(),
  // contracted per-model rates used for every reported spend figure; managed settings only
  // (or a host application that manages the model provider) (v2.1.246)
  modelPricing: z
    .object({
      // scales every computed cost, overridden or not; above 1 marks up internal chargeback rates (v2.1.271)
      multiplier: z.number().gt(0).max(10).optional(),
      overrides: z
        .record(
          z.string(),
          z.object({
            input: z.number().min(0).max(10_000),
            output: z.number().min(0).max(10_000),
            cacheRead: z.number().min(0).max(10_000),
            // a row needs a price for both cache-write lifetimes: cacheWrite5m and cacheWrite1h,
            // or cacheWrite for whichever of them is unset (v2.1.334)
            cacheWrite5m: z.number().min(0).max(10_000).optional(),
            cacheWrite1h: z.number().min(0).max(10_000).optional(),
            cacheWrite: z.number().min(0).max(10_000).optional(),
            // rates charged instead when the prompt is longer than abovePromptTokens, for models
            // priced differently for long prompts, such as Haiku 5.5 (v2.1.334)
            longPrompt: z
              .object({
                input: z.number().min(0).max(10_000),
                output: z.number().min(0).max(10_000),
                cacheRead: z.number().min(0).max(10_000),
                abovePromptTokens: z.number().int().positive(),
                cacheWrite5m: z.number().min(0).max(10_000),
                cacheWrite1h: z.number().min(0).max(10_000),
              })
              .optional(),
          }),
        )
        .optional(),
    })
    .optional(),
  // URL (https://, http:// or file://) of the signed model-catalog document read for sessions the
  // model-selector service does not serve, such as ones without a claude.ai login; defaults to the
  // hosted document; honored only from managed settings, which override
  // CLAUDE_CODE_MODEL_CATALOG_URL (v2.1.331)
  modelCatalogUrl: z.string().optional(),
  // PEM RSA public key (SubjectPublicKeyInfo, at least 2048 bits) accepted, besides the built-in
  // keys, as the signer of a self-hosted modelCatalogUrl document set in the same managed
  // settings; a value that is not such a key disables the self-hosted source (v2.1.331)
  modelCatalogPublicKey: z.string().optional(),
  // glob patterns of CLAUDE.md files to exclude from loading (v2.1.51)
  claudeMdExcludes: z.array(z.string()).optional(),
  // CLAUDE.md-style instructions injected as organization-managed memory
  // only honored from managed/policy settings
  claudeMd: z.string().optional(),
  // remote session configuration (v2.1.51)
  remote: z.object({ defaultEnvironmentId: z.string().optional() }).optional(),
  // inbound cross-session peer messages (SendMessage from your other sessions):
  // "accept" delivers them, "hold" parks them for review without letting Claude act,
  // "refuse" opts this session out; unset = auto-deliver only when the sender's
  // permission-mode class matches this session's (v2.1.226)
  crossSessionInbound: z.enum(["accept", "hold", "refuse"]).optional(),
  // @internal delivery notices for messages between this session and cloud or Remote Control
  // sessions: "on" (default) starts at most 30 turns an hour and one per recipient that holds,
  // "always" lifts both limits, "off" sends none about those sessions; read only from managed
  // and user settings, and --settings (CCC's cli.settings) counts only with "off" (v2.1.328)
  remoteMessageReceipts: z.enum(["on", "always", "off"]).optional(),
  // max time a permission/user dialog forwarded to a remote client stays parked awaiting
  // an answer (and how long a HELD cross-session message awaits approval) before resolving
  // to its safe no-action default; CLAUDE_CODE_USER_DIALOG_TIMEOUT_MS overrides (v2.1.226)
  dialogExpiry: z.enum(["60s", "5m", "10m", "never"]).optional(),
  // SSH remote environment configurations (v2.1.59)
  sshConfigs: z
    .array(
      z.object({
        id: z.string(),
        name: z.string(),
        sshHost: z.string(),
        sshPort: z.number().optional(),
        sshIdentityFile: z.string().optional(),
        // default working directory on the remote host (v2.1.76)
        startDirectory: z.string().optional(),
      }),
    )
    .optional(),
  // claude desktop only; the cli accepts any value and desktop reads it from user and managed settings (v2.1.307)
  sshHostCommands: z
    .array(
      z.object({
        id: z.string(),
        name: z.string(),
        command: z.string(),
        sshIdentityFile: z.string().optional(),
        startDirectory: z.string().optional(),
      }),
    )
    .optional(),
  // managed settings only; the cli rejects anything but http/sse servers with an https url (v2.1.259)
  managedMcpServers: z
    .record(
      z.string().regex(/^[A-Za-z0-9_-]+$/),
      z.object({
        type: z.enum(["http", "streamable-http", "sse"]),
        url: z.string(),
        headers: z.record(z.string(), z.string()).optional(),
        timeout: z.number().optional(),
        alwaysLoad: z.boolean().optional(),
      }),
    )
    .optional(),
  // enterprise MCP server allowlist (v2.1.51)
  allowedMcpServers: z
    .array(
      z.object({
        serverName: z.string().optional(),
        serverCommand: z.array(z.string()).min(1).optional(),
        serverUrl: z.string().optional(),
      }),
    )
    .optional(),
  // enterprise MCP server denylist (v2.1.51)
  deniedMcpServers: z
    .array(
      z.object({
        serverName: z.string().optional(),
        serverCommand: z.array(z.string()).min(1).optional(),
        serverUrl: z.string().optional(),
      }),
    )
    .optional(),
  // when set in managed settings, only managed permission rules apply (v2.1.51)
  allowManagedPermissionRulesOnly: z.boolean().optional(),
  // when set in managed settings, only managed MCP allowlist applies (v2.1.51)
  allowManagedMcpServersOnly: z.boolean().optional(),
  // Claude desktop app only: where the MCP allow and deny lists govern servers added in the app,
  // "code" (default), "all" or "off"; any other value counts as "all"; read only from managed
  // settings, and written alone in a higher managed source it makes that source lead (v2.1.329)
  desktopMcpServersListScope: z.string().optional(),
  // when true (managed settings only), claude.ai cloud MCP connectors load alongside managed-mcp.json
  // instead of being suppressed by its exclusive-control lockdown (v2.1.149)
  allowAllClaudeAiMcps: z.boolean().optional(),
  // when true in device managed settings, the built-in Claude in Chrome MCP server runs alongside
  // managed-mcp.json instead of being blocked by its exclusive-control lockdown (v2.1.282)
  allowClaudeInChromeWithManagedMcp: z.boolean().optional(),
  // when true in any settings source, claude.ai MCP cloud connectors are not auto-fetched or
  // connected; any-source-true wins (a project-level false cannot override a user-level true) (v2.1.182)
  disableClaudeAiConnectors: z.boolean().optional(),
  // plugin enable/disable map: plugin-id@marketplace-id -> boolean | string[] (v2.1.61)
  enabledPlugins: z.record(z.string(), z.union([z.array(z.string()), z.boolean(), z.undefined()])).optional(),
  // managed plugin ids whose hooks run first (outermost) in listed order; ids also in appendPlugins are prepended; setting it unseats the default outermost sec-default@builtin; honored only from managed settings, or user settings when none exist (v2.1.269)
  prependPlugins: z.array(z.string()).optional(),
  // managed plugin ids whose hooks run last (innermost, just above built-in plugins) in listed order; honored only from managed settings, or user settings when none exist (v2.1.269)
  appendPlugins: z.array(z.string()).optional(),
  // additional marketplace sources for this repository (v2.1.61)
  extraKnownMarketplaces: z.record(z.string(), marketplaceEntrySchema).optional(),
  // alias for extraKnownMarketplaces: read exactly as that key; ignored with a warning when
  // both are set, and may be rewritten to the canonical spelling on update (v2.1.232)
  additionalMarketplaces: z.record(z.string(), marketplaceEntrySchema).optional(),
  // enterprise blocklist of marketplace sources (v2.1.61)
  blockedMarketplaces: z.array(marketplaceSourceSchema).optional(),
  // enterprise strict allowlist of marketplace sources (v2.1.61)
  strictKnownMarketplaces: z.array(marketplaceSourceSchema).optional(),
  // alias for strictKnownMarketplaces (managed settings only): read exactly as that key;
  // ignored with a warning when both are set (v2.1.232)
  allowedMarketplaces: z.array(marketplaceSourceSchema).optional(),
  // rate (0-1) for session quality survey prompts; enterprise admins only (v2.1.76)
  feedbackSurveyRate: z.number().min(0).max(1).optional(),
  // model-drafted feedback via the SendFeedback tool: "notify" (default), "quiet", or "off" (v2.1.212)
  feedbackDrafts: z.enum(["notify", "quiet", "off"]).optional(),
  // control whether git commit/PR workflow instructions are included (v2.1.69)
  includeGitInstructions: z.boolean().optional(),
  // show thinking summaries in transcript view (ctrl+o) (v2.1.69)
  showThinkingSummaries: z.boolean().optional(),
  // organization-specific trust message shown in plugin dialogs (v2.1.69, managed settings)
  pluginTrustMessage: z.string().optional(),
  // whether user has accepted auto mode opt-in dialog (v2.1.71)
  skipAutoPermissionPrompt: z.boolean().optional(),
  // disable auto mode at top level (v2.1.71, managed settings)
  disableAutoMode: z.enum(["disable"]).optional(),
  // default transcript view: chat or transcript
  defaultView: z.enum(["chat", "transcript"]).optional(),
  // default transcript view mode on startup: default, verbose, or focus (v2.1.97)
  viewMode: z.enum(["default", "verbose", "focus"]).optional(),
  // show "clear context" option in plan approval dialog (v2.1.81, default false)
  showClearContextOnPlanAccept: z.boolean().optional(),
  // enable background memory consolidation (auto-dream) (v2.1.81)
  autoDreamEnabled: z.boolean().optional(),
  // block non-plugin customization sources for listed surfaces (v2.1.81, managed settings)
  strictPluginOnlyCustomization: z
    .union([z.boolean(), z.array(z.enum(["skills", "agents", "hooks", "mcp"]))])
    .optional(),
  // opt-in for channel notifications from MCP servers (v2.1.81, managed settings)
  channelsEnabled: z.boolean().optional(),
  // admin-defined allowlist of channel plugins (v2.1.84, managed settings)
  allowedChannelPlugins: z.array(z.object({ marketplace: z.string(), plugin: z.string() })).optional(),
  // prevent claude-cli:// protocol handler registration (v2.1.83)
  disableDeepLinkRegistration: z.enum(["disable"]).optional(),
  // managed-settings only: reject --plugin-dir/--plugin-url/--agents/non-sdk --mcp-config CLI flags at startup,
  // closing the CLI-flag bypass of strictKnownMarketplaces; ignored in user/project/local settings (v2.1.193)
  disableSideloadFlags: z.boolean().optional(),
  // whether plan mode uses auto mode semantics (v2.1.85, default true)
  useAutoModeDuringPlan: z.boolean().optional(),
  // auto mode classifier rules (v2.1.71, hard_deny v2.1.136)
  autoMode: z
    .object({
      allow: z.array(z.string()).optional(),
      soft_deny: z.array(z.string()).optional(),
      hard_deny: z.array(z.string()).optional(),
      environment: z.array(z.string()).optional(),
      // route every Bash/PowerShell command through the classifier (suspend allow rules) while auto mode is active (v2.1.193)
      classifyAllShell: z.boolean().optional(),
    })
    .optional(),
  // name of a built-in or custom agent for the main thread (v2.1.85)
  agent: z.string().optional(),
  // opt-in for WSL to inherit managed settings from Windows policy chain
  // (HKLM + C:/Program Files/ClaudeCode via DrvFs + HKCU); requires double
  // opt-in (admin + user) and has no effect on native Windows (v2.1.118)
  wslInheritsWindowsSettings: z.boolean().optional(),
  // @internal keep working until PR is ready to merge, a cron/Monitor is armed
  // to resume later, or hands a self-contained next step (v2.1.124)
  doneMeansMerged: z.boolean().optional(),
  // require explicit approval before SendMessage can reach a peer session on
  // another machine via Remote Control (v2.1.124)
  isolatePeerMachines: z.boolean().optional(),
  // disable Remote Control (claude.ai/code, `claude remote-control`,
  // `--remote-control`/`--rc`, auto-start, in-session toggle); typically
  // set in managed settings (v2.1.128)
  disableRemoteControl: z.boolean().optional(),
  // disable the Workflows feature; also via CLAUDE_CODE_DISABLE_WORKFLOWS (v2.1.152)
  disableWorkflows: z.boolean().optional(),
  // disable the Artifact tool; also via CLAUDE_CODE_DISABLE_ARTIFACT (v2.1.172, Frame renamed to Artifact)
  disableArtifact: z.boolean().optional(),
  // enable or disable the Artifact tool for this user; unset = default by plan once available (v2.1.196)
  enableArtifact: z.boolean().optional(),
  // enable or disable the Workflows feature for this user; unset = default by plan (v2.1.152)
  enableWorkflows: z.boolean().optional(),
  // enable the "workflow"/"workflows" keyword trigger; default true (v2.1.157)
  workflowKeywordTriggerEnabled: z.boolean().optional(),
  // advisory size guideline for dynamic workflows: "small" <5 agents, "medium" (default) <15,
  // "large" <50, "unrestricted" sends none; any settings value overrides and hides the
  // /config "Dynamic workflow size" row; a guideline, not an enforced limit (v2.1.219)
  workflowSizeGuideline: z.enum(["unrestricted", "small", "medium", "large"]).optional(),
  // marketplace names whose plugins may surface as contextual install suggestions;
  // managed-settings only (v2.1.152)
  pluginSuggestionMarketplaces: z.array(z.string()).optional(),
  // enable ultracode for the session: xhigh effort plus standing dynamic-workflow
  // orchestration; session-scoped (v2.1.154)
  ultracode: z.boolean().optional(),
  // @internal whether the user has accepted the multi-agent workflow usage warning (v2.1.152)
  skipWorkflowUsageWarning: z.boolean().optional(),
  // @internal; the cli reads allowUnattendedServing from managed and user settings only (v2.1.259)
  remoteTools: z
    .object({
      allowUnattendedServing: z.boolean().optional(),
    })
    .optional(),

  // controls the `command` plugin source (marketplace-declared command produces the plugin
  // directory); unset follows allowManagedHooksOnly; managed settings only (v2.1.229)
  disableCommandPluginSources: z.boolean().optional(),

  // executable that computes managed settings at startup; honored only from
  // admin-controlled policy sources (v2.1.136)
  policyHelper: policyHelperSchema.optional(),

  // per-OS variant of policyHelper, keyed by platform; the current platform's entry wins over
  // policyHelper, wsl falls back to the linux entry first; when no helper on the chain is
  // configured or the selected helper fails, the first static payload applies (the chain's
  // defaultSettings platform-specific-first, then top-level `default`); admin-controlled
  // policy sources only (v2.1.228, payload fallbacks v2.1.232)
  policyHelpers: z
    .object({
      macos: policyHelpersEntrySchema.optional(),
      linux: policyHelpersEntrySchema.optional(),
      windows: policyHelpersEntrySchema.optional(),
      wsl: policyHelpersEntrySchema.optional(),
      // static managed-settings payload reached by every platform, including unrecognized ones (v2.1.232)
      default: z.record(z.string(), z.unknown()).optional(),
    })
    .optional(),

  permissions: z
    .object({
      allow: z.array(z.string()).optional(),
      deny: z.array(z.string()).optional(),
      ask: z.array(z.string()).optional(),
      additionalDirectories: z.array(z.string()).optional(),
      defaultMode: z
        .enum(["default", "acceptEdits", "auto", "plan", "bypassPermissions", "dontAsk"])
        .optional(),
      disableBypassPermissionsMode: z.literal("disable").optional(),
      // disable auto mode (v2.1.71, managed settings)
      disableAutoMode: z.enum(["disable"]).optional(),
      // deny a tool call that would wait on a permission prompt and continue the turn, in every
      // session kind including subagents and teammates; read from user settings, --settings (CCC's
      // cli.settings) and managed settings, ignored in project and local settings; true in any of
      // those sources wins (v2.1.319)
      denyInsteadOfPrompting: z.boolean().optional(),
      // refuse file-tool reads (Read, Grep, Glob, LSP) outside the working directories in every
      // permission mode; true in any settings source wins (v2.1.257). Also asks about a shell
      // command that names a path outside them, in every mode, and the sandbox denies such reads (v2.1.323)
      blockReadsOutsideWorkingDirectories: z.boolean().optional(),
      // @internal blockReadsOutsideWorkingDirectories without its hold on shell commands; read only
      // from --settings (CCC's cli.settings) at launch, ignored in settings files and in settings sent
      // to a running session. With it on, only the starting directory, --add-dir and the
      // additionalDirectories of --settings count as working directories, for it and for
      // blockWritesOutsideWorkingDirectories (v2.1.323)
      blockFileToolReadsOutsideWorkingDirectories: z.boolean().optional(),
      // absolute folders or files that blockReadsOutsideWorkingDirectories lets through; read only
      // from --settings (CCC's cli.settings) and host-sent settings, ignored in settings files.
      // Ignores entries that are not absolute local paths, start with ~, have a ".." segment,
      // have white space at either end, or name a filesystem root, as written or normalized (v2.1.315)
      blockReadsExemptPaths: z.array(z.string()).optional(),
      // refuse file-tool writes (Write, Edit, NotebookEdit) outside the working directories, and to
      // Claude Code settings files anywhere, in every permission mode; true in any settings source
      // wins (v2.1.314)
      blockWritesOutsideWorkingDirectories: z.boolean().optional(),
      // absolute working-directory paths spelled exactly as passed, taken as written without
      // following links; read only from --settings (CCC's cli.settings) and host-sent settings,
      // ignored in settings files. Ignores entries that are not normalized: relative, starting
      // with ~, with a ".." segment, a trailing separator on a non-root, or white space at either
      // end (v2.1.317)
      workingDirectoriesAsGiven: z.array(z.string()).optional(),
      // absolute folders or files that the three block*OutsideWorkingDirectories settings count as
      // outside every working directory that holds them; read only from --settings (CCC's
      // cli.settings) and host-sent settings, ignored in settings files. Ignores entries that are
      // relative, start with ~, have a ".." segment, or have white space at either end; links in
      // a path are not followed, and a listed path stays listed for the life of the process (v2.1.329)
      workingDirectoriesExclude: z.array(z.string()).optional(),
    })
    .optional(),
  // @internal maps an added folder (--add-dir) by its absolute path to the absolute path of the
  // checkout whose .claude skills, commands, agents and plugin settings that folder reads instead
  // of its own; read only from --settings (CCC's cli.settings) and host-sent settings, ignored in
  // settings files (v2.1.329)
  additionalDirectoryConfigRoots: z.record(z.string(), z.string()).optional(),

  statusLine: z
    .object({
      type: z.literal("command"),
      command: z.string(),
      padding: z.number().optional(),
      // re-run the status line command every N seconds in addition to event-driven updates (v2.1.97)
      refreshInterval: z.number().min(1).optional(),
      // hide the built-in -- INSERT --/-- VISUAL -- indicator when the status line renders vim.mode itself
      hideVimModeIndicator: z.boolean().optional(),
    })
    .optional(),
  fileSuggestion: z.object({ type: z.literal("command"), command: z.string() }).optional(),

  // git worktree configuration for --worktree flag (v2.1.49)
  worktree: z
    .object({
      // directories to symlink from main repo to worktrees to avoid disk bloat
      symlinkDirectories: z.array(z.string()).optional(),
      // directories to include via git sparse-checkout for large monorepos (v2.1.76)
      sparsePaths: z.array(z.string()).optional(),
      // which ref new worktrees branch from: 'fresh' uses origin/<default>, 'head' uses local HEAD (v2.1.133)
      baseRef: z.enum(["fresh", "head"]).optional(),
      // background-session isolation: 'worktree' (default) blocks Edit/Write in the main checkout
      // until EnterWorktree; 'none' lets background jobs edit the working copy directly
      bgIsolation: z.enum(["worktree", "none"]).optional(),
      // where Claude Code Desktop creates worktrees for SSH sessions on this machine (absolute
      // or ~/ path); read by the desktop app only, the CLI does not read it yet (v2.1.240)
      location: z.string().optional(),
    })
    .optional(),

  sandbox: z
    .object({
      enabled: z.boolean().optional(),
      autoAllowBashIfSandboxed: z.boolean().optional(),
      excludedCommands: z.array(z.string()).optional(),
      allowUnsandboxedCommands: z.boolean().optional(),
      network: z
        .object({
          allowUnixSockets: z.array(z.string()).optional(),
          allowAllUnixSockets: z.boolean().optional(),
          allowLocalBinding: z.boolean().optional(),
          allowedDomains: z.array(z.string()).optional(),
          // domains always blocked even if matched by allowedDomains (v2.1.113)
          deniedDomains: z.array(z.string()).optional(),
          httpProxyPort: z.number().optional(),
          socksProxyPort: z.number().optional(),
          // when true in managed settings, only managed allowedDomains apply (v2.1.61)
          allowManagedDomainsOnly: z.boolean().optional(),
          // deny hosts not in allowedDomains deterministically instead of prompting; sandboxed
          // commands only (in-process tools like WebFetch unaffected); honored only from
          // user/managed/CLI settings, project settings ignored (v2.1.219)
          strictAllowlist: z.boolean().optional(),
          // macOS only: additional XPC/Mach service names to allow looking up
          allowMachLookup: z.array(z.string()).optional(),
          // [EXPERIMENTAL] in-process TLS termination so the per-request filter can see HTTPS bodies;
          // provide a CA cert+key, or omit both for an ephemeral session cert
          tlsTerminate: z
            .object({
              caCertPath: z.string().min(1).optional(),
              caKeyPath: z.string().min(1).optional(),
            })
            .optional(),
        })
        .optional(),
      // filesystem access control within the sandbox (v2.1.61)
      filesystem: z
        .object({
          allowWrite: z.array(z.string()).optional(),
          denyWrite: z.array(z.string()).optional(),
          denyRead: z.array(z.string()).optional(),
          // re-allow read access within denyRead regions (v2.1.77)
          allowRead: z.array(z.string()).optional(),
          // when true in managed settings, only managed allowRead paths apply (v2.1.77)
          allowManagedReadPathsOnly: z.boolean().optional(),
          // macOS/Linux/WSL only: skip filesystem isolation while keeping network+seccomp isolation;
          // egress-control-only deployments; drops denyRead/credentials.files read protection;
          // honored only from user/managed/CLI settings, and managed-only once managed settings
          // configure sandbox.filesystem or credentials.files (v2.1.218)
          disabled: z.boolean().optional(),
        })
        .optional(),
      // protect credential files and secret env vars from sandboxed reads; files and env vars support
      // `deny` or `mask` (sentinel in sandbox, real value injected at the proxy) (v2.1.187, env mask v2.1.201, file mask v2.1.221)
      credentials: z
        .object({
          files: z
            .array(
              z.object({
                path: z.string().min(1),
                // `mask` shows sandboxed commands a sentinel-substituted copy (whole-file, or only the
                // spans captured by `extract`); degrades to `deny` on macOS/Windows (v2.1.221)
                mode: z.enum(["deny", "mask"]),
                // regex for structured masking: capture group 1 of each global match is replaced with a
                // sentinel, rest of the file preserved; whole-file masking when unset (v2.1.221)
                extract: z.string().optional(),
                // when `extract` matches nothing: warn = fail-open (default), deny = degrade entry to
                // `deny` (treated as error under sandbox.filesystem.disabled), error = abort setup (v2.1.221)
                onExtractNoMatch: z.enum(["warn", "deny", "error"]).optional(),
                // decode candidates as JWTs (located via a built-in JWT regex, or `extract` if set),
                // verify them, and replace with structurally valid fake JWTs so client-side token
                // parsing keeps working; when none verifies, `onExtractNoMatch` governs (v2.1.226)
                decode: z.enum(["jwt"]).optional(),
                // names of top-level payload claims to mask inside each decoded token instead of
                // replacing the whole token; requires `decode` (v2.1.226)
                maskClaims: z.array(z.string()).optional(),
                // also replace verbatim occurrences of captured values outside the matched spans;
                // for long high-entropy secrets repeated where the regex does not reach (v2.1.221)
                maskDuplicates: z.boolean().optional(),
                // narrow which hosts the proxy injects the real value at; only meaningful for `mask`,
                // defaults to network.allowedDomains when unset (v2.1.221)
                injectHosts: z.array(z.string()).optional(),
              }),
            )
            .optional(),
          envVars: z
            .array(
              z.object({
                name: z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/u),
                mode: z.enum(["deny", "mask"]),
                // regex for structured masking of the value; capture group 1 of each global match is
                // replaced with a sentinel, whole-value masking when unset; cannot be combined with
                // `decode` (v2.1.226)
                extract: z.string().optional(),
                // when `extract` matches nothing: warn = fail-open (default), deny = unset the
                // variable in the sandbox (fail-closed), error = abort setup; on entries with
                // `decode` only `warn` is accepted (v2.1.226)
                onExtractNoMatch: z.enum(["warn", "deny", "error"]).optional(),
                // verify the whole value as a JWT and replace it with a structurally valid fake JWT;
                // non-verifying values pass through unmasked with a warning (v2.1.226)
                decode: z.enum(["jwt"]).optional(),
                // names of top-level payload claims to mask inside the decoded token instead of
                // replacing the whole token; requires `decode` (v2.1.226)
                maskClaims: z.array(z.string()).optional(),
                // narrow which hosts the proxy injects the real value at; only meaningful for `mask`,
                // defaults to network.allowedDomains when unset (v2.1.201)
                injectHosts: z.array(z.string()).optional(),
              }),
            )
            .optional(),
          // allow sentinel→real substitution on the plain-HTTP proxy path; cleartext risk, test fixtures only;
          // honored only from user/managed/CLI settings, not project settings (v2.1.201)
          allowPlaintextInject: z.boolean().optional(),
          // explicit groupings of masked env vars into AWS credential pairs for SigV4 re-signing
          // (non-standard variable names); the conventional AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY /
          // AWS_SESSION_TOKEN trio is paired automatically when masked; members must be whole-value
          // `mask` entries (no `extract`/`decode`) and mutually distinct; honored only from
          // user/managed/CLI settings, not project settings (v2.1.226)
          awsPairs: z
            .array(
              z.object({
                // name of the masked env var holding the AWS access key id
                accessKeyIdVar: z.string(),
                // name of the masked env var holding the AWS secret access key
                secretAccessKeyVar: z.string(),
                // masked env var holding the session token (temporary credentials); sent as
                // x-amz-security-token on re-signed requests when set
                sessionTokenVar: z.string().optional(),
              }),
            )
            .optional(),
          // policies for AWS SigV4 request shapes the proxy cannot re-sign when they reference a
          // masked credential pair: `deny` (default, fails closed) or `passthrough` (forwards
          // unre-signed; upstream rejects); honored only from user/managed/CLI settings (v2.1.226)
          sigv4: z
            .object({
              // aws-chunked streaming uploads (x-amz-content-sha256: STREAMING-*)
              streaming: z.enum(["deny", "passthrough"]).optional(),
              // presigned URLs (X-Amz-Algorithm/X-Amz-Signature in the query)
              presigned: z.enum(["deny", "passthrough"]).optional(),
              // SigV4A (AWS4-ECDSA-P256-SHA256) asymmetric signatures
              sigv4a: z.enum(["deny", "passthrough"]).optional(),
            })
            .optional(),
        })
        .optional(),
      // native Windows sandbox settings (v2.1.326)
      windows: z
        .object({
          // how sandboxed commands are confined: `sandboxuser` (default) or experimental `mxc`, which falls back to
          // `sandboxuser` when unsupported; honored only from user/managed/CLI settings, project settings ignored
          backend: z.enum(["sandboxuser", "mxc"]).optional(),
        })
        .optional(),
      // selectively ignore sandbox violations by process/pattern (v2.1.61)
      ignoreViolations: z.record(z.string(), z.array(z.string())).optional(),
      // custom ripgrep configuration; honored only from user/managed/CLI settings,
      // project settings ignored (v2.1.61, source restriction documented v2.1.232)
      ripgrep: z.object({ command: z.string(), args: z.array(z.string()).optional() }).optional(),
      enableWeakerNestedSandbox: z.boolean().optional(),
      // Linux/WSL only: let sandboxed commands create their own user namespaces, removing
      // code-execution isolation; true from project settings is ignored (v2.1.305)
      allowNestedUserNamespaces: z.boolean().optional(),
      // weaker network isolation for sandbox (v2.1.64)
      enableWeakerNetworkIsolation: z.boolean().optional(),
      // macOS only: allow sandboxed commands to send Apple Events (open, osascript, browser auth);
      // honored only from user/managed/CLI settings, not project settings (v2.1.181)
      allowAppleEvents: z.boolean().optional(),
      // exit with error when sandbox is enabled but cannot start (v2.1.83)
      failIfUnavailable: z.boolean().optional(),
      // Linux/WSL only: absolute path to the bwrap (bubblewrap) binary; managed-only (v2.1.133)
      bwrapPath: z.string().optional(),
      // Linux/WSL only: absolute path to the socat binary used for sandbox network proxy; managed-only (v2.1.133)
      socatPath: z.string().optional(),
    })
    .optional(),

  // controls how the SDK parent tier (Options.managedSettings / --managed-settings) layers under the admin tier (v2.1.133)
  parentSettingsBehavior: z.enum(["first-wins", "merge"]).optional(),

  // runtime patches applied to claude cli
  patches: z.array(runtimePatchSchema).optional(),

  // GrowthBook feature flag overrides
  featureFlags: z.record(z.string(), z.unknown()).optional(),

  // CCC-only: top-level keys merged into the virtual ~/.claude.json state file (not settings.json).
  // For CLI options that live in .claude.json rather than settings — e.g. leftArrowOpensAgents,
  // defaultToAgentsView — where the real state file is the store the CLI actually reads.
  // Trust fields and the feature-flag caches (cachedGrowthBookFeatures, cachedFeatureFlags) are managed by
  // the launcher and win over entries here.
  claudeState: z.record(z.string(), z.unknown()).optional(),

  // hooks are overwritten by launcher
  // hooks: z.record(z.string(), z.array(z.any())).optional(),

  // URL template for PR links in the footer badge and inline messages.
  // placeholders: {host} {owner} {repo} {number} {url} (v2.1.119)
  prUrlTemplate: z.string().optional(), // default: unset (falls back to github.com)

  // extra clickable footer badges built from regex matches on turn output; read from
  // user, flag, and managed settings only; at most 5 render (v2.1.176)
  footerLinksRegexes: z
    .array(
      z.union([
        z.object({
          type: z.literal("regex"),
          // regex matched against turn output (tool results and assistant text)
          pattern: z.string(),
          // link target; {name} placeholders filled from named capture groups
          url: z.string(),
          // badge text; defaults to the full match
          label: z.string().optional(),
        }),
        // forward-compat: entries with other variants are preserved and skipped at runtime
        z.object({ type: z.string() }),
      ]),
    )
    .optional(),

  // background daemon cold-start behavior: 'transient' spawns one for this login session;
  // 'ask' offers to install a persistent service (v2.1.120)
  daemonColdStart: z.enum(["transient", "ask"]).optional(),

  // /config settings that persist to settings.json and participate in
  // project/local/policy override precedence (v2.1.119)
  theme: z
    .enum(["auto", "dark", "light", "light-daltonized", "dark-daltonized", "light-ansi", "dark-ansi"])
    .optional(), // default: "dark"
  editorMode: z.enum(["normal", "vim"]).optional(), // default: "normal"
  // deprecated, no effect: word-editing keys always follow readline conventions (v2.1.238, deprecated v2.1.261)
  keybindingFlavor: z.enum(["classic", "readline"]).optional(),
  // underline misspelled words in the prompt input using an installed aspell/hunspell/ispell;
  // read from user, flag and managed settings only — ignored in project settings (v2.1.235)
  spellcheck: z
    .object({
      enabled: z.boolean().optional(), // default: false
      // "aspell", "hunspell", "ispell", or "auto" (default) for the first found on PATH
      checker: z.string().optional(),
      // dictionary passed to the checker as-is (aspell --lang, hunspell -d, ispell -d)
      language: z.string().optional(),
      // color of misspelled words: terminal color name, #rrggbb, rgb(), ansi256(n) or ansi:<name>
      color: z.string().optional(),
    })
    .optional(),
  // Vim INSERT-mode key-sequence remaps, e.g. {"jj": "<Esc>"}; keys are exactly two printable
  // characters typed in sequence and "<Esc>" is the only supported target (v2.1.208)
  vimInsertModeRemaps: z.record(z.string(), z.unknown()).optional(),
  verbose: z.boolean().optional(), // default: false
  preferredNotifChannel: z
    .enum([
      "auto",
      "iterm2",
      "iterm2_with_bell",
      "terminal_bell",
      "kitty",
      "ghostty",
      "notifications_disabled",
    ])
    .optional(), // default: "auto"
  autoCompactEnabled: z.boolean().optional(), // default: true
  // @internal precompute the compaction summary in the background before it is needed; only applies when auto-compact is on (v2.1.179)
  precomputeCompactionEnabled: z.boolean().optional(),
  // @internal token count at which the main conversation starts its background compaction summary,
  // when sooner than it would by itself; read only from --settings (CCC's cli.settings), and an
  // invalid value is ignored (v2.1.323)
  precomputeArmTokens: z.number().int().positive().optional(),
  // @internal true lets a conversation compact at twice what is still in each request after a
  // summary, where that is above its auto-compact threshold; read from the flag settings only,
  // in Claude Desktop's Code tab (v2.1.327)
  autoCompactRaisedForLoad: z.boolean().optional(),
  // @internal the person's answer to Claude Desktop's offer of a lower auto-compact window:
  // tokens is the window they chose or kept, at is when they answered (epoch ms); read from the
  // flag settings only, in Claude Desktop's Code tab (v2.1.327)
  autoCompactOfferAnswer: z
    .object({
      model: z.string().min(1).max(200),
      choice: z.enum(["accept", "keep", "undo"]),
      tokens: z.number().int().positive(),
      at: z.number().int().positive(),
    })
    .optional(),
  // false stops compaction of a long conversation while the session is idle; true does not turn it on (v2.1.290)
  idleCompaction: z.boolean().optional(),
  autoScrollEnabled: z.boolean().optional(), // default: true
  fileCheckpointingEnabled: z.boolean().optional(), // default: true
  // auto-switch model when safety filters block a message; off may stop the chat instead (v2.1.160)
  switchModelsOnFlag: z.boolean().optional(),
  // wait for a claude.ai usage limit to reset and continue the task automatically; when off the
  // limit dialog offers the wait as a choice instead (v2.1.234)
  autoContinueAtUsageLimit: z.boolean().optional(),
  showTurnDuration: z.boolean().optional(), // default: true
  showMessageTimestamps: z.boolean().optional(), // default: false
  terminalProgressBarEnabled: z.boolean().optional(), // default: true
  todoFeatureEnabled: z.boolean().optional(), // default: true
  // whether Claude responds after an input-box `!` bash command runs; false adds output to context only (v2.1.186, default true)
  respondToBashCommands: z.boolean().optional(),
  // idle time before AskUserQuestion auto-continues with the answers selected so far; default: never (v2.1.200)
  askUserQuestionTimeout: z.enum(["60s", "5m", "10m", "never"]).optional(),
  teammateMode: z.enum(["auto", "tmux", "iterm2", "in-process"]).optional(), // default: "auto" (iterm2 v2.1.186)
  remoteControlAtStartup: z.boolean().optional(), // default: unset (tristate; undefined = "default")
  // what a remote-control environment reports about this machine on registration; managed, --settings
  // and user settings pick the level (most restrictive wins), project and local settings can only lower
  // it; unset defers to the feature rollout (v2.1.260)
  remoteControl: z
    .object({
      shareHostProfile: z.enum(["off", "basic", "full"]).optional(),
    })
    .optional(),
  autoUploadSessions: z.boolean().optional(), // default: unset (server-controlled)
  inputNeededNotifEnabled: z.boolean().optional(), // default: unset (server-controlled)
  agentPushNotifEnabled: z.boolean().optional(), // default: false
});

// named configuration profiles applied via --profile <name> (CCC-only, stripped before settings.json)
export const settingsSchema = baseSettingsSchema.extend({
  profiles: z.record(z.string(), baseSettingsSchema.partial()).optional(),
});

export type ClaudeSettings = z.infer<typeof settingsSchema>;

export const validateSettings = (settings: unknown) => {
  const parsed = settingsSchema.safeParse(settings);
  if (!parsed.success) {
    const error = parsed.error;
    const errorMessages: string[] = [];

    for (const issue of error.issues) {
      const path = issue.path.length > 0 ? issue.path.join(".") : "(root)";
      errorMessages.push(`  • ${path}: ${issue.message}`);
    }

    const errorMessage = ["Settings validation failed:", ...errorMessages].join("\n");

    console.error(errorMessage);
    throw new Error(errorMessage);
  }
  return parsed.data;
};
