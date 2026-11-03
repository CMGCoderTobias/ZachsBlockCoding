const fs = require("node:fs/promises");
const path = require("node:path");

async function workspacePath(vscode, value) {
  if (typeof value !== "string" || value.length > 4096) throw new Error("Invalid workspace path.");
  const uri = vscode.Uri.parse(value);
  if (uri.scheme !== "file") throw new Error("Only local workspace files are supported.");
  const candidate = await fs.realpath(uri.fsPath);
  for (const folder of vscode.workspace.workspaceFolders || []) {
    if (folder.uri.scheme !== "file") continue;
    const root = await fs.realpath(folder.uri.fsPath);
    const relative = path.relative(root, candidate);
    if (!path.isAbsolute(relative) && relative !== ".." && !relative.startsWith(".." + path.sep)) return vscode.Uri.file(candidate);
  }
  throw new Error("Path is outside the connected VS Code workspace.");
}

async function listWorkspace(vscode, value) {
  if (!value) return { name: "VS Code workspace", entries: (vscode.workspace.workspaceFolders || []).filter(folder => folder.uri.scheme === "file").map(folder => ({ name: folder.name, relative: folder.uri.toString(), directory: true })) };
  const uri = await workspacePath(vscode, value);
  const entries = (await vscode.workspace.fs.readDirectory(uri)).filter(([name, type]) => !["node_modules", ".git", ".venv", "__pycache__", ".zbc-runtime"].includes(name) && !(type & vscode.FileType.SymbolicLink))
    .sort((left, right) => Number(!!(right[1] & vscode.FileType.Directory)) - Number(!!(left[1] & vscode.FileType.Directory)) || left[0].localeCompare(right[0]));
  return { entries: entries.slice(0, 2000).map(([name, type]) => ({ name, relative: vscode.Uri.joinPath(uri, name).toString(), directory: !!(type & vscode.FileType.Directory) })), truncated: entries.length > 2000 };
}

module.exports = { workspacePath, listWorkspace };
