const { parentPort, workerData } = require("node:worker_threads");

try {
  const { fileParser } = require("@zachscodingstream/engine");
  const supported = fileParser.isSupportedFile(workerData.filePath);
  const parsed = fileParser.parseFile(workerData.filePath, workerData.source);
  if (parsed.language === "javascript" && !parsed.symbols.length && !parsed.imports.length && !parsed.calls.length) {
    require("@babel/parser").parse(workerData.source, {
      sourceType: "module",
      plugins: ["typescript", "jsx", "classProperties", "classPrivateProperties", "classPrivateMethods", "decorators-legacy", "dynamicImport"],
    });
  }
  parentPort.postMessage({
    supported,
    language: parsed.language,
    symbolCount: parsed.symbols.length,
    symbols: parsed.symbols.slice(0, 2000),
    diagnostics: (parsed.diagnostics || []).slice(0, 100),
    diagnosticCount: (parsed.diagnostics || []).length,
    importCount: parsed.imports.length,
    callCount: parsed.calls.length,
  });
} catch (error) {
  parentPort.postMessage({ error: error.message });
}
