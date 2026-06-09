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

  renderSites();
  renderCustomDomains();
  await initWikiSection();
});

async function initWikiSection() {
  const apiKeyInput = document.getElementById("apiKeyInput");
  const saveBtn = document.getElementById("saveApiKey");
  const toggleBtn = document.getElementById("toggleKey");
  const savedNotice = document.getElementById("apiKeySaved");
  const openWikiBtn = document.getElementById("openWikiBtn");

  // Load stored key (show masked placeholder if set)
  const { apiKey } = await chrome.storage.local.get(["apiKey"]);
  if (apiKey) {
    apiKeyInput.placeholder = "設定済み（変更する場合は新しいキーを入力）";
  }

  // Toggle visibility
  toggleBtn.addEventListener("click", () => {
    apiKeyInput.type = apiKeyInput.type === "password" ? "text" : "password";
  });

  // Save key — basic format check only; actual validation happens on first API call
  saveBtn.addEventListener("click", async () => {
    const raw = apiKeyInput.value.trim();
    if (!raw) return;
    if (!raw.startsWith("sk-ant-")) {
      apiKeyInput.style.borderColor = "#ef4444";
      setTimeout(() => { apiKeyInput.style.borderColor = ""; }, 1500);
      return;
    }
    await chrome.storage.local.set({ apiKey: raw });
    apiKeyInput.value = "";
    apiKeyInput.placeholder = "設定済み（変更する場合は新しいキーを入力）";
    savedNotice.classList.remove("hidden");
    setTimeout(() => savedNotice.classList.add("hidden"), 2000);
  });

  // Open Wiki in new tab
  openWikiBtn.addEventListener("click", () => {
    chrome.tabs.create({ url: chrome.runtime.getURL("llm-wiki/wiki.html") });
  });
}
