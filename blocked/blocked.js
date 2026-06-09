const quotes = [
  "「集中力は、成功の最大の秘訣である」— アレクサンダー・グラハム・ベル",
  "「今日できることを明日に延ばすな」— ベンジャミン・フランクリン",
  "「小さなことの積み重ねが、とんでもないところに行くただ一つの道」— イチロー",
  "「継続は力なり」",
  "「千里の道も一歩から」— 老子",
  "「時間は最も希少な資源であり、それが管理できなければ他の何も管理できない」— ピーター・ドラッカー",
  "「やるべきことに集中せよ。太陽の光も、一点に集めなければ発火しない」— グラハム・ベル",
  "「努力した者が全て報われるとは限らん。しかし、成功した者は皆すべからく努力しておる」— はじめの一歩"
];

document.addEventListener("DOMContentLoaded", () => {
  // Show random quote
  const quoteEl = document.getElementById("quote");
  quoteEl.textContent = quotes[Math.floor(Math.random() * quotes.length)];

  // Go back button
  document.getElementById("goBack").addEventListener("click", () => {
    if (history.length > 1) {
      history.back();
    } else {
      window.close();
    }
  });

  // LLM Wiki button
  document.getElementById("openWiki").addEventListener("click", () => {
    window.location.href = chrome.runtime.getURL("llm-wiki/wiki.html");
  });
});
