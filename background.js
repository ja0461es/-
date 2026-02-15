const DEFAULT_BLOCKED_SITES = [
  { id: "twitter", label: "X (Twitter)", domains: ["twitter.com", "x.com", "tweetdeck.com"] },
  { id: "facebook", label: "Facebook", domains: ["facebook.com", "www.facebook.com", "m.facebook.com"] },
  { id: "instagram", label: "Instagram", domains: ["instagram.com", "www.instagram.com"] },
  { id: "tiktok", label: "TikTok", domains: ["tiktok.com", "www.tiktok.com"] },
  { id: "youtube", label: "YouTube", domains: ["youtube.com", "www.youtube.com", "m.youtube.com"] },
  { id: "reddit", label: "Reddit", domains: ["reddit.com", "www.reddit.com", "old.reddit.com"] },
  { id: "linkedin", label: "LinkedIn", domains: ["linkedin.com", "www.linkedin.com"] },
  { id: "threads", label: "Threads", domains: ["threads.net", "www.threads.net"] },
  { id: "mastodon", label: "Mastodon", domains: ["mastodon.social", "mstdn.jp", "mstdn.social"] },
  { id: "bluesky", label: "Bluesky", domains: ["bsky.app"] }
];

// Initialize extension on install
chrome.runtime.onInstalled.addListener(async () => {
  const data = await chrome.storage.local.get(["blockedSites", "enabled", "customDomains"]);

  if (data.blockedSites === undefined) {
    // Enable all sites by default
    const blockedSites = {};
    DEFAULT_BLOCKED_SITES.forEach(site => {
      blockedSites[site.id] = true;
    });

    await chrome.storage.local.set({
      blockedSites,
      enabled: true,
      customDomains: [],
      siteDefinitions: DEFAULT_BLOCKED_SITES
    });
  }

  await updateRules();
});

// Listen for storage changes to update rules
chrome.storage.onChanged.addListener((changes) => {
  if (changes.blockedSites || changes.enabled || changes.customDomains) {
    updateRules();
  }
});

async function updateRules() {
  const data = await chrome.storage.local.get(["blockedSites", "enabled", "customDomains", "siteDefinitions"]);
  const { blockedSites = {}, enabled = true, customDomains = [], siteDefinitions = DEFAULT_BLOCKED_SITES } = data;

  // Remove all existing dynamic rules
  const existingRules = await chrome.declarativeNetRequest.getDynamicRules();
  const existingRuleIds = existingRules.map(rule => rule.id);

  if (existingRuleIds.length > 0) {
    await chrome.declarativeNetRequest.updateDynamicRules({
      removeRuleIds: existingRuleIds
    });
  }

  if (!enabled) return;

  const rules = [];
  let ruleId = 1;

  // Add rules for default sites
  for (const site of siteDefinitions) {
    if (blockedSites[site.id]) {
      for (const domain of site.domains) {
        rules.push({
          id: ruleId++,
          priority: 1,
          action: {
            type: "redirect",
            redirect: {
              extensionPath: "/blocked/blocked.html"
            }
          },
          condition: {
            urlFilter: `||${domain}`,
            resourceTypes: ["main_frame"]
          }
        });
      }
    }
  }

  // Add rules for custom domains
  for (const domain of customDomains) {
    rules.push({
      id: ruleId++,
      priority: 1,
      action: {
        type: "redirect",
        redirect: {
          extensionPath: "/blocked/blocked.html"
        }
      },
      condition: {
        urlFilter: `||${domain}`,
        resourceTypes: ["main_frame"]
      }
    });
  }

  if (rules.length > 0) {
    await chrome.declarativeNetRequest.updateDynamicRules({
      addRules: rules
    });
  }
}

// Export for popup to access
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "getDefaults") {
    sendResponse({ sites: DEFAULT_BLOCKED_SITES });
  }
  return true;
});
