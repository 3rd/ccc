import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "bun:test";
import "@/hooks/builtin";
import { getHook } from "@/hooks/hook-generator";
import type { PermissionRequestHookInput } from "@/types/hooks";

let directory: string;
let eventsFile: string;
let previousEventsFile: string | undefined;

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "builtin-recorder-"));
  eventsFile = join(directory, "events.jsonl");
  writeFileSync(eventsFile, "");
  previousEventsFile = process.env.CCC_EVENTS_FILE;
  process.env.CCC_EVENTS_FILE = eventsFile;
});

afterEach(() => {
  if (previousEventsFile === undefined) {
    delete process.env.CCC_EVENTS_FILE;
  } else {
    process.env.CCC_EVENTS_FILE = previousEventsFile;
  }

  rmSync(directory, { recursive: true, force: true });
});

test("records a permission request made by a subagent", async () => {
  const input = {
    session_id: "session-1",
    transcript_path: "/tmp/transcript.jsonl",
    cwd: "/tmp/project",
    permission_mode: "default",
    hook_event_name: "PermissionRequest",
    tool_name: "Bash",
    tool_input: { command: "pwd" },
    agent_id: "agent-1",
    agent_type: "general-purpose",
  } satisfies PermissionRequestHookInput;

  await getHook("hook_PermissionRequest_builtin-recorder")?.(input);

  const recordedEvents: unknown[] = readFileSync(eventsFile, "utf8")
    .split("\n")
    .filter((line) => line.length > 0)
    .map((line) => JSON.parse(line));
  expect(recordedEvents).toEqual([expect.objectContaining({ hook_event_name: "PermissionRequest", input })]);
});
