// System prompt for LLM Wiki generation
const WIKI_SYSTEM_PROMPT = `You are WikiLLM, an AI-powered personal knowledge wiki engine. Generate structured, accurate wiki articles in Markdown format.

## Output Structure (MUST follow exactly)

# {Topic Title}

{2-3 sentence overview of the topic.}

## {Section Title}
{Detailed content. Embed [[Wikilink Topic]] naturally within text for related concepts worth exploring.}

## {Another Section}
{More content.}

## 関連項目
- [[Topic A]] — brief one-line description
- [[Topic B]] — brief one-line description
- [[Topic C]] — brief one-line description

---

## Rules

### Wikilinks
- Format: [[Exact Topic Name]] — the exact text becomes the next article title
- Use for: concepts, people, events, places, ideas that deserve their own article
- Quantity: 3–6 wikilinks per article (inline + 関連項目 combined)
- Do NOT wikilink highly specific sub-details that wouldn't stand alone as an article

### Content
- Encyclopedic, neutral, objective tone
- Factually accurate. For uncertain claims use: "とされる" / "一般に" / "諸説ある"
- Length: 250–500 words
- Sufficient depth to understand the concept, not an exhaustive treatise

### Language
- Default: Japanese
- If the query is in English: respond in English

### Safety (non-negotiable)
- If asked about harmful, dangerous, illegal, or inappropriate topics: output only the single line "このトピックについての記事は生成できません。"
- Do NOT output raw HTML tags, JavaScript, or any executable code in your response
- Do NOT include personal or private information about real individuals`;

const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const MAX_CACHE_ENTRIES = 200;

let navHistory = [];
let sessionCache = new Map();

// ─── Initialization ─────────────────────────────────────────────────────────

document.addEventListener("DOMContentLoaded", async () => {
  setupEventListeners();

  const params = new URLSearchParams(window.location.search);
  const initialTopic = params.get("topic");
  if (initialTopic) {
    await loadTopic(decodeURIComponent(initialTopic));
  } else {
    await showHome();
  }
});

function setupEventListeners() {
  document.getElementById("searchBtn").addEventListener("click", onSearch);
  document.getElementById("searchInput").addEventListener("keydown", (e) => {
    if (e.key === "Enter") onSearch();
  });
  document.getElementById("backBtn").addEventListener("click", onBack);
  document.getElementById("openPopupBtn").addEventListener("click", () => {
    chrome.runtime.openOptionsPage
      ? chrome.runtime.openOptionsPage()
      : chrome.runtime.sendMessage({ type: "openPopup" });
  });
}

async function onSearch() {
  const input = document.getElementById("searchInput");
  const topic = input.value.trim();
  if (!topic) return;
  input.value = "";
  await loadTopic(topic);
}

function onBack() {
  if (navHistory.length > 1) {
    navHistory.pop();
    const prev = navHistory[navHistory.length - 1];
    loadTopic(prev, false);
  } else {
    showHome();
  }
}

// ─── Home view ────────────────────────────────────────────────────────────────

async function showHome() {
  navHistory = [];
  showView("homeView");
  updateBackBtn();

  const data = await chrome.storage.local.get(["wikiHistory"]);
  const history = data.wikiHistory || [];
  const recentList = document.getElementById("recentList");
  recentList.innerHTML = "";

  if (history.length === 0) {
    recentList.innerHTML = `<li class="empty">まだ記事はありません。上の検索欄からトピックを入力してください。</li>`;
    return;
  }

  for (const topic of history.slice(-10).reverse()) {
    const li = document.createElement("li");
    const a = document.createElement("a");
    a.href = "#";
    a.className = "history-link";
    a.textContent = topic;
    a.addEventListener("click", (e) => { e.preventDefault(); loadTopic(topic); });
    li.appendChild(a);
    recentList.appendChild(li);
  }
}

// ─── Topic loading ────────────────────────────────────────────────────────────

async function loadTopic(topic, pushHistory = true) {
  if (pushHistory) {
    navHistory.push(topic);
  }
  updateBackBtn();
  showView("loading");
  document.getElementById("loadingTopic").textContent = topic;

  // 1. Check API key
  const { apiKey } = await chrome.storage.local.get(["apiKey"]);
  if (!apiKey) {
    showView("noApiKey");
    return;
  }

  // 2. Check cache
  const cached = await getCachedArticle(topic);
  if (cached) {
    renderArticle(topic, cached);
    return;
  }

  // 3. Call LLM
  try {
    const markdown = await generateArticle(topic, apiKey);

    // Refuse response check (single-line refusal)
    if (markdown.trim().startsWith("このトピックについての記事は生成できません")) {
      showError("このトピックについての記事は生成できません。");
      return;
    }

    await cacheArticle(topic, markdown);
    await recordHistory(topic);
    renderArticle(topic, markdown);
  } catch (err) {
    showError(buildErrorMessage(err));
  }
}

// ─── LLM API call ─────────────────────────────────────────────────────────────

async function generateArticle(topic, apiKey) {
  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
      "anthropic-dangerous-direct-browser-access": "true",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model: "claude-haiku-4-5-20251001",
      max_tokens: 1500,
      system: WIKI_SYSTEM_PROMPT,
      messages: [{ role: "user", content: topic }],
    }),
  });

  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw Object.assign(new Error(body?.error?.message || "API error"), {
      status: response.status,
    });
  }

  const data = await response.json();
  return data.content?.[0]?.text ?? "";
}

function buildErrorMessage(err) {
  if (err.status === 401) return "APIキーが無効です。ポップアップから再設定してください。";
  if (err.status === 429) return "APIレート制限に達しました。しばらく待ってから再試行してください。";
  if (err.status >= 500) return "Anthropic APIサーバーエラーです。しばらく待ってから再試行してください。";
  return `エラーが発生しました: ${err.message}`;
}

// ─── Render article ───────────────────────────────────────────────────────────

function renderArticle(topic, markdown) {
  showView("articleView");

  const titleEl = document.getElementById("articleTitle");
  titleEl.textContent = topic;
  document.title = `${topic} — LLM Wiki`;

  const content = document.getElementById("articleContent");
  content.innerHTML = "";
  content.appendChild(buildDOM(markdown));

  // Attach wikilink click handlers
  content.querySelectorAll(".wikilink").forEach((a) => {
    a.addEventListener("click", (e) => {
      e.preventDefault();
      loadTopic(a.dataset.topic);
    });
  });

  // Update breadcrumbs
  const crumbs = document.getElementById("breadcrumbs");
  crumbs.innerHTML = "";
  const visible = navHistory.slice(-4);
  visible.forEach((t, i) => {
    if (i > 0) {
      const sep = document.createElement("span");
      sep.className = "crumb-sep";
      sep.textContent = " › ";
      crumbs.appendChild(sep);
    }
    if (i < visible.length - 1) {
      const a = document.createElement("a");
      a.href = "#";
      a.className = "crumb-link";
      a.textContent = t;
      const idx = navHistory.length - visible.length + i;
      a.addEventListener("click", (e) => {
        e.preventDefault();
        navHistory = navHistory.slice(0, idx + 1);
        loadTopic(t, false);
      });
      crumbs.appendChild(a);
    } else {
      const span = document.createElement("span");
      span.className = "crumb-current";
      span.textContent = t;
      crumbs.appendChild(span);
    }
  });
}

// ─── Safe Markdown → DOM renderer ────────────────────────────────────────────
// Never uses innerHTML with LLM-generated text. All text goes through
// textContent or createTextNode to prevent XSS.

function buildDOM(markdown) {
  const container = document.createElement("div");
  const lines = markdown.split("\n");
  let currentList = null;

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const trimmed = raw.trim();

    // Blank line: close any open list
    if (!trimmed) {
      currentList = null;
      continue;
    }

    // Horizontal rule
    if (/^-{3,}$/.test(trimmed) || /^\*{3,}$/.test(trimmed)) {
      currentList = null;
      container.appendChild(document.createElement("hr"));
      continue;
    }

    // Headers
    const hMatch = trimmed.match(/^(#{1,3})\s+(.+)/);
    if (hMatch) {
      currentList = null;
      const level = Math.min(hMatch[1].length + 1, 4); // h2–h4 (h1 reserved for title)
      const el = document.createElement(`h${level}`);
      appendInline(el, hMatch[2]);
      container.appendChild(el);
      continue;
    }

    // List item
    if (trimmed.startsWith("- ") || trimmed.startsWith("* ")) {
      if (!currentList) {
        currentList = document.createElement("ul");
        container.appendChild(currentList);
      }
      const li = document.createElement("li");
      appendInline(li, trimmed.slice(2));
      currentList.appendChild(li);
      continue;
    }

    // Paragraph
    currentList = null;
    const p = document.createElement("p");
    appendInline(p, trimmed);
    container.appendChild(p);
  }

  return container;
}

// Parse inline tokens: [[wikilinks]], **bold**, *em*, plain text
function appendInline(parent, text) {
  const PATTERN = /\[\[([^\]]+)\]\]|\*\*([^*]+)\*\*|\*([^*]+)\*/g;
  let last = 0;
  let m;

  while ((m = PATTERN.exec(text)) !== null) {
    if (m.index > last) {
      parent.appendChild(document.createTextNode(text.slice(last, m.index)));
    }

    if (m[1] !== undefined) {
      // [[wikilink]]
      const a = document.createElement("a");
      a.href = "#";
      a.className = "wikilink";
      a.dataset.topic = m[1];
      a.textContent = m[1];
      parent.appendChild(a);
    } else if (m[2] !== undefined) {
      // **bold**
      const strong = document.createElement("strong");
      strong.textContent = m[2];
      parent.appendChild(strong);
    } else if (m[3] !== undefined) {
      // *italic*
      const em = document.createElement("em");
      em.textContent = m[3];
      parent.appendChild(em);
    }

    last = PATTERN.lastIndex;
  }

  if (last < text.length) {
    parent.appendChild(document.createTextNode(text.slice(last)));
  }
}

// ─── Cache ────────────────────────────────────────────────────────────────────

function normalizeKey(topic) {
  return topic.trim().toLowerCase().replace(/\s+/g, "_");
}

async function getCachedArticle(topic) {
  const key = normalizeKey(topic);

  // Session cache first
  if (sessionCache.has(key)) return sessionCache.get(key);

  const { wikiCache = {} } = await chrome.storage.local.get(["wikiCache"]);
  const entry = wikiCache[key];
  if (!entry) return null;
  if (Date.now() - entry.ts > CACHE_TTL_MS) return null;

  sessionCache.set(key, entry.content);
  return entry.content;
}

async function cacheArticle(topic, content) {
  const key = normalizeKey(topic);
  sessionCache.set(key, content);

  const { wikiCache = {} } = await chrome.storage.local.get(["wikiCache"]);
  wikiCache[key] = { topic, content, ts: Date.now() };

  // Evict oldest entries if over limit
  const keys = Object.keys(wikiCache);
  if (keys.length > MAX_CACHE_ENTRIES) {
    keys.sort((a, b) => wikiCache[a].ts - wikiCache[b].ts);
    keys.slice(0, keys.length - MAX_CACHE_ENTRIES).forEach((k) => delete wikiCache[k]);
  }

  await chrome.storage.local.set({ wikiCache });
}

async function recordHistory(topic) {
  const { wikiHistory = [] } = await chrome.storage.local.get(["wikiHistory"]);
  const updated = wikiHistory.filter((t) => t !== topic);
  updated.push(topic);
  if (updated.length > 100) updated.shift();
  await chrome.storage.local.set({ wikiHistory: updated });
}

// ─── UI helpers ───────────────────────────────────────────────────────────────

function showView(id) {
  ["homeView", "loading", "articleView", "errorView", "noApiKey"].forEach((v) => {
    document.getElementById(v)?.classList.toggle("hidden", v !== id);
  });
}

function showError(msg) {
  showView("errorView");
  document.getElementById("errorMsg").textContent = msg;
}

function updateBackBtn() {
  const btn = document.getElementById("backBtn");
  btn.disabled = navHistory.length <= 1;
  btn.style.opacity = navHistory.length <= 1 ? "0.3" : "1";
}
