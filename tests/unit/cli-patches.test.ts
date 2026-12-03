import { describe, expect, test } from "bun:test";
import { runInNewContext } from "node:vm";
import { applyBuiltInPatches, applyUserPatches } from "@/patches/cli-patches";

describe("applyBuiltInPatches", () => {
  test("applies built-in string replacements", () => {
    const content = '["security-review","keep-me"]';
    const next = applyBuiltInPatches(content);

    expect(next.content).toContain("zsecurityreview");
    expect(next.content).toContain("keep-me");
    expect(next.applied).toEqual(['"security-review" => "zsecurityreview"']);
    expect(next.missed).toEqual([
      "growthbook-sync-flag-override",
      "disable-find-grep-shadow",
      "builtin-plugin-hooks-in-memory",
      "dev-mods-after-host-bind",
      "assume-bun-runtime",
      "skip-function-caller-engine-check",
    ]);
  });

  test("built-in plugin hooks load in memory without a folder", () => {
    const content = `function du(){return!1}var Ht=(e,o,r)=>({module:e,scan:o,folder:r});var kB=(e,o,r)=>du()?Ht(o,r(),e):{module:o,folder:e};kB(void 0,"hooks",()=>"scan")`;
    const next = applyBuiltInPatches(content);

    expect(next.applied).toContain("builtin-plugin-hooks-in-memory");
    expect(runInNewContext(next.content)).toEqual({ module: "hooks", scan: "scan", folder: undefined });
  });

  test("dev mods restore after the session host binds and stop when the session is disposed", async () => {
    const content = `let binding;const plugins={set(){}};const register=(value)=>{binding=value};const prepare=()=>{};
const restore=()=>restored.push(binding.requireHost());const subscribe=()=>{};const followBridge=(link)=>()=>link.isOn();
class Scope{host=null;connected=false;disposed=false;stops=[];sessionBinding=this;sessionPlugins={};isThinClient=true;
bindHost(host){this.host=host}
requireHost(){if(this.host===null)throw Error("ReplSessionScope: used before its screen bound a host");return this.host}connect(){if(this.connected||this.disposed)return;if(this.connected=!0,prepare(),register(this.sessionBinding),this.stops.push(followBridge({isOn:()=>{let h=this.connected;return{isOn:h,isReady:h&&!this.disposed}}})),plugins.set(this.sessionPlugins),restore(),subscribe(),!this.isThinClient)throw Error("unexpected client");}
dispose(){this.disposed=true;this.connected=false}}
globalThis.scope=new Scope();scope.connect();scope.connect();`;
    const next = applyBuiltInPatches(content);
    const restored: string[] = [];
    runInNewContext(`${next.content}scope.bindHost("host");`, { restored, queueMicrotask });
    await new Promise<void>(queueMicrotask);
    expect(restored).toEqual(["host"]);

    const closedRestores: string[] = [];
    runInNewContext(`${next.content}scope.dispose();`, {
      restored: closedRestores,
      queueMicrotask,
    });
    await new Promise<void>(queueMicrotask);
    expect(closedRestores).toEqual([]);
  });

  test("features gated on the Bun runtime stay on under Node", () => {
    const content = `function og(){return process.versions?.bun!==void 0}function bEa(){if(!og())return"unsupported_runtime";return"available"}bEa()`;
    const next = applyBuiltInPatches(content);

    expect(runInNewContext(next.content, { process: { versions: { node: "24.0.0" } } })).toBe("available");
  });

  test("script hardening accepts an engine whose functions keep arguments and caller", () => {
    const content = `function Yh(){return!0}var ran=[],n={runInContext:(code)=>(ran.push(code),code.includes("'caller' in f"))};
function DLe(e,t,r="scripts"){if(n.runInContext(r==="mods"?"mods hardening":"scripts hardening",e,t),r!=="mods"&&Yh()&&n.runInContext("(f => 'arguments' in f || 'caller' in f)(function () {})",e,t)!==!1)throw Error("Can't run scripts on this JavaScript engine. Update Claude Code.")}
DLe({});ran`;
    const next = applyBuiltInPatches(content);

    expect(Array.from(runInNewContext(next.content))).toEqual(["scripts hardening"]);
  });

  test("featureFlags win as server values over every class-based GrowthBook reader, including reads that skip overrides", async () => {
    const content = `const yl=(o,k)=>Object.hasOwn(o,k),exempt=new Set(["exempt"]);
class GB{remote=new Map([["flag",1]]);getEnvironmentOverrides(){return null}
getAllFeatures(){return Object.fromEntries(this.remote)}
getFeatureValueWithSource(e,n,o,g){let r=o?.withoutOverrides?null:this.getEnvironmentOverrides();if(r&&yl(r,e))return{value:r[e],source:"override"};if(g&&!this.remote.has(e))return{value:n,source:"fallback"};if(this.remote.has(e))return{value:this.remote.get(e),source:"payload"};if(exempt.has(e))return{value:n,source:"fallback"};return{value:n,source:"default"}}
async checkGateCachedOrBlocking(e){let r=this.getEnvironmentOverrides();if(r&&e in r)return Boolean(r[e]);return!1}
async getFeatureValueBlocking(e,n){let r=this.getEnvironmentOverrides();if(r&&e in r)return r[e];return this.remote.get(e)??n}}
const gb=new GB();Promise.all([gb.getFeatureValueWithSource("flag",0),gb.getFeatureValueWithSource("exempt",0,{withoutOverrides:!0}),gb.getFeatureValueWithSource("unserved",0,{withoutOverrides:!0},!0),gb.checkGateCachedOrBlocking("gate"),gb.getFeatureValueBlocking("flag",0),gb.getAllFeatures()])`;
    const next = applyBuiltInPatches(content);

    const values = await runInNewContext(next.content, {
      globalThis: { __cccFeatureFlags: { flag: 7, exempt: 3, unserved: 5, gate: true } },
      process: { env: {} },
      Promise,
      Map,
      Set,
      Object,
    });

    expect(next.applied).toContain("growthbook-sync-flag-override");
    expect(values).toEqual([{ value: 7, source: "payload" }, { value: 3, source: "payload" }, { value: 5, source: "payload" }, true, 7, { flag: 7, exempt: 3, unserved: 5, gate: true }]);
  });

  test("reports misses when built-in replacements do not match", () => {
    const content = '["keep-me"]';
    const next = applyBuiltInPatches(content);

    expect(next.content).toBe(content);
    expect(next.applied).toEqual([]);
    expect(next.missed).toEqual([
      '"security-review" => "zsecurityreview"',
      "growthbook-sync-flag-override",
      "disable-find-grep-shadow",
      "builtin-plugin-hooks-in-memory",
      "dev-mods-after-host-bind",
      "assume-bun-runtime",
      "skip-function-caller-engine-check",
    ]);
  });
});

describe("applyUserPatches", () => {
  test("applies string and function patches in order", () => {
    const next = applyUserPatches("alpha beta", [
      { find: "alpha", replace: "omega" },
      { fn: (content) => `${content}!`, name: "append punctuation" },
    ]);

    expect(next.content).toBe("omega beta!");
    expect(next.applied).toEqual(['"alpha" => "omega"', "append punctuation"]);
    expect(next.missed).toEqual([]);
  });

  test("tracks misses for user patches that make no change", () => {
    const next = applyUserPatches("alpha beta", [
      { find: "missing", replace: "omega" },
      { fn: (content) => content, name: "noop" },
    ]);

    expect(next.content).toBe("alpha beta");
    expect(next.applied).toEqual([]);
    expect(next.missed).toEqual(['"missing" => "omega"', "noop"]);
  });

  test("lists a function patch as stale when it reports a missed part, keeping the parts it applied", () => {
    const next = applyUserPatches("alpha beta", [
      {
        fn: (content, reportMissedPart) => {
          reportMissedPart?.("gamma-site");

          return content.replace("alpha", "omega");
        },
        name: "two sites",
      },
    ]);

    expect(next.content).toBe("omega beta");
    expect(next.applied).toEqual([]);
    expect(next.missed).toEqual(["two sites (missed gamma-site)"]);
  });
});
