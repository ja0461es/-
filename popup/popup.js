document.addEventListener("DOMContentLoaded", async () => {
  const enableToggle = document.getElementById("enableToggle");
  const statusLabel = document.getElementById("statusLabel");
  const siteList = document.getElementById("siteList");
  const customDomainInput = document.getElementById("customDomain");
  const addDomainBtn = document.getElementById("addDomain");
  const customList = document.getElementById("customList");

  // Get default site definitions from background
  const defaults = await chrome.runtime.sendMessage({ type: "getDefaults" });
  const siteDefinitions = defaults.sites;

  // Load saved state
  const data = await chrome.storage.local.get(["blockedSites", "enabled", "customDomains"]);
  let blockedSites = data.blockedSites || {};
  let enabled = data.enabled !== undefined ? data.enabled : true;
  let customDomains = data.customDomains || [];

  // Initialize main toggle
  enableToggle.checked = enabled;
  updateStatusLabel();

  // Render site toggles
  function renderSites() {
    siteList.innerHTML = "";
    for (const site of siteDefinitions) {
      const item = document.createElement("div");
      item.className = "site-item";

      const label = document.createElement("span");
      label.className = "site-label";
      label.textContent = site.label;

      const toggle = document.createElement("label");
      toggle.className = "switch";
      toggle.innerHTML = `
        <input type="checkbox" data-site-id="${site.id}" ${blockedSites[site.id] ? "checked" : ""}>
        <span class="slider"></span>
      `;

      item.appendChild(label);
      item.appendChild(toggle);
      siteList.appendChild(item);
    }

    // Add event listeners for site toggles
    siteList.querySelectorAll("input[data-site-id]").forEach(input => {
      input.addEventListener("change", async (e) => {
        blockedSites[e.target.dataset.siteId] = e.target.checked;
        await chrome.storage.local.set({ blockedSites });
      });
    });

    updateDisabledState();
  }

  // Render custom domains
  function renderCustomDomains() {
    customList.innerHTML = "";
    for (const domain of customDomains) {
      const li = document.createElement("li");
      li.innerHTML = `
        <span>${domain}</span>
        <button class="btn-remove" data-domain="${domain}">&times;</button>
      `;
      customList.appendChild(li);
    }

    customList.querySelectorAll(".btn-remove").forEach(btn => {
      btn.addEventListener("click", async (e) => {
        const domain = e.target.dataset.domain;
        customDomains = customDomains.filter(d => d !== domain);
        await chrome.storage.local.set({ customDomains });
        renderCustomDomains();
      });
    });
  }

  function updateStatusLabel() {
    statusLabel.textContent = enableToggle.checked ? "有効" : "無効";
    statusLabel.style.color = enableToggle.checked ? "#a78bfa" : "#666";
  }

  function updateDisabledState() {
    const sections = document.querySelectorAll(".site-list, .custom-section");
    sections.forEach(section => {
      section.classList.toggle("disabled-overlay", !enabled);
    });
  }

  // Main toggle handler
  enableToggle.addEventListener("change", async () => {
    enabled = enableToggle.checked;
    await chrome.storage.local.set({ enabled });
    updateStatusLabel();
    updateDisabledState();
  });

  // Add custom domain
  addDomainBtn.addEventListener("click", async () => {
    const domain = customDomainInput.value.trim().toLowerCase();
    if (!domain) return;

    // Basic domain validation
    if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*\.[a-z]{2,}$/.test(domain)) {
      customDomainInput.style.borderColor = "#ef4444";
      setTimeout(() => { customDomainInput.style.borderColor = ""; }, 1500);
      return;
    }

    if (customDomains.includes(domain)) return;

    customDomains.push(domain);
    await chrome.storage.local.set({ customDomains });
    customDomainInput.value = "";
    renderCustomDomains();
  });

  // Enter key for input
  customDomainInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") addDomainBtn.click();
  });

  // Import / Export
  const importFileBtn = document.getElementById("importFile");
  const importFolderBtn = document.getElementById("importFolder");
  const exportBtn = document.getElementById("exportDomains");
  const fileInput = document.getElementById("fileInput");
  const folderInput = document.getElementById("folderInput");
  const importStatus = document.getElementById("importStatus");

  function showStatus(msg, isError = false) {
    importStatus.textContent = msg;
    importStatus.style.color = isError ? "#ef4444" : "#34d399";
    setTimeout(() => { importStatus.textContent = ""; }, 3000);
  }

  async function parseDomains(text) {
    return text
      .split(/[\r\n,]+/)
      .map(line => line.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, ""))
      .filter(d => /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*\.[a-z]{2,}$/.test(d));
  }

  async function importDomainsFromText(text) {
    const newDomains = await parseDomains(text);
    let added = 0;
    for (const d of newDomains) {
      if (!customDomains.includes(d)) {
        customDomains.push(d);
        added++;
      }
    }
    if (added > 0) {
      await chrome.storage.local.set({ customDomains });
      renderCustomDomains();
    }
    return added;
  }

  async function readFileAsText(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = e => resolve(e.target.result);
      reader.onerror = () => reject(new Error("読み込みエラー"));
      reader.readAsText(file);
    });
  }

  importFileBtn.addEventListener("click", () => fileInput.click());
  importFolderBtn.addEventListener("click", () => folderInput.click());

  fileInput.addEventListener("change", async () => {
    const file = fileInput.files[0];
    if (!file) return;
    fileInput.value = "";
    try {
      const text = await readFileAsText(file);
      const added = await importDomainsFromText(text);
      showStatus(`${added}件のドメインを追加しました`);
    } catch {
      showStatus("ファイルの読み込みに失敗しました", true);
    }
  });

  folderInput.addEventListener("change", async () => {
    const files = Array.from(folderInput.files).filter(f => /\.(txt|csv)$/i.test(f.name));
    folderInput.value = "";
    if (files.length === 0) {
      showStatus("対応ファイル(.txt/.csv)が見つかりません", true);
      return;
    }
    let totalAdded = 0;
    for (const file of files) {
      try {
        const text = await readFileAsText(file);
        totalAdded += await importDomainsFromText(text);
      } catch {
        // skip unreadable files
      }
    }
    showStatus(`${files.length}ファイルから${totalAdded}件追加しました`);
  });

  exportBtn.addEventListener("click", () => {
    const allDomains = customDomains.join("\n");
    const blob = new Blob([allDomains], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "blocked-domains.txt";
    a.click();
    URL.revokeObjectURL(url);
    showStatus("エクスポートしました");
  });

  renderSites();
  renderCustomDomains();
});
