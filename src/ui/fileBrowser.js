export function createFileBrowser(host, openFile, report) {
  let folderName = "";
  let connected = false;
  let generation = 0;
  async function populate(container, relative, initial) {
    const expected = generation;
    const response = initial || (connected ? await window.zbc.requestEditor({ type: "workspace-list", uri: relative }) : await window.zbc.listFolder(relative));
    const result = response.workspace || response;
    if (result.error) throw new Error(result.error);
    if (expected !== generation) return;
    container.replaceChildren();
    for (const entry of result.entries) {
      if (entry.directory) {
        const branch = document.createElement("details");
        const summary = document.createElement("summary");
        summary.textContent = entry.name;
        const children = document.createElement("div");
        children.className = "folderChildren";
        let loaded = false;
        branch.append(summary, children);
        branch.addEventListener("toggle", () => {
          if (!branch.open || loaded) return;
          loaded = true;
          void populate(children, entry.relative).catch(error => { loaded = false; report(error.message); });
        });
        container.append(branch);
      } else {
        const button = document.createElement("button");
        button.className = "fileEntry";
        button.textContent = entry.name;
        button.title = entry.relative;
        button.dataset.file = entry.relative;
        button.addEventListener("click", () => { void openFile(entry.relative).catch(error => report(error.message)); });
        container.append(button);
      }
    }
    if (result.truncated) {
      const warning = document.createElement("p");
      warning.textContent = "Showing the first 2,000 entries. Open a smaller folder to browse the rest.";
      container.append(warning);
    }
  }
  return {
    async connect(folders) {
      generation++;
      connected = true;
      folderName = "VS Code workspace";
      host.hidden = false;
      host.closest(".workbench").classList.add("has-folder");
      host.querySelector(".folderName").textContent = folderName;
      await populate(host.querySelector(".fileTree"), "", { entries: folders });
    },
    disconnect() {
      generation++;
      connected = false;
      folderName = "";
      host.hidden = true;
      host.querySelector(".fileTree").replaceChildren();
      host.closest(".workbench").classList.remove("has-folder");
    },
    async open() {
      if (connected) {
        const result = await window.zbc.requestEditor({ type: "workspace-choose", uri: "" });
        if (result.error) throw new Error(result.error);
        return;
      }
      const result = await window.zbc.openFolder();
      if (result.canceled) return;
      if (result.error) throw new Error(result.error);
      folderName = result.name;
      host.hidden = false;
      host.closest(".workbench").classList.add("has-folder");
      host.querySelector(".folderName").textContent = folderName;
      await populate(host.querySelector(".fileTree"), "", result);
    },
    async refresh() {
      if (folderName) await populate(host.querySelector(".fileTree"), "");
    },
  };
}
