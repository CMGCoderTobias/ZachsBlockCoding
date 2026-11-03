import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Analyzer, engineVersion } from "../electron/analyzer.cjs";
import { Indexer } from "../electron/indexer.cjs";

test("published engine analyzes all supported language families in disposable workers", async () => {
  assert.match(engineVersion, /^0\.1\./);
  const analyzer = new Analyzer();
  for (const [filePath, source, language] of [
    ["a.js", "function hello() {}", "javascript"],
    ["a.ts", "function hello(value: string) {}", "javascript"],
    ["a.py", "def hello(): pass", "python"],
    ["a.html", "<main></main>", "html"],
    ["a.css", ".hello {color:red}", "css"],
    ["a.cpp", "void hello() {}", "cpp"],
    ["a.cs", "class Hello {}", "csharp"],
  ]) {
    const result = await analyzer.analyze({ filePath, source });
    assert.equal(result.language, language);
    assert.equal(result.supported, true);
    assert.ok(result.symbolCount > 0);
    assert.equal(analyzer.active, null);
  }
});

test("analysis caches only unchanged text and filename, and reports recovered syntax", async () => {
  const analyzer = new Analyzer();
  const request = { filePath: "draft.py", source: "def hello(): pass" };
  assert.equal((await analyzer.analyze(request)).cached, false);
  assert.equal((await analyzer.analyze(request)).cached, true);
  assert.equal((await analyzer.analyze({ ...request, filePath: "other.py" })).cached, false);
  const result = await analyzer.analyze({ ...request, source: "def hello(): pass\ndef broken(:" });
  assert.ok(result.diagnosticCount > 0);
  assert.ok(result.symbolCount > 0);
  assert.equal((await analyzer.analyze({ filePath: "notes.txt", source: "hello" })).supported, false);
  await analyzer.dispose();
  assert.equal(analyzer.cached, null);
});

test("analysis rejects invalid/oversized requests and recovers after parser errors", async () => {
  const analyzer = new Analyzer();
  await assert.rejects(analyzer.analyze(), /Invalid/);
  await assert.rejects(analyzer.analyze({ filePath: "a.js", source: "x".repeat(1024 * 1024 + 1) }), /1 MiB/);
  await assert.rejects(analyzer.analyze({ filePath: "a.js", source: "function (" }));
  assert.equal(analyzer.active, null);
  assert.ok((await analyzer.analyze({ filePath: "a.js", source: "function good() {}" })).symbolCount);
});

test("analysis permits one worker at a time and terminates timed out work", async () => {
  const analyzer = new Analyzer({ timeout: 1 });
  const first = analyzer.analyze({ filePath: "a.py", source: "def good(): pass" });
  await assert.rejects(analyzer.analyze({ filePath: "b.py", source: "" }), /already running/);
  await assert.rejects(first, /timed out/);
  assert.equal(analyzer.active, null);
});

test("disk indexing invalidates unchanged files when the parser version changes", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "zbc-index-engine-"));
  try {
    const filename = path.join(directory, "sample.py");
    fs.writeFileSync(filename, "def hello(): pass");
    const indexer = new Indexer({ dataDir: directory });
    assert.equal(indexer.indexFile(filename).changed, true);
    assert.equal(indexer.indexFile(filename).changed, false);
    indexer.index.files[filename].engineVersion = "0.0.1";
    indexer.index.files[filename].parsed.symbols = [];
    assert.equal(indexer.indexFile(filename).changed, true);
    assert.equal(indexer.searchSymbols("hello").length, 1);
    assert.equal(new Indexer({ dataDir: directory }).indexFile(filename).changed, false);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
