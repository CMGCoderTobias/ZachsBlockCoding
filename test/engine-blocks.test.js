import test from "node:test";
import assert from "node:assert/strict";
import { engineBlocks } from "../src/core/engineBlocks.js";
import { printModel, visitNodes } from "../src/core/sourceModel.js";
import { Analyzer } from "../electron/analyzer.cjs";

test("engine symbols create nested source-preserving Python blocks with custom sections", async () => {
  const analyzer = new Analyzer();
  const source = '# preserve\nimport os\nclass Worker:\n    def run(self):\n        print("hello")\n\nvalue = 1\n';
  const parsed = engineBlocks(source, await analyzer.analyze({ filePath: "a.py", source }));
  assert.equal(printModel(parsed), source);
  assert.ok(parsed.nodes.some(node => node.kind === "Custom source"));
  assert.ok(parsed.nodes.find(node => node.kind.includes("Worker")).slots.length);
  const invalid = source.replace('print("hello")', 'print(');
  const fallback = engineBlocks(invalid, await analyzer.analyze({ filePath: "a.py", source: invalid }), parsed);
  assert.equal(printModel(fallback), invalid);
  assert.ok(fallback.diagnostic);
  assert.equal(fallback.nodes[0].id, parsed.nodes[0].id);
  const recovered = engineBlocks(source, await analyzer.analyze({ filePath: "a.py", source }), parsed);
  assert.equal(printModel(recovered), source);
  assert.equal(recovered.diagnostic, undefined);
});

test("engine blocks preserve same-line symbols, overlap, CRLF, unknown text and empty files", () => {
  for (const source of ["class X { run() {} }\r\nnext();\r\n", "", "// only a comment\n"]) {
    const analysis = { supported: true, symbols: source ? [{ type: "class", name: "X", startLine: 1, endLine: 1 }, { type: "method", name: "X.run", startLine: 1, endLine: 1 }] : [] };
    const model = engineBlocks(source, analysis);
    assert.equal(printModel(model), source);
    const ids = [];
    visitNodes(model, node => ids.push(node.id));
    assert.equal(new Set(ids).size, ids.length);
  }
});
