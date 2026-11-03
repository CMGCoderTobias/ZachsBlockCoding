import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { EditorBridge } from "../electron/editorBridge.cjs";

test("connector shares open tabs and workspace, edits background buffers and rejects escaped paths", async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "zbc-connector-"));
  const callbacks = {};
  const commands = new Map();
  const documents = new Map();
  const events = [];
  const bridge = new EditorBridge(event => events.push(event));
  const listen = name => callback => { callbacks[name] = callback; return { dispose() {} }; };
  const uri = value => ({ scheme: new URL(value).protocol.slice(0, -1), fsPath: fileURLToPath(value), toString: () => value });
  class TabInputText { constructor(documentUri) { this.uri = documentUri; } }
  class Range { constructor(start, end) { this.start = start; this.end = end; } }
  class WorkspaceEdit {
    replace(documentUri, range, text) { this.change = { documentUri, range, text }; }
  }
  const vscode = {
    Uri: { parse: uri, file: filename => uri(pathToFileURL(filename).href), joinPath: (parent, name) => uri(pathToFileURL(path.join(parent.fsPath, name)).href) },
    TabInputText, Range, WorkspaceEdit, FileType: { File: 1, Directory: 2, SymbolicLink: 64 },
    StatusBarAlignment: { Right: 1 }, env: {},
    commands: { registerCommand: (name, callback) => { commands.set(name, callback); return { dispose() {} }; } },
    window: {
      activeTextEditor: null,
      createStatusBarItem: () => ({ show() {}, dispose() {} }),
      showWarningMessage() {}, showInformationMessage() {}, showErrorMessage() {},
      onDidChangeActiveTextEditor: listen("active"),
      tabGroups: { all: [], onDidChangeTabs: listen("tabs"), onDidChangeTabGroups: listen("groups") },
      async showTextDocument(document) {
        this.activeTextEditor = { document };
        callbacks.active?.(this.activeTextEditor);
        return this.activeTextEditor;
      },
    },
    workspace: {
      isTrusted: true,
      workspaceFolders: [{ name: "test", uri: uri(pathToFileURL(directory).href) }],
      onDidChangeTextDocument: listen("text"), onDidSaveTextDocument: listen("save"), onDidCloseTextDocument: listen("close"), onDidChangeWorkspaceFolders: listen("folders"),
      fs: { readDirectory: async documentUri => fs.readdirSync(documentUri.fsPath, { withFileTypes: true }).map(entry => [entry.name, entry.isSymbolicLink() ? 64 : entry.isDirectory() ? 2 : 1]) },
      async openTextDocument(documentUri) {
        const key = documentUri.toString();
        if (!documents.has(key)) documents.set(key, {
          uri: documentUri, fileName: documentUri.fsPath, languageId: key.endsWith(".py") ? "python" : "javascript", version: 1, isDirty: false, isClosed: false,
          text: fs.readFileSync(documentUri.fsPath, "utf8"), getText() { return this.text; }, positionAt(offset) { return offset; },
          async save() { fs.writeFileSync(this.fileName, this.text); this.isDirty = false; return true; },
        });
        return documents.get(key);
      },
      async applyEdit(edit) {
        const { documentUri, range, text } = edit.change;
        const document = documents.get(documentUri.toString());
        document.text = document.text.slice(0, range.start) + text + document.text.slice(range.end);
        document.version++;
        document.isDirty = true;
        callbacks.text({ document });
        return true;
      },
    },
  };
  const context = { subscriptions: [], secrets: { get: async () => undefined, store: async () => {}, delete: async () => {} } };
  const extensionFile = fileURLToPath(new URL("../vscode-extension/extension.cjs", import.meta.url));
  const originalRequire = createRequire(extensionFile);
  const module = { exports: {} };
  const extension = vm.runInNewContext("(function(require,module,exports){" + fs.readFileSync(extensionFile, "utf8") + "\n;return module.exports;})", { setTimeout, clearTimeout, Buffer, console })(name => name === "vscode" ? vscode : originalRequire(name), module, module.exports);
  async function until(check) {
    for (let attempt = 0; attempt < 100; attempt++) { if (check()) return; await new Promise(resolve => setTimeout(resolve, 30)); }
    assert.fail("Connector condition timed out");
  }
  try {
    const firstPath = path.join(directory, "first.js");
    const secondPath = path.join(directory, "second.py");
    fs.writeFileSync(firstPath, "const first = 1;");
    fs.writeFileSync(secondPath, "def second(): pass");
    const first = await vscode.workspace.openTextDocument(vscode.Uri.file(firstPath));
    const second = await vscode.workspace.openTextDocument(vscode.Uri.file(secondPath));
    vscode.window.activeTextEditor = { document: first };
    vscode.window.tabGroups.all = [{ tabs: [first, second].map(document => ({ input: new TabInputText(document.uri) })) }];
    extension.activate(context);
    await commands.get("zachsblockcoding.connect")((await bridge.start()).code);
    await until(() => bridge.documents.size === 2 && events.some(event => event.type === "workspace"));
    const root = vscode.Uri.file(directory).toString();
    const listing = await bridge.request({ type: "workspace-list", uri: root });
    assert.equal(listing.ok, true);
    assert.equal(listing.workspace.entries.length, 2);
    assert.equal((await bridge.request({ type: "workspace-list", uri: vscode.Uri.file(path.dirname(directory)).toString() })).ok, false);
    const edited = await bridge.edit({ uri: second.uri.toString(), version: 1, text: "def second():\n    return 2" });
    assert.equal(edited.ok, true);
    assert.equal(vscode.window.activeTextEditor.document, first);
    assert.equal(second.isDirty, true);
    assert.equal(fs.readFileSync(secondPath, "utf8"), "def second(): pass");
    assert.equal((await bridge.edit({ uri: second.uri.toString(), version: 1, text: "stale" })).ok, false);
    assert.equal((await bridge.request({ type: "workspace-open", uri: second.uri.toString() })).document.text, second.text);
    first.isClosed = true;
    callbacks.close(first);
    await until(() => !bridge.documents.has(first.uri.toString()));
    assert.equal(bridge.documents.get(second.uri.toString()).text, second.text);
  } finally {
    extension.deactivate();
    bridge.stop();
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
