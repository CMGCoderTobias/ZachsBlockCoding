import { printModel, printNode, recoverSource, visitNodes } from "./sourceModel.js";

let nextId = 1;
export const engineFile = name => /\.(ts|tsx|mts|cts|py|pyw|html?|css|cpp|cc|cxx|c\+\+|hpp|hh|hxx|h|cs)$/i.test(name);

export function engineBlocks(source, analysis, previous = null) {
  if (!analysis.supported) return null;
  if (analysis.diagnosticCount) {
    const diagnostic = analysis.diagnostics.map(item => `Line ${item.line}: ${item.message}`).join("; ");
    const model = recoverSource(source, previous, diagnostic);
    model.engine = true;
    visitNodes(model, node => { node.engine = true; });
    return model;
  }
  const starts = [0];
  for (let offset = 0; offset < source.length; offset++) if (source[offset] === "\n") starts.push(offset + 1);
  const ranges = new Map();
  for (const symbol of analysis.symbols) {
    const start = starts[symbol.startLine - 1];
    const end = starts[symbol.endLine] ?? source.length;
    if (!Number.isInteger(start) || end <= start || end > source.length) continue;
    const key = `${start}:${end}`;
    const range = ranges.get(key) || { start, end, names: [], children: [] };
    range.names.push(`${symbol.type}: ${symbol.name}`);
    ranges.set(key, range);
  }
  const roots = [];
  const stack = [];
  for (const range of [...ranges.values()].sort((left, right) => left.start - right.start || right.end - left.end)) {
    while (stack.length && range.start >= stack.at(-1).end) stack.pop();
    if (stack.length && range.end > stack.at(-1).end) continue;
    (stack.at(-1)?.children || roots).push(range);
    stack.push(range);
  }
  const oldIds = new Map();
  if (previous) visitNodes(previous, node => {
    const key = node.kind + "\0" + printNode(node);
    const ids = oldIds.get(key) || [];
    ids.push(node.id);
    oldIds.set(key, ids);
  });
  function make(start, end, title, children = []) {
    const node = { id: `engine-${nextId++}`, kind: title, start, end, leading: "", parts: [], slots: [], fields: [], engine: true };
    let cursor = start;
    for (const child of children) {
      node.parts.push(source.slice(cursor, child.start));
      node.slots.push({ nodes: [make(child.start, child.end, child.names.join(" · "), child.children)], trailing: "" });
      cursor = child.end;
    }
    node.parts.push(source.slice(cursor, end));
    node.id = oldIds.get(node.kind + "\0" + printNode(node))?.shift() || node.id;
    return node;
  }
  const nodes = [];
  let cursor = 0;
  for (const range of roots) {
    if (range.start > cursor) nodes.push(make(cursor, range.start, "Custom source"));
    nodes.push(make(range.start, range.end, range.names.join(" · "), range.children));
    cursor = range.end;
  }
  if (cursor < source.length) nodes.push(make(cursor, source.length, "Custom source"));
  const model = { nodes, trailing: "", source, engine: true };
  if (printModel(model) !== source) throw new Error("Engine block round-trip failed; source was preserved.");
  return model;
}
