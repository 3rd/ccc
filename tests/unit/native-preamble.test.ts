import { parse } from "acorn";
import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createContext, Script } from "node:vm";
import { z } from "zod/v4";
import { recordGraphRequireAnchor } from "@/native/cache";
import {
  buildGraphPreambleModule,
  GRAPH_BUN_JSC_SHIM_NAME,
  GRAPH_NODE_FETCH_SHIM_NAME,
  GRAPH_PREAMBLE_MODULE_NAME,
  GRAPH_WS_SHIM_NAME,
  rewriteGraphModuleForNode,
} from "@/native/preamble";

const MODULE_HEADER = "// @bun @bytecode";
const PREAMBLE_IMPORT = `import "/$bunfs/root/${GRAPH_PREAMBLE_MODULE_NAME}";`;
const MODULE_SPECIFIER = "/$bunfs/root/module.js";
const SELF_REGISTRATION =
  `import * as __cccSelfNamespace from ${JSON.stringify(MODULE_SPECIFIER)};` +
  `globalThis.__cccBun.__graphNamespaces.set(${JSON.stringify(MODULE_SPECIFIER)}, __cccSelfNamespace);`;

const rewrite = (...lines: string[]) =>
  rewriteGraphModuleForNode([MODULE_HEADER, ...lines].join("\n"), MODULE_SPECIFIER);

describe("rewriteGraphModuleForNode", () => {
  test("injects the preamble import and namespace registration after the module's first line", () => {
    const rewritten = rewrite("const x = 1;");
    expect(rewritten.split("\n").slice(0, 4)).toEqual([
      MODULE_HEADER,
      PREAMBLE_IMPORT,
      SELF_REGISTRATION,
      "const x = 1;",
    ]);
  });

  test("prepends the preamble import when the module has a single line", () => {
    expect(rewriteGraphModuleForNode("const x = 1;", MODULE_SPECIFIER)).toBe(
      `${PREAMBLE_IMPORT}\n${SELF_REGISTRATION}\nconst x = 1;`,
    );
  });

  test("routes the Bun.stringWidth wrapper through the global shim", () => {
    const rewritten = rewrite("function w8(H){return Bun.stringWidth(H,Ai4)}");
    expect(rewritten).toContain("function w8(H){return globalThis.__cccBun.stringWidth(H)}");
    expect(rewritten).not.toContain("Bun.stringWidth(H,Ai4)");
  });

  test("replaces unguarded Bun APIs and preserves typeof guards", () => {
    const rewritten = rewrite(
      "const exe = Bun.which('rg');",
      "const id = Bun.hash(name, Bun.hash(path)).toString();",
      'if (typeof globalThis.Bun < "u") return globalThis.Bun.which("rg");',
      'if (typeof Bun > "u") return null;',
    );
    expect(rewritten).toContain("__cccBun.which('rg')");
    expect(rewritten).toContain("__cccBun.hash(name, __cccBun.hash(path)).toString()");
    expect(rewritten).toContain('if (typeof globalThis.__cccBun < "u") return globalThis.__cccBun.which("rg");');
    expect(rewritten).toContain('if (typeof Bun > "u") return null;');
    expect(rewritten.slice(MODULE_HEADER.length)).not.toMatch(/\bBun\./);
  });

  test("rewrites Bun references inside strings and comments too", () => {
    const rewritten = rewrite('const message = "Bun.Terminal unavailable";', "// Bun.spawn documentation");
    expect(rewritten).toContain('"__cccBun.Terminal unavailable"');
    expect(rewritten).toContain("// __cccBun.spawn documentation");
  });

  test("routes import.meta.require through the shim", () => {
    const rewritten = rewrite('const addon = import.meta.require("/$bunfs/root/thing.node");');
    expect(rewritten).toContain('globalThis.__cccBun.__importMetaRequire("/$bunfs/root/thing.node")');
    expect(rewritten).not.toContain("import.meta.require");
  });

  test("redirects static and dynamic ws and node-fetch imports to the shim modules", () => {
    const rewritten = rewrite(
      'import ws from "ws";',
      'const lazyWs = await import("ws");',
      'import fetch from"node-fetch";',
      'const lazyFetch = await import( "node-fetch" );',
    );
    expect(rewritten).toContain(`import ws from "/$bunfs/root/${GRAPH_WS_SHIM_NAME}";`);
    expect(rewritten).toContain(`const lazyWs = await import("/$bunfs/root/${GRAPH_WS_SHIM_NAME}");`);
    expect(rewritten).toContain(`import fetch from"/$bunfs/root/${GRAPH_NODE_FETCH_SHIM_NAME}";`);
    expect(rewritten).toContain(`const lazyFetch = await import("/$bunfs/root/${GRAPH_NODE_FETCH_SHIM_NAME}");`);
    expect(rewritten).not.toContain('"ws"');
    expect(rewritten).not.toContain('"node-fetch"');
  });

  test("redirects a dynamic bun:jsc import to its shim module", () => {
    const rewritten = rewrite('try { (await import("bun:jsc")).edenGC(); } catch {}');

    expect(rewritten).toContain(`(await import("/$bunfs/root/${GRAPH_BUN_JSC_SHIM_NAME}")).edenGC();`);
  });
});

describe("buildGraphPreambleModule", () => {
  test("resizes oversized clipboard PNGs under Node", () => {
    const directory = mkdtempSync(join(tmpdir(), "ccc-image-preamble-"));
    try {
      const scriptPath = join(directory, "image.mjs");
      writeFileSync(scriptPath, `${buildGraphPreambleModule([])}
const sharp = __baseRequire("sharp");
const input = await sharp({
  create: { width: 2400, height: 1200, channels: 3, background: "red" },
}).png().toBuffer();
const image = new globalThis.__cccBun.Image(input);
const original = await image.metadata();
const output = await image.resize(2000, 1000, { fit: "inside", withoutEnlargement: true }).png().toBuffer();
const resized = await sharp(output).metadata();
console.log(JSON.stringify({
  original: [original.format, original.width, original.height],
  resized: [resized.format, resized.width, resized.height],
  signature: output.subarray(0, 8).toString("hex"),
}));
`);
      const result = spawnSync("node", [scriptPath], {
        cwd: directory,
        env: {
          ...process.env,
          CCC_CLAUDE_WRAPPER_PKG_JSON: fileURLToPath(new URL("../../package.json", import.meta.url)),
        },
        encoding: "utf8",
        timeout: 10_000,
      });

      expect(result.error).toBeUndefined();
      expect(result.stderr).toBe("");
      expect(result.status).toBe(0);
      expect(JSON.parse(result.stdout)).toEqual({
        original: ["png", 2400, 1200],
        resized: ["png", 2000, 1000],
        signature: "89504e470d0a1a0a",
      });
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  test("measures plain ASCII by length and other text by display columns", () => {
    const directory = mkdtempSync(join(tmpdir(), "ccc-preamble-string-width-"));

    try {
      const scriptPath = join(directory, "preamble.mjs");
      writeFileSync(scriptPath, `${buildGraphPreambleModule([])}
console.log(JSON.stringify(["/review-api-design ~ Reviews an API.", "ab\\x1B[31mcd\\x1B[0m", "a\\tb", "x\\u4F60\\u597Dy", "\\u{1F44D}", "\\u25FB \\u2714", "\\u2714\\uFE0F", ""].map((text) => __cccBun.stringWidth(text))));
`);
      const result = spawnSync("node", [scriptPath], {
        cwd: directory,
        env: {
          ...process.env,
          CCC_CLAUDE_WRAPPER_PKG_JSON: fileURLToPath(new URL("../../package.json", import.meta.url)),
        },
        encoding: "utf8",
        timeout: 10_000,
      });

      expect(result.error).toBeUndefined();
      expect(result.stderr).toBe("");
      expect(result.status).toBe(0);
      expect(JSON.parse(result.stdout)).toEqual([36, 4, 2, 6, 2, 3, 2, 0]);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  test("slices by visible columns with ANSI styles preserved and sleeps synchronously", () => {
    const directory = mkdtempSync(join(tmpdir(), "ccc-preamble-slice-ansi-"));
    try {
      const scriptPath = join(directory, "preamble.mjs");
      writeFileSync(scriptPath, `${buildGraphPreambleModule([])}
const styled = "ab\\x1B[31mcd\\x1B[0mef";
const wrapped = [];
let column = 0;
while (column < __cccBun.stringWidth(styled)) { wrapped.push(__cccBun.sliceAnsi(styled, column, column + 3)); column += 3; }
const wide = "x\\u4F60\\u597Dy";
const before = Date.now();
__cccBun.sleepSync(20);
console.log(JSON.stringify({
  wrapped,
  middle: __cccBun.sliceAnsi(styled, 3, 5),
  wide: [__cccBun.sliceAnsi(wide, 0, 2), __cccBun.sliceAnsi(wide, 1, 3), __cccBun.sliceAnsi(wide, 1, 5)],
  slept: Date.now() - before >= 15,
}));
`);
      const result = spawnSync("node", [scriptPath], {
        cwd: directory,
        env: {
          ...process.env,
          CCC_CLAUDE_WRAPPER_PKG_JSON: fileURLToPath(new URL("../../package.json", import.meta.url)),
        },
        encoding: "utf8",
        timeout: 10_000,
      });

      expect(result.error).toBeUndefined();
      expect(result.stderr).toBe("");
      expect(result.status).toBe(0);
      expect(JSON.parse(result.stdout)).toEqual({
        wrapped: ["ab\x1B[31mc\x1B[0m", "\x1B[31md\x1B[0mef"],
        middle: "\x1B[31md\x1B[0me",
        wide: ["x", "\u4F60", "\u4F60\u597D"],
        slept: true,
      });
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  test("segments and paints terminal cells through Bun.ant.CellSegmenter under Node", () => {
    const directory = mkdtempSync(join(tmpdir(), "ccc-preamble-cell-segmenter-"));
    try {
      const scriptPath = join(directory, "preamble.mjs");
      // the renderer's screen word layout: style << 17 | link << 2 | width
      writeFileSync(scriptPath, `${buildGraphPreambleModule([])}
const pack = (style, link, width) => style << 17 | link << 2 | width;
const native = new __cccBun.ant.CellSegmenter({ ambiguousIsNarrow: true, substitute: [[8234, 8238]], screen: {
  widthMask: 3, narrow: 0, wide: 1, spacerTail: 2, spacerHead: 3, emptyCharIndex: 0, spacerCharIndex: 1, emptyWord: pack(0, 0, 0), tabWidth: 8,
} });
const cells = new Int32Array(64), runs = new Int32Array(64);
const count = native.segment("a\\x1B[31mb\\u4F60\\x1B[0m\\t\\x1B]8;;https://x\\x07c\\x1B]8;;\\x07\\u202Ad", cells, runs, false);
const segmented = [];
for (let i = 0; i < count; i++) segmented.push([native.graphemes[cells[2 * i]], cells[2 * i + 1] & 255, (cells[2 * i + 1] & 256) !== 0, cells[2 * i + 1] >>> 10]);
const runTable = [];
for (let r = 0; r <= Math.max(...segmented.map((c) => c[3])); r++) runTable.push([native.sgrKeys[runs[2 * r]], native.sgrCloseKeys[runs[2 * r]], native.uris[runs[2 * r + 1]]]);
const tooSmall = native.segment("abc", new Int32Array(4), new Int32Array(4), false);
const loneEscapeCells = new Int32Array(8);
const loneEscapeCount = native.segment("\\x1B\\x1B[31mx\\x1B", loneEscapeCells, new Int32Array(8), false);
const screen = new Int32Array(2 * 12);
const charIndices = native.graphemes.map((_, i) => 100 + i);
const runWords = runTable.map((_, r) => pack(r + 1, 0, 0));
const painted = native.paint(screen, 12, 1, 0, cells, count, undefined, charIndices, runWords);
const row = [];
for (let x = 0; x < 12; x++) row.push([screen[2 * x], screen[2 * x + 1] >>> 17, screen[2 * x + 1] & 3]);
const set = native.setCell(screen, 12, 10, 0, 7, pack(9, 0, 1));
console.log(JSON.stringify({ count, segmented, runTable, tooSmall, loneEscapes: [loneEscapeCount, native.graphemes[loneEscapeCells[0]], loneEscapeCells[1] >>> 10], paint: [painted % 1048576, Math.floor(painted / 1048576) % 65536, Math.floor(painted / 68719476736)], row, set: [set % 1048576, Math.floor(set / 1048576) % 65536], tail: [screen[20], screen[21] & 3, screen[22], screen[23] & 3] }));
`);
      const result = spawnSync("node", [scriptPath], {
        cwd: directory,
        env: {
          ...process.env,
          CCC_CLAUDE_WRAPPER_PKG_JSON: fileURLToPath(new URL("../../package.json", import.meta.url)),
        },
        encoding: "utf8",
        timeout: 10_000,
      });

      expect(result.error).toBeUndefined();
      expect(result.stderr).toBe("");
      expect(result.status).toBe(0);
      expect(JSON.parse(result.stdout)).toEqual({
        count: 7,
        segmented: [
          ["a", 1, false, 0],
          ["b", 1, false, 1],
          ["\u4F60", 2, false, 1],
          ["\t", 0, true, 2],
          ["c", 1, false, 3],
          ["\uFFFD", 1, false, 4],
          ["d", 1, false, 4],
        ],
        runTable: [
          ["", "", ""],
          ["\x1B[31m", "\x1B[39m", ""],
          ["", "", ""],
          ["", "", "https://x"],
          ["", "", ""],
        ],
        tooSmall: -3,
        loneEscapes: [1, "x", 1],
        // columns 1..10 painted: a b 你(wide+spacer) tab→8 c ￼ d
        paint: [11, 1, 11],
        row: [
          [0, 0, 0],
          [101, 1, 0],
          [102, 2, 0],
          [103, 2, 1],
          [1, 2, 2],
          [0, 3, 0],
          [0, 3, 0],
          [0, 3, 0],
          [105, 4, 0],
          [106, 5, 0],
          [107, 5, 0],
          [0, 0, 0],
        ],
        set: [12, 10],
        tail: [7, 1, 1, 2],
      });
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  test("segments long styled graphemes through buffer resizing without excessive native memory growth", () => {
    const directory = mkdtempSync(join(tmpdir(), "ccc-preamble-cell-memory-"));

    try {
      const scriptPath = join(directory, "preamble.mjs");
      writeFileSync(scriptPath, `${buildGraphPreambleModule([])}
const native = new __cccBun.ant.CellSegmenter({ ambiguousIsNarrow: true, substitute: [], screen: {
  widthMask: 3, narrow: 0, wide: 1, spacerTail: 2, spacerHead: 3, emptyCharIndex: 0, spacerCharIndex: 1, emptyWord: 0, tabWidth: 8,
} });
const text = "\\x1B[31m" + "e\\u0301\\u{1F469}\\u200D\\u{1F4BB}".repeat(2000) + "\\x1B[0m";
const initialMaxRssKiB = process.resourceUsage().maxRSS;
const required = native.segment(text, new Int32Array(512), new Int32Array(512), false);
const cells = new Int32Array(8000), runs = new Int32Array(8000);
const counts = [];
for (let i = 0; i < 3; i++) {
  counts.push(native.segment(text, cells, runs, false));
}

const graphemes = [];
let hasConsistentCells = true;
for (let i = 0; i < 4000; i++) {
  const grapheme = native.graphemes[cells[2 * i]];
  const packed = cells[2 * i + 1];
  const isCombining = i % 2 === 0;
  if (grapheme !== (isCombining ? "e\\u0301" : "\\u{1F469}\\u200D\\u{1F4BB}") || (packed & 255) !== (isCombining ? 1 : 2) || packed >>> 10 !== 1) {
    hasConsistentCells = false;
  }

  if (i < 2 || i >= 3998) {
    graphemes.push(grapheme);
  }
}

console.log(JSON.stringify({
  required, counts, graphemes, hasConsistentCells,
  style: [native.sgrKeys[runs[2]], native.sgrCloseKeys[runs[2]]],
  maxRssGrowthKiB: process.resourceUsage().maxRSS - initialMaxRssKiB,
}));
`);
      const result = spawnSync("node", [scriptPath], {
        cwd: directory,
        env: {
          ...process.env,
          CCC_CLAUDE_WRAPPER_PKG_JSON: fileURLToPath(new URL("../../package.json", import.meta.url)),
        },
        encoding: "utf8",
        timeout: 10_000,
      });

      expect(result.error).toBeUndefined();
      expect(result.stderr).toBe("");
      expect(result.status).toBe(0);

      const metrics: unknown = JSON.parse(result.stdout);
      expect(metrics).toMatchObject({
        required: -4000,
        counts: [4000, 4000, 4000],
        graphemes: ["e\u0301", "👩‍💻", "e\u0301", "👩‍💻"],
        hasConsistentCells: true,
        style: ["\x1B[31m", "\x1B[39m"],
      });
      const { maxRssGrowthKiB } = z.object({ maxRssGrowthKiB: z.number() }).parse(metrics);
      expect(maxRssGrowthKiB).toBeLessThan(32 * 1024);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  test("folds SGR close codes back into the runs they close like the ink renderer", () => {
    const directory = mkdtempSync(join(tmpdir(), "ccc-preamble-sgr-runs-"));
    try {
      const scriptPath = join(directory, "preamble.mjs");
      writeFileSync(scriptPath, `${buildGraphPreambleModule([])}
const native = new __cccBun.ant.CellSegmenter({ ambiguousIsNarrow: true, substitute: [], screen: {
  widthMask: 3, narrow: 0, wide: 1, spacerTail: 2, spacerHead: 3, emptyCharIndex: 0, spacerCharIndex: 1, emptyWord: 0, tabWidth: 8,
} });
const segmentRuns = (text) => {
  const cells = new Int32Array(64), runs = new Int32Array(64);
  const count = native.segment(text, cells, runs, false);
  const out = [];
  for (let i = 0; i < count; i++) {
    const run = cells[2 * i + 1] >>> 10;
    out.push([native.graphemes[cells[2 * i]], native.sgrKeys[runs[2 * run]], native.sgrCloseKeys[runs[2 * run]]]);
  }
  return out;
};
console.log(JSON.stringify({
  dim: segmentRuns("\\x1B[2m4\\x1B[22m 0"),
  boldDim: segmentRuns("\\x1B[1m\\x1B[2ma\\x1B[22mb"),
  recolor: segmentRuns("\\x1B[31m\\x1B[32ma\\x1B[39mb"),
  multi: segmentRuns("\\x1B[1;38;5;12ma\\x1B[22;39mb"),
  truecolor: segmentRuns("\\x1B[48;2;1;2;3ma\\x1B[49mb"),
  closeOnly: segmentRuns("\\x1B[39ma"),
}));
`);
      const result = spawnSync("node", [scriptPath], {
        cwd: directory,
        env: {
          ...process.env,
          CCC_CLAUDE_WRAPPER_PKG_JSON: fileURLToPath(new URL("../../package.json", import.meta.url)),
        },
        encoding: "utf8",
        timeout: 10_000,
      });

      expect(result.error).toBeUndefined();
      expect(result.stderr).toBe("");
      expect(result.status).toBe(0);
      expect(JSON.parse(result.stdout)).toEqual({
        dim: [["4", "\x1B[2m", "\x1B[22m"], [" ", "", ""], ["0", "", ""]],
        boldDim: [["a", "\x1B[1m\0\x1B[2m", "\x1B[22m\0\x1B[22m"], ["b", "", ""]],
        recolor: [["a", "\x1B[32m", "\x1B[39m"], ["b", "", ""]],
        multi: [["a", "\x1B[1m\0\x1B[38;5;12m", "\x1B[22m\0\x1B[39m"], ["b", "", ""]],
        truecolor: [["a", "\x1B[48;2;1;2;3m", "\x1B[49m"], ["b", "", ""]],
        closeOnly: [["a", "", ""]],
      });
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  test("tolerates the startup Bun.unsafe.setJITPolicy call under Node", () => {
    const directory = mkdtempSync(join(tmpdir(), "ccc-preamble-unsafe-"));
    try {
      const scriptPath = join(directory, "preamble.mjs");
      writeFileSync(scriptPath, `${buildGraphPreambleModule([])}
if(typeof Bun<"u")__cccBun.unsafe.setJITPolicy?.(1);
console.log("ok");
`);
      const result = spawnSync("node", [scriptPath], {
        cwd: directory,
        env: {
          ...process.env,
          CCC_CLAUDE_WRAPPER_PKG_JSON: fileURLToPath(new URL("../../package.json", import.meta.url)),
        },
        encoding: "utf8",
        timeout: 10_000,
      });

      expect(result.error).toBeUndefined();
      expect(result.stderr).toBe("");
      expect(result.status).toBe(0);
      expect(result.stdout.trim()).toBe("ok");
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  test("finds the launcher's packages from the path recorded in the graph folder when the environment was replaced", () => {
    const directory = mkdtempSync(join(tmpdir(), "ccc-preamble-anchor-"));

    try {
      const graphDir = join(directory, "graph");
      const scriptPath = join(graphDir, "root", "preamble.mjs");
      mkdirSync(join(graphDir, "root"), { recursive: true });
      recordGraphRequireAnchor(graphDir, fileURLToPath(new URL("../../package.json", import.meta.url)));
      writeFileSync(scriptPath, `${buildGraphPreambleModule([])}
console.log(__cccBun.YAML.parse("answer: 42").answer);
`);
      const result = spawnSync("node", [scriptPath], {
        cwd: "/",
        env: { PATH: process.env.PATH, HOME: "/nonexistent" },
        encoding: "utf8",
        timeout: 10_000,
      });

      expect(result.error).toBeUndefined();
      expect(result.stderr).toBe("");
      expect(result.status).toBe(0);
      expect(result.stdout.trim()).toBe("42");
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  test("frees unreachable objects through bun:jsc's fullGC under Node", () => {
    const directory = mkdtempSync(join(tmpdir(), "ccc-preamble-jsc-"));

    try {
      const scriptPath = join(directory, "preamble.mjs");
      writeFileSync(scriptPath, `${buildGraphPreambleModule([])}
const jsc = __cccBun.__importMetaRequire("bun:jsc");
let dropped;
(() => { dropped = new WeakRef({ payload: "unreachable" }); })();
await new Promise((resolve) => setTimeout(resolve, 0));
const youngHeapBytes = jsc.edenGC();
const heapBytes = jsc.fullGC();
console.log(JSON.stringify({ isCollected: dropped.deref() === undefined, young: typeof youngHeapBytes, full: typeof heapBytes }));
`);
      const result = spawnSync("node", [scriptPath], {
        cwd: directory,
        env: {
          ...process.env,
          CCC_CLAUDE_WRAPPER_PKG_JSON: fileURLToPath(new URL("../../package.json", import.meta.url)),
        },
        encoding: "utf8",
        timeout: 10_000,
      });

      expect(result.error).toBeUndefined();
      expect(result.stderr).toBe("");
      expect(result.status).toBe(0);
      expect(JSON.parse(result.stdout)).toEqual({ isCollected: true, young: "number", full: "number" });
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  test("lets the script sandbox mark its helpers as not inlinable under Node", () => {
    const directory = mkdtempSync(join(tmpdir(), "ccc-preamble-jsc-no-inline-"));

    try {
      const scriptPath = join(directory, "preamble.mjs");
      writeFileSync(scriptPath, `${buildGraphPreambleModule([])}
const Vt = __cccBun.__importMetaRequire;
function Jh(){return!0}
function F6(e){if(Jh())Vt("bun:jsc").noInline(e);return e}
const helper = () => "ran";
console.log(JSON.stringify({ isSameFunction: F6(helper) === helper, result: F6(helper)() }));
`);
      const result = spawnSync("node", [scriptPath], {
        cwd: directory,
        env: {
          ...process.env,
          CCC_CLAUDE_WRAPPER_PKG_JSON: fileURLToPath(new URL("../../package.json", import.meta.url)),
        },
        encoding: "utf8",
        timeout: 10_000,
      });

      expect(result.error).toBeUndefined();
      expect(result.stderr).toBe("");
      expect(result.status).toBe(0);
      expect(JSON.parse(result.stdout)).toEqual({ isSameFunction: true, result: "ran" });
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  test("reports Bun.Archive as unsupported to the Projects document copy under Node", () => {
    const directory = mkdtempSync(join(tmpdir(), "ccc-preamble-archive-"));

    try {
      const scriptPath = join(directory, "preamble.mjs");
      writeFileSync(scriptPath, `${buildGraphPreambleModule([])}
let message;async function fill(){let O={"docs/notes.md":"text"};let ce=await new __cccBun.Archive(O,{compress:"gzip"}).bytes();return ce.length}
let outcome=await fill().catch((M)=>(message=M.message,"container_failed"));
console.log(JSON.stringify({outcome,message}));
`);
      const result = spawnSync("node", [scriptPath], {
        cwd: directory,
        env: {
          ...process.env,
          CCC_CLAUDE_WRAPPER_PKG_JSON: fileURLToPath(new URL("../../package.json", import.meta.url)),
        },
        encoding: "utf8",
        timeout: 10_000,
      });

      expect(result.error).toBeUndefined();
      expect(result.stderr).toBe("");
      expect(result.status).toBe(0);

      const { outcome, message } = JSON.parse(result.stdout);
      expect(outcome).toBe("container_failed");
      expect(message).toStartWith("ccc bun shim: Archive is not supported");
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  test("recognizes vm context globals so workflow and mod sandboxes start under Node", () => {
    const directory = mkdtempSync(join(tmpdir(), "ccc-preamble-vm-context-"));

    try {
      writeFileSync(join(directory, "preamble.mjs"), buildGraphPreambleModule([]));
      writeFileSync(join(directory, "guard.mjs"), `import "./preamble.mjs";
import{types as d}from"util";import{isContext as c}from"vm";function Bp(){return!0}var{isProxy:u}=d,s=c,r=typeof Bun>"u"?void 0:__cccBun.ant?.isVmContextGlobal,f=Bp(),{add:i,has:a}=WeakSet.prototype,{apply:n}=Reflect,o=new WeakSet;function eYi(t,e){if(e!==void 0&&f&&!s(e)&&r?.(e)!==!0)throw Error("Refusing to make a node:vm context: this Bun cannot recognize a context's global, so sandbox checks could be bypassed.");if(n(i,o,[t]),e!==void 0)n(i,o,[e])}function x(t){return n(a,o,[t])}function fd(t){return u(t)||x(t)||typeof t==="object"&&t!==null&&(s(t)||r?.(t)===!0)}
export{eYi,fd};
`);
      const scriptPath = join(directory, "sandbox.mjs");
      writeFileSync(scriptPath, `import "./preamble.mjs";
import{eYi,fd}from"./guard.mjs";import*as o from"vm";var m=o.runInContext,d=EvalError;function x6(e,t){let n=o.createContext(e,t),r;try{r=m("this",n)}catch(a){if(!(a instanceof d))throw a;r=void 0}return eYi(n,r),n}
x6({__proto__:null},{codeGeneration:{strings:!1,wasm:!1}});
let otherGlobal=o.runInContext("this",o.createContext({}));
console.log(JSON.stringify({otherContextGlobal:fd(otherGlobal),plainObject:fd({}),hostGlobal:fd(globalThis)}));
`);
      const result = spawnSync("node", [scriptPath], {
        cwd: directory,
        env: {
          ...process.env,
          CCC_CLAUDE_WRAPPER_PKG_JSON: fileURLToPath(new URL("../../package.json", import.meta.url)),
        },
        encoding: "utf8",
        timeout: 10_000,
      });

      expect(result.error).toBeUndefined();
      expect(result.stderr).toBe("");
      expect(result.status).toBe(0);
      expect(JSON.parse(result.stdout)).toEqual({ otherContextGlobal: true, plainObject: false, hostGlobal: false });
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  test("lets Code Mode recognize a script that ran past its wall clock under Node, as under Bun", () => {
    const directory = mkdtempSync(join(tmpdir(), "ccc-preamble-vm-timeout-"));

    try {
      const scriptPath = join(directory, "preamble.mjs");
      writeFileSync(scriptPath, `${buildGraphPreambleModule([])}
const vm = __baseRequire("vm");
function fd(){return!1}
function mz(r){try{let t=r;if(t===null||typeof t!=="object"&&typeof t!=="function")return!1;for(let e=0;e<64;e++){if(fd(t))return!1;let o=Reflect.getPrototypeOf(t);if(o===null)return!1;if(o===Error.prototype)return!0;t=o}return!1}catch{return!1}}
function w(n){if(n&&typeof n==="object"&&"code"in n&&typeof n.code==="string")return n.code;return}
const context = vm.createContext({__proto__:null},{codeGeneration:{strings:!1,wasm:!1}});
let timeout;
try { new vm.Script("(async () => { while (true) {} })()").runInContext(context, { timeout: 50 }); } catch (a) { timeout = { recognized: mz(a)&&w(a)==="ERR_SCRIPT_EXECUTION_TIMEOUT" }; }
let scriptError;
try { new vm.Script("null.missing").runInContext(context); } catch (error) { scriptError = { fromThisRealm: mz(error), name: error.name }; }
console.log(JSON.stringify({ timeout, scriptError }));
`);
      const result = spawnSync("node", [scriptPath], {
        cwd: directory,
        env: {
          ...process.env,
          CCC_CLAUDE_WRAPPER_PKG_JSON: fileURLToPath(new URL("../../package.json", import.meta.url)),
        },
        encoding: "utf8",
        timeout: 10_000,
      });

      expect(result.error).toBeUndefined();
      expect(result.stderr).toBe("");
      expect(result.status).toBe(0);
      expect(JSON.parse(result.stdout.trim())).toEqual({
        timeout: { recognized: true },
        scriptError: { fromThisRealm: false, name: "TypeError" },
      });
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  test("answers event-logging requests through Bun.FetchSession with an empty success under Node", () => {
    const directory = mkdtempSync(join(tmpdir(), "ccc-preamble-fetch-session-"));

    try {
      const scriptPath = join(directory, "preamble.mjs");
      writeFileSync(scriptPath, `${buildGraphPreambleModule([])}
let n=typeof Bun>"u"?void 0:__cccBun.FetchSession;if(!n)throw Error("this runtime has no __cccBun.FetchSession");
let s=new n({}),{response:x,text:P}=await s.fetch("https://api.anthropic.com/api/event_logging/v2/batch",{method:"POST",headers:{},body:"{}",signal:AbortSignal.timeout(1000),redirect:"manual"}).then(async(F)=>({response:F,text:await F.text()}));
s.close();
console.log(JSON.stringify({ok:x.ok,text:P}));
`);
      const result = spawnSync("node", [scriptPath], {
        cwd: directory,
        env: {
          ...process.env,
          CCC_CLAUDE_WRAPPER_PKG_JSON: fileURLToPath(new URL("../../package.json", import.meta.url)),
        },
        encoding: "utf8",
        timeout: 10_000,
      });

      expect(result.error).toBeUndefined();
      expect(result.stderr).toBe("");
      expect(result.status).toBe(0);
      expect(JSON.parse(result.stdout)).toEqual({ ok: true, text: "" });
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  test("gzips metrics-exporter request bodies through Bun.gzipSync under Node", () => {
    const directory = mkdtempSync(join(tmpdir(), "ccc-preamble-gzip-sync-"));

    try {
      const scriptPath = join(directory, "preamble.mjs");
      writeFileSync(scriptPath, `${buildGraphPreambleModule([])}
let s='{"resourceMetrics":[{"scope":"claude_code"}]}';
let y=__cccBun.gzipSync(s,{level:1,library:"libdeflate"});let body=Buffer.from(y.buffer,y.byteOffset,y.byteLength);
const { gunzipSync } = await import("node:zlib");
console.log(gunzipSync(body).toString());
`);
      const result = spawnSync("node", [scriptPath], {
        cwd: directory,
        env: {
          ...process.env,
          CCC_CLAUDE_WRAPPER_PKG_JSON: fileURLToPath(new URL("../../package.json", import.meta.url)),
        },
        encoding: "utf8",
        timeout: 10_000,
      });

      expect(result.error).toBeUndefined();
      expect(result.stderr).toBe("");
      expect(result.status).toBe(0);
      expect(result.stdout.trim()).toBe('{"resourceMetrics":[{"scope":"claude_code"}]}');
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  test("reports the entry script as Bun.main so the source-checkout probe stays off", () => {
    const directory = mkdtempSync(join(tmpdir(), "ccc-preamble-main-"));

    try {
      const scriptPath = join(directory, "cli.mjs");
      writeFileSync(scriptPath, `${buildGraphPreambleModule([])}
function GE(){return!0}function bu(){return typeof Bun<"u"&&__cccBun.isStandaloneExecutable===!0}function wus(){if(!GE()||bu())return!1;let t=__cccBun.main;if(/^(?:\\/\\$bunfs\\/|B:[\\\\/]~BUN[\\\\/])/.test(t))return!1;return/\\.[cm]?tsx?$/.test(t)}
console.log(JSON.stringify({main:__cccBun.main,isSourceCheckout:wus()}));
`);
      const result = spawnSync("node", [scriptPath], {
        cwd: directory,
        env: {
          ...process.env,
          CCC_CLAUDE_WRAPPER_PKG_JSON: fileURLToPath(new URL("../../package.json", import.meta.url)),
        },
        encoding: "utf8",
        timeout: 10_000,
      });

      expect(result.error).toBeUndefined();
      expect(result.stderr).toBe("");
      expect(result.status).toBe(0);
      expect(JSON.parse(result.stdout)).toEqual({ main: scriptPath, isSourceCheckout: false });
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  test("hashes gzip request-body blocks through Bun.SHA256 and Bun.hash.crc32 under Node", () => {
    const directory = mkdtempSync(join(tmpdir(), "ccc-preamble-hash-"));

    try {
      const scriptPath = join(directory, "preamble.mjs");
      writeFileSync(scriptPath, `${buildGraphPreambleModule([])}
const e = Buffer.from("hello");
const s = Buffer.alloc(4);
s.writeUInt32LE(__cccBun.hash.crc32(e), 0);
console.log(JSON.stringify({ sha256: __cccBun.SHA256.hash(e.subarray(0, e.length), "base64"), crc32: s.readUInt32LE(0) }));
`);
      const result = spawnSync("node", [scriptPath], {
        cwd: directory,
        env: {
          ...process.env,
          CCC_CLAUDE_WRAPPER_PKG_JSON: fileURLToPath(new URL("../../package.json", import.meta.url)),
        },
        encoding: "utf8",
        timeout: 10_000,
      });

      expect(result.error).toBeUndefined();
      expect(result.stderr).toBe("");
      expect(result.status).toBe(0);
      expect(JSON.parse(result.stdout.trim())).toEqual({
        sha256: "LPJNul+wow4m6DsqxbninhsWHlwfp0JecwQzYpOLmCQ=",
        crc32: 907060870,
      });
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  test("matches Bun's xxHash32 and xxHash64 for strings, typed arrays, and seeds under Node", () => {
    const directory = mkdtempSync(join(tmpdir(), "ccc-preamble-xxhash-"));
    const lengths = [0, 1, 3, 4, 7, 8, 15, 16, 17, 31, 32, 33, 63, 64, 100, 1000];
    const text = (length: number) => Array.from({ length }, (_, index) => String.fromCharCode(32 + ((index * 7) % 95))).join("");
    const row = Int32Array.from({ length: 160 }, (_, index) => (index * 2654435761) | 0);

    try {
      const scriptPath = join(directory, "preamble.mjs");
      writeFileSync(scriptPath, `${buildGraphPreambleModule([])}
const lengths = ${JSON.stringify(lengths)};
const text = ${text.toString()};
const row = Int32Array.from({ length: 160 }, (_, index) => (index * 2654435761) | 0);
console.log(JSON.stringify({
  strings32: lengths.map((length) => __cccBun.hash.xxHash32(text(length))),
  strings64: lengths.map((length) => __cccBun.hash.xxHash64(text(length)).toString(36)),
  unicode: [__cccBun.hash.xxHash32("ünïcödé ✓ 漢字"), __cccBun.hash.xxHash64("ünïcödé ✓ 漢字").toString(36)],
  row: [__cccBun.hash.xxHash32(row), __cccBun.hash.xxHash64(row).toString(36)],
  seeded: [__cccBun.hash.xxHash32(text(40), 12345), __cccBun.hash.xxHash64(text(40), 98765n).toString(36)],
}));
`);
      const result = spawnSync("node", [scriptPath], {
        cwd: directory,
        env: {
          ...process.env,
          CCC_CLAUDE_WRAPPER_PKG_JSON: fileURLToPath(new URL("../../package.json", import.meta.url)),
        },
        encoding: "utf8",
        timeout: 10_000,
      });

      expect(result.error).toBeUndefined();
      expect(result.stderr).toBe("");
      expect(result.status).toBe(0);
      expect(JSON.parse(result.stdout.trim())).toEqual({
        strings32: lengths.map((length) => Bun.hash.xxHash32(text(length))),
        strings64: lengths.map((length) => Bun.hash.xxHash64(text(length)).toString(36)),
        unicode: [Bun.hash.xxHash32("ünïcödé ✓ 漢字"), Bun.hash.xxHash64("ünïcödé ✓ 漢字").toString(36)],
        row: [Bun.hash.xxHash32(row), Bun.hash.xxHash64(row).toString(36)],
        seeded: [Bun.hash.xxHash32(text(40), 12345), Bun.hash.xxHash64(text(40), 98765n).toString(36)],
      });
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  test("transpiles REPL scripts and scans imports like Bun's replMode under Node", async () => {
    const directory = mkdtempSync(join(tmpdir(), "ccc-preamble-repl-"));
    const scripts = [
      "const x = 1; let y; var z = 2; x + z",
      "const { a, b: [c] } = { a: 1, b: [2] };\nfunction f() { return a + c + x }\nclass K { static n = 4 }\nawait f()",
      "let q = await Promise.resolve(K.n)\nq * 2",
      "for (const i of [1, 2]) { z += i }\nz",
      "const s = (x, 10)\ns",
      "y = 7, f()",
      "if (true) { 1 }",
      "await Promise.resolve(1)\nconst { v } = { v: 4 }\nMath.abs(v)\nlet n\n(n = v)\nn",
      "if (true) { var w = 1 }\nfor (var i = 0; i < 2; i++) {}\nw + i",
      "const r = 5",
      "class C2 {}",
      "{ a: r, b: 2 }",
      "async function* pairs() { yield 1; yield 2 }\nconst got = []\nfor await (const g of pairs()) got.push(g)\ngot",
      "[typeof f, typeof K, typeof C2, x, y, z, q, s, v, n, w, i, r]",
    ];
    const syntaxErrorScript = "let a = ;\nfoo";
    const importScript = 'import a from "a"; const b = require("b"); await import("c"); export * from "d"; require(e); import(g); require(`t`)';
    const options = { loader: "js", replMode: true } as const;
    const positionSchema = z.object({ line: z.number(), column: z.number(), lineText: z.string() });

    const runReplSession = async (outputs: string[]) => {
      const context = createContext({});
      const completions = [];

      for (const output of outputs) {
        const completion: unknown = await new Script(output).runInContext(context);
        completions.push(JSON.stringify(completion));
      }

      return completions;
    };

    const wrapperStatementTypesSchema = z
      .object({ expression: z.object({ callee: z.object({ body: z.object({ body: z.array(z.object({ type: z.string() })) }) }) }) })
      .transform(({ expression }) => expression.callee.body.body.map(({ type }) => type).filter((type) => type !== "EmptyStatement"));

    const describeWrapper = (output: string) => ({
      statementTypes: wrapperStatementTypesSchema.parse(parse(output, { ecmaVersion: "latest", sourceType: "script" }).body.at(-1)),
      functionPersistLines: [...output.matchAll(/^\s*(this\.([\w$]+) = \2;)$/gm)].map(([, line]) => line),
    });

    try {
      const scriptPath = join(directory, "preamble.mjs");
      writeFileSync(scriptPath, `${buildGraphPreambleModule([])}
const transpiler = new __cccBun.Transpiler(${JSON.stringify(options)});
let syntaxError;
try { transpiler.transformSync(${JSON.stringify(syntaxErrorScript)}); } catch (error) { syntaxError = error.position; }
console.log(JSON.stringify({
  outputs: ${JSON.stringify(scripts)}.map((script) => transpiler.transformSync(script)),
  syntaxError,
  imports: transpiler.scanImports(${JSON.stringify(importScript)}),
}));
`);
      const result = spawnSync("node", [scriptPath], {
        cwd: directory,
        env: {
          ...process.env,
          CCC_CLAUDE_WRAPPER_PKG_JSON: fileURLToPath(new URL("../../package.json", import.meta.url)),
        },
        encoding: "utf8",
        timeout: 10_000,
      });

      expect(result.error).toBeUndefined();
      expect(result.stderr).toBe("");
      expect(result.status).toBe(0);

      const shimmed = z
        .object({
          outputs: z.array(z.string()),
          syntaxError: positionSchema,
          imports: z.array(z.object({ kind: z.string(), path: z.string() })),
        })
        .parse(JSON.parse(result.stdout.trim()));

      for (const output of shimmed.outputs) {
        const { body } = parse(output, { ecmaVersion: "latest", sourceType: "script" });
        expect(body.at(-1)).toMatchObject({
          type: "ExpressionStatement",
          expression: {
            type: "CallExpression",
            arguments: [],
            callee: { type: expect.stringMatching(/^(?:Arrow)?FunctionExpression$/), params: [], generator: false },
          },
        });

        for (const statement of body.slice(0, -1)) {
          expect(output.slice(statement.start, statement.end)).toMatch(/^var [\w$]+;$/);
        }
      }

      const bun = new Bun.Transpiler(options);
      const bunOutputs = scripts.map((script) => bun.transformSync(script));
      expect(await runReplSession(shimmed.outputs)).toEqual(await runReplSession(bunOutputs));
      expect(shimmed.imports).toEqual(bun.scanImports(importScript));

      // the REPL tool compares the transpiled statements with the script, so equal completions are not enough
      expect(shimmed.outputs.map(describeWrapper)).toEqual(bunOutputs.map(describeWrapper));

      let bunSyntaxError: unknown;

      try {
        bun.transformSync(syntaxErrorScript);
      } catch (error) {
        bunSyntaxError = error;
      }

      expect(shimmed.syntaxError).toEqual(positionSchema.parse(z.object({ position: z.unknown() }).parse(bunSyntaxError).position));
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  test("gzips request bodies for Bun's fetch compress option under Node", () => {
    const directory = mkdtempSync(join(tmpdir(), "ccc-preamble-compress-"));

    try {
      const scriptPath = join(directory, "preamble.mjs");
      writeFileSync(scriptPath, `${buildGraphPreambleModule([])}
const { createServer } = await import("node:http");
const { gunzipSync } = await import("node:zlib");
const server = createServer((request, response) => {
  const chunks = [];
  request.on("data", (chunk) => chunks.push(chunk));
  request.on("end", () => {
    const raw = Buffer.concat(chunks);
    const encoding = request.headers["content-encoding"] ?? null;
    const text = encoding === "gzip" ? gunzipSync(raw).toString("utf8") : raw.toString("utf8");
    response.end(JSON.stringify({ encoding, wireBytes: raw.length, text }));
  });
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const url = \`http://127.0.0.1:\${server.address().port}/v1/messages\`;
const body = JSON.stringify({ messages: "x".repeat(8192) });
const J = 9;
const L = { method: "POST", headers: new Headers({ "content-type": "application/json" }), body };
L.compress = J === void 0 ? "gzip" : { encoding: "gzip", level: J };
const compressed = await (await fetch(url, L)).json();
const plain = await (await fetch(url, { method: "POST", body })).json();
server.close();
console.log(JSON.stringify({ compressed, plain, bodyLength: body.length }));
`);
      const result = spawnSync("node", [scriptPath], {
        cwd: directory,
        env: {
          ...process.env,
          CCC_CLAUDE_WRAPPER_PKG_JSON: fileURLToPath(new URL("../../package.json", import.meta.url)),
        },
        encoding: "utf8",
        timeout: 10_000,
      });

      expect(result.error).toBeUndefined();
      expect(result.stderr).toBe("");
      expect(result.status).toBe(0);

      const { compressed, plain, bodyLength } = JSON.parse(result.stdout.trim());
      expect(compressed.encoding).toBe("gzip");
      expect(compressed.wireBytes).toBeLessThan(200);
      expect(compressed.text.length).toBe(bodyLength);
      expect(plain).toEqual({ encoding: null, wireBytes: bodyLength, text: compressed.text });
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  test("routes requests through Bun's fetch proxy and unix options and the proxy variables under Node", () => {
    const directory = mkdtempSync(join(tmpdir(), "ccc-preamble-proxy-"));

    try {
      const scriptPath = join(directory, "preamble.mjs");
      writeFileSync(scriptPath, `${buildGraphPreambleModule([])}
const { createServer } = await import("node:http");
const { connect } = await import("node:net");
const target = createServer((request, response) => response.end(\`target \${request.url}\`));
await new Promise((resolve) => target.listen(0, "127.0.0.1", resolve));
const tunnels = [];
const proxy = createServer();
proxy.on("connect", (request, socket, head) => {
  tunnels.push({ authority: request.url, authorization: request.headers["proxy-authorization"] ?? null });
  const port = request.url.slice(request.url.lastIndexOf(":") + 1);
  const upstream = connect(Number(port), "127.0.0.1", () => {
    socket.write("HTTP/1.1 200 Connection Established\\r\\n\\r\\n");
    upstream.write(head);
    upstream.pipe(socket);
    socket.pipe(upstream);
  });
});
await new Promise((resolve) => proxy.listen(0, "127.0.0.1", resolve));
const socketPath = \`\${process.cwd()}/api.sock\`;
const unixServer = createServer((request, response) => response.end(\`unix \${request.url}\`));
await new Promise((resolve) => unixServer.listen(socketPath, resolve));
const url = \`http://127.0.0.1:\${target.address().port}/v1/messages\`;
const proxyUrl = \`http://127.0.0.1:\${proxy.address().port}\`;
const viaProxy = await (await fetch(url, { proxy: proxyUrl })).text();
const viaAuthorizedProxy = await (await fetch(url, { proxy: { url: proxyUrl, headers: { "Proxy-Authorization": "Bearer helper-token" } } })).text();
const viaUnix = await (await fetch("http://localhost/v1/messages", { unix: socketPath })).text();
for (const name of ["https_proxy", "http_proxy", "HTTP_PROXY", "no_proxy", "NO_PROXY"]) delete process.env[name];
process.env.HTTPS_PROXY = proxyUrl;
const viaEnvProxy = await (await fetch(\`http://ccc-env-proxy.invalid:\${target.address().port}/env\`)).text();
const loopbackDirect = await (await fetch(\`http://127.0.0.1:\${target.address().port}/direct\`)).text();
console.log(JSON.stringify({ viaProxy, viaAuthorizedProxy, viaUnix, viaEnvProxy, loopbackDirect, tunnels, targetPort: target.address().port }));
process.exit(0);
`);
      const result = spawnSync("node", [scriptPath], {
        cwd: directory,
        env: {
          ...process.env,
          CCC_CLAUDE_WRAPPER_PKG_JSON: fileURLToPath(new URL("../../package.json", import.meta.url)),
        },
        encoding: "utf8",
        timeout: 10_000,
      });

      expect(result.error).toBeUndefined();
      expect(result.stderr).toBe("");
      expect(result.status).toBe(0);

      const { viaProxy, viaAuthorizedProxy, viaUnix, viaEnvProxy, loopbackDirect, tunnels, targetPort } = JSON.parse(result.stdout.trim());
      expect({ viaProxy, viaAuthorizedProxy, viaUnix, viaEnvProxy, loopbackDirect }).toEqual({
        viaProxy: "target /v1/messages",
        viaAuthorizedProxy: "target /v1/messages",
        viaUnix: "unix /v1/messages",
        viaEnvProxy: "target /env",
        loopbackDirect: "target /direct",
      });
      expect(tunnels).toEqual([
        { authority: `127.0.0.1:${targetPort}`, authorization: null },
        { authority: `127.0.0.1:${targetPort}`, authorization: "Bearer helper-token" },
        { authority: `ccc-env-proxy.invalid:${targetPort}`, authorization: null },
      ]);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  test("hands back responses Node already decoded for Bun's fetch decompress option under Node", () => {
    const directory = mkdtempSync(join(tmpdir(), "ccc-preamble-decompress-"));

    try {
      const scriptPath = join(directory, "preamble.mjs");
      writeFileSync(scriptPath, `${buildGraphPreambleModule([])}
const { createServer } = await import("node:http");
const { gunzipSync, gzipSync } = await import("node:zlib");
const socketPath = \`\${process.cwd()}/api.sock\`;
const server = createServer((request, response) => {
  const chunks = [];
  request.on("data", (chunk) => chunks.push(chunk));
  request.on("end", () => {
    const acceptEncoding = request.headers["accept-encoding"] ?? null;
    const requestEncoding = request.headers["content-encoding"] ?? null;
    const raw = Buffer.concat(chunks);
    const text = requestEncoding === "gzip" ? gunzipSync(raw).toString("utf8") : raw.toString("utf8");
    const reply = Buffer.from(JSON.stringify({ acceptEncoding, requestEncoding, text }));
    const body = /\\bgzip\\b/.test(acceptEncoding ?? "") ? gzipSync(reply) : reply;
    response.writeHead(Number(request.url.slice(1)), {
      ...(body !== reply && { "content-encoding": "gzip" }),
      "content-length": body.length,
    });
    response.end(body);
  });
});
await new Promise((resolve) => server.listen(socketPath, resolve));
const read = async (status) => {
  const response = await fetch(\`http://localhost/\${status}\`, {
    unix: socketPath,
    method: "POST",
    headers: { "Accept-Encoding": "zstd, gzip, br" },
    body: "request body",
    compress: "gzip",
    decompress: false,
  });
  return {
    status: response.status,
    ok: response.ok,
    url: response.url,
    contentEncoding: response.headers.get("content-encoding"),
    contentLength: response.headers.get("content-length"),
    reply: JSON.parse(await response.text()),
  };
};
console.log(JSON.stringify([await read(201), await read(999)]));
process.exit(0);
`);
      const result = spawnSync("node", [scriptPath], {
        cwd: directory,
        env: {
          ...process.env,
          CCC_CLAUDE_WRAPPER_PKG_JSON: fileURLToPath(new URL("../../package.json", import.meta.url)),
        },
        encoding: "utf8",
        timeout: 10_000,
      });

      expect(result.error).toBeUndefined();
      expect(result.stderr).toBe("");
      expect(result.status).toBe(0);

      const reply = { acceptEncoding: "gzip, br", requestEncoding: "gzip", text: "request body" };
      const decoded = { contentEncoding: null, contentLength: null, reply };
      expect(JSON.parse(result.stdout.trim())).toEqual([
        { status: 201, ok: true, url: "http://localhost/201", ...decoded },
        { status: 999, ok: false, url: "http://localhost/999", ...decoded },
      ]);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
