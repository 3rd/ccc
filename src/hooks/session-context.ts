import * as fs from "fs";
import { eventRecorder, type RecordedEvent } from "@/hooks/event-recorder";
import type { HookEventName } from "@/types/hooks";

export interface SessionContext {
  id: string;
  events: readonly RecordedEvent[];
}

const extractSessionId = (events: readonly RecordedEvent[]) => {
  const sessionStart = events.find((e) => e.hook_event_name === "SessionStart");
  return sessionStart?.session_id || null;
};

const loadEventsFromDisk = (): RecordedEvent[] => {
  const eventsFile = process.env.CCC_EVENTS_FILE;
  if (!eventsFile) return [];

  try {
    if (!fs.existsSync(eventsFile)) return [];

    const content = fs.readFileSync(eventsFile, "utf8");
    const lines = content.split("\n").filter((line) => line.trim());
    return lines.map((line) => JSON.parse(line));
  } catch {
    return [];
  }
};

export const getSessionContext = (): SessionContext => {
  let events = eventRecorder.events;
  if (events.length === 0 && process.env.CCC_EVENTS_FILE) {
    events = loadEventsFromDisk();
  }

  const sessionId = extractSessionId(events) || "unknown";

  return {
    id: sessionId,
    events,
  };
};

interface RecordedEventQuery {
  sessionId: string;
  eventNames: readonly HookEventName[];
}

const NEWLINE_BYTE = 0x0a;
const SCAN_CHUNK_BYTES = 64 * 1024;
const EVENT_HEAD_BYTES = 512;
const EVENT_HEAD_PATTERN = /^\{"timestamp":"[^"\\]*","hook_event_name":"([^"\\]*)","session_id":"([^"\\]*)"/;

const readBytes = (fd: number, start: number, length: number) => {
  const bytes = Buffer.allocUnsafe(length);
  const bytesRead = fs.readSync(fd, bytes, 0, length, start);

  return bytes.subarray(0, bytesRead);
};

function* readLineRangesNewestFirst(fd: number, size: number) {
  let lineEnd: number | undefined;
  let position = size;

  while (position > 0) {
    const length = Math.min(SCAN_CHUNK_BYTES, position);
    position -= length;
    const chunk = readBytes(fd, position, length);
    let searchFrom = chunk.length - 1;

    while (searchFrom >= 0) {
      const index = chunk.lastIndexOf(NEWLINE_BYTE, searchFrom);
      if (index < 0) break;

      if (lineEnd !== undefined) {
        yield { start: position + index + 1, end: lineEnd };
      }

      lineEnd = position + index;
      searchFrom = index - 1;
    }
  }

  if (lineEnd === undefined) return;

  yield { start: 0, end: lineEnd };
}

const isRecordedEvent = (value: unknown): value is RecordedEvent => {
  return (
    typeof value === "object" &&
    value !== null &&
    "hook_event_name" in value &&
    typeof value.hook_event_name === "string" &&
    "session_id" in value &&
    typeof value.session_id === "string" &&
    "timestamp" in value &&
    typeof value.timestamp === "string" &&
    "input" in value &&
    typeof value.input === "object" &&
    value.input !== null
  );
};

const parseRecordedEvent = (line: string) => {
  let parsed: unknown;

  try {
    parsed = JSON.parse(line);
  } catch {
    return undefined;
  }

  if (!isRecordedEvent(parsed)) return undefined;

  return parsed;
};

const findLatestEventOnDisk = (eventsFile: string, sessionId: string, eventNames: ReadonlySet<string>) => {
  let fd: number | undefined;

  try {
    fd = fs.openSync(eventsFile, "r");

    for (const range of readLineRangesNewestFirst(fd, fs.fstatSync(fd).size)) {
      if (range.start === range.end) continue;

      const headLength = Math.min(EVENT_HEAD_BYTES, range.end - range.start);
      const head = EVENT_HEAD_PATTERN.exec(readBytes(fd, range.start, headLength).toString("utf8"));
      const isOtherEvent = head !== null && !(head[2] === sessionId && head[1] !== undefined && eventNames.has(head[1]));
      if (isOtherEvent) continue;

      const event = parseRecordedEvent(readBytes(fd, range.start, range.end - range.start).toString("utf8"));
      const matchesQuery = event?.session_id === sessionId && eventNames.has(event.hook_event_name);
      if (matchesQuery) return event;
    }

    return undefined;
  } catch {
    return undefined;
  } finally {
    if (fd !== undefined) {
      fs.closeSync(fd);
    }
  }
};

export const findLatestRecordedEvent = ({ sessionId, eventNames }: RecordedEventQuery) => {
  const names = new Set<string>(eventNames);

  const recorded = eventRecorder.events;
  if (recorded.length > 0) {
    return recorded.findLast((event) => event.session_id === sessionId && names.has(event.hook_event_name));
  }

  const eventsFile = process.env.CCC_EVENTS_FILE;
  if (!eventsFile) return undefined;

  return findLatestEventOnDisk(eventsFile, sessionId, names);
};
