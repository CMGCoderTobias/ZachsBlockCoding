const path = require("node:path");
const { Worker } = require("node:worker_threads");
const engineVersion = require("@zachscodingstream/engine/package.json").version;

class Analyzer {
  constructor({ timeout = 10000 } = {}) {
    this.timeout = timeout;
    this.cached = null;
    this.active = null;
  }

  async analyze({ filePath, source } = {}) {
    if (typeof filePath !== "string" || !filePath || filePath.length > 4096 || typeof source !== "string") throw new Error("Invalid analysis request.");
    if (Buffer.byteLength(source, "utf8") > 1024 * 1024) throw new Error("Analysis is limited to 1 MiB per file.");
    if (this.active) throw new Error("An analysis is already running. Try again when it finishes.");
    if (this.cached?.filePath === filePath && this.cached.source === source) return { ...this.cached.result, cached: true };
    const worker = new Worker(path.join(__dirname, "analyzerWorker.cjs"), { workerData: { filePath, source } });
    this.active = worker;
    let timer;
    try {
      const result = await new Promise((resolve, reject) => {
        timer = setTimeout(() => reject(new Error("Analysis timed out; your code has not been changed.")), this.timeout);
        worker.once("message", message => message.error ? reject(new Error(message.error)) : resolve(message));
        worker.once("error", reject);
        worker.once("exit", code => reject(new Error(`Analyzer exited before returning a result (${code}).`)));
      });
      const response = { ...result, engineVersion, cached: false };
      this.cached = { filePath, source, result: response };
      return response;
    } finally {
      clearTimeout(timer);
      await worker.terminate();
      this.active = null;
    }
  }

  dispose() {
    this.cached = null;
    return this.active?.terminate();
  }
}

module.exports = { Analyzer, engineVersion };
