import { afterEach, beforeEach, expect, test } from "bun:test";
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import type { RecordedEvent } from "@/hooks/event-recorder";
import { findLatestRecordedEvent } from "@/hooks/session-context";
import type { ClaudeHookInput, PostToolUseHookInput, StopHookInput, UserPromptSubmitHookInput } from "@/types/hooks";

const SESSION_ID = "session-1";

const baseInput = {
  session_id: SESSION_ID,
  transcript_path: "/tmp/project/transcript.jsonl",
  cwd: "/tmp/project",
  permission_mode: "default" as const,
};

const promptInput = (prompt: string, sessionId = SESSION_ID): UserPromptSubmitHookInput => ({
  ...baseInput,
  session_id: sessionId,
  hook_event_name: "UserPromptSubmit",
  prompt,
});

const toolResultInput = (toolResponse: string): PostToolUseHookInput => ({
  ...baseInput,
  hook_event_name: "PostToolUse",
  tool_name: "Read",
  tool_input: { file_path: "/tmp/project/notes.txt" },
  tool_response: toolResponse,
  tool_use_id: "tool-1",
});

const stopInput: StopHookInput = { ...baseInput, hook_event_name: "Stop", stop_hook_active: false };

const recordedEvent = (input: ClaudeHookInput): RecordedEvent => ({
  timestamp: "2026-07-06T00:00:00.000Z",
  hook_event_name: input.hook_event_name,
  session_id: input.session_id,
  cwd: input.cwd,
  transcript_path: input.transcript_path,
  input,
});

let directory: string;
let eventsFile: string;
let previousEventsFile: string | undefined;

const writeEvents = (events: readonly object[]) => {
  writeFileSync(eventsFile, events.map((event) => `${JSON.stringify(event)}\n`).join(""));
};

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "session-context-"));
  eventsFile = join(directory, "events.jsonl");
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

test("returns the newest event of the session with a requested name", () => {
  const largeOutput = "x".repeat(200_000);
  writeEvents([
    recordedEvent(promptInput("first request")),
    recordedEvent(toolResultInput(largeOutput)),
    recordedEvent(promptInput("second request")),
    recordedEvent(toolResultInput(largeOutput)),
    recordedEvent(promptInput("another session", "session-2")),
    recordedEvent(stopInput),
  ]);

  expect(findLatestRecordedEvent({ sessionId: SESSION_ID, eventNames: ["UserPromptSubmit"] })).toEqual(
    recordedEvent(promptInput("second request")),
  );
  expect(
    findLatestRecordedEvent({ sessionId: SESSION_ID, eventNames: ["PreToolUse", "PostToolUse"] })?.hook_event_name,
  ).toBe("PostToolUse");
  expect(findLatestRecordedEvent({ sessionId: SESSION_ID, eventNames: ["Notification"] })).toBeUndefined();
});

test("skips a torn record and returns the complete one before it", () => {
  writeEvents([recordedEvent(promptInput("complete request"))]);
  appendFileSync(eventsFile, `${JSON.stringify(recordedEvent(promptInput("torn request"))).slice(0, -20)}\n`);

  expect(findLatestRecordedEvent({ sessionId: SESSION_ID, eventNames: ["UserPromptSubmit"] })).toEqual(
    recordedEvent(promptInput("complete request")),
  );
});

test("finds events whose lines use another key order", () => {
  const event = recordedEvent(promptInput("reordered request"));
  const otherSession = recordedEvent(promptInput("another session", "session-2"));
  writeEvents([
    { input: event.input, transcript_path: event.transcript_path, cwd: event.cwd, session_id: event.session_id, hook_event_name: event.hook_event_name, timestamp: event.timestamp },
    { input: otherSession.input, transcript_path: otherSession.transcript_path, cwd: otherSession.cwd, session_id: otherSession.session_id, hook_event_name: otherSession.hook_event_name, timestamp: otherSession.timestamp },
  ]);

  expect(findLatestRecordedEvent({ sessionId: SESSION_ID, eventNames: ["UserPromptSubmit"] })).toEqual(event);
});

test("returns no event when the events file does not exist", () => {
  expect(findLatestRecordedEvent({ sessionId: SESSION_ID, eventNames: ["UserPromptSubmit"] })).toBeUndefined();
});
