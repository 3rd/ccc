import type { Context } from "@/context/Context";
import type { HooksConfiguration } from "@/types/hooks";

export interface SkillFile {
  relativePath: string;
  content: string;
}

export interface LinkedSkillFile {
  relativePath: string;
  sourcePath: string;
}

export type SkillBundleFile = SkillFile | LinkedSkillFile;

export type SkillLayerMode = "append" | "override";

export interface SkillLayerTrace {
  layer: "global" | "preset" | "project" | "plugin";
  name?: string;
  mode: SkillLayerMode;
}

export interface SkillBundle {
  name: string;
  files: SkillFile[];
  mode?: SkillLayerMode;
  trace?: SkillLayerTrace[];
}

export type LinkedSkillBundle = Omit<SkillBundle, "files"> & { files: SkillBundleFile[] };

export interface SkillDefinition {
  /** Skill name (defaults to directory name if omitted). */
  name?: string;
  /** Description used for skill discovery; optional only for append-mode layers, which keep the base description. */
  description?: string;
  /** How this skill layer combines with earlier matching skill names. */
  mode?: SkillLayerMode;
  /** Markdown instructions content (body of SKILL.md). */
  content: string;
  /** Optional model override for this skill. */
  model?: string;
  /** Run in a forked context when set to "fork". */
  context?: "fork";
  /** Agent to use when context is "fork". */
  agent?: string;
  /** Tools allowed without prompting while the skill is active. */
  allowedTools?: string[] | string;
  /** Tools removed from the model while this skill is active (v2.1.152). */
  disallowedTools?: string[] | string;
  /** Controls whether the skill appears in the slash command menu. */
  userInvocable?: boolean;
  /** Blocks programmatic invocation via the Skill tool. */
  disableModelInvocation?: boolean;
  /** Run agent in an isolated git worktree, or a remote CCR sandbox (worktree v2.1.50, remote v2.1.178). */
  isolation?: "worktree" | "remote";
  /**
   * Always run as a background task (v2.1.49). Skills with `context: "fork"` run in the
   * background by default since v2.1.218; set `false` to keep the caller waiting in-line.
   */
  background?: boolean;
  /** Override effort level when this skill is invoked (v2.1.80). */
  effort?: "high" | "low" | "max" | "medium";
  /**
   * What the skill needs from the environment, such as a local tool, VPN, or server. Claude Code shows
   * it to the model when the skill loads, only in sessions started from claude.ai chat
   * (`CLAUDE_CODE_SESSION_ORIGIN=claude_ai_chat`), and ignores a value over its length limit.
   */
  compatibility?: string;
  /** Hook definitions scoped to this skill. */
  hooks?: HooksConfiguration;
  /**
   * Extra frontmatter fields to include verbatim.
   * Use this for advanced or future metadata not covered above.
   */
  frontmatter?: Record<string, unknown>;
  /** Additional files to inject into the skill directory. */
  files?: SkillFile[];
  /**
   * Build-time gate. When `false`, CCC skips emitting this skill bundle.
   * Defaults to `true`. Not written to SKILL.md frontmatter.
   */
  enabled?: boolean;
}

export type SkillDefinitionFactory = (context: Context) => Promise<SkillDefinition> | SkillDefinition;
