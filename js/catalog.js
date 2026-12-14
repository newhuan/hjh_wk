const SEEN_KEY = "waike-seen";

function loadSeen() {
  try {
    return JSON.parse(localStorage.getItem(SEEN_KEY) || "{}");
  } catch {
    return {};
  }
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function render(catalog, keyword) {
  const seen = loadSeen();
  const query = keyword.trim().toLowerCase();
  const root = document.querySelector("#catalog");
  const parts = [];
  let visible = 0;
  catalog.groups.forEach((group) => {
    const items = group.chapters.filter((chapter) => {
      if (!query) return true;
      const hay = `${chapter.title} ${group.name} ${chapter.sources.join(" ")}`.toLowerCase();
      return hay.includes(query);
    });
    if (!items.length) return;
    visible += items.length;
    const cards = items.map((chapter) => {
      const opened = Object.keys(seen[chapter.id] || {}).length;
      const progress = chapter.accuracy
        ? `<span class="progress">对${chapter.correct} 错${chapter.wrong} 正确率${chapter.accuracy}%</span>`
        : (opened ? `<span class="progress">已看 ${opened}/${chapter.questions}</span>` : "");
      const kind = chapter.short
        ? `${chapter.choice} 道选择，${chapter.short} 道简答`
        : `${chapter.questions} 道题`;
      return `<a class="item" href="chapter.html?id=${encodeURIComponent(chapter.id)}">
        <span class="item-no">${escapeHtml(chapter.id.replace("c", ""))}</span>
        <span>
          <h3>${escapeHtml(chapter.title)}</h3>
          <p>${escapeHtml(kind)} · 教材 ${chapter.pages} 页 · ${escapeHtml(chapter.sources.join("、"))}${progress}</p>
        </span>
        <span class="item-go">进入</span>
      </a>`;
    }).join("");
    parts.push(`<section class="group"><h2>${escapeHtml(group.name)}</h2>${cards}</section>`);
  });
  root.innerHTML = parts.join("") || `<p class="empty">没有匹配的章节。</p>`;
  if (!visible && !query) {
    root.innerHTML = `<p class="empty">目录是空的。</p>`;
  }
}

async function main() {
  let response = await fetch("/api/catalog");
  if (!response.ok) response = await fetch("data/catalog.json");
  if (!response.ok) throw new Error("catalog");
  const catalog = await response.json();
  const input = document.querySelector("#search");
  const draw = () => render(catalog, input.value);
  input.addEventListener("input", draw);
  draw();
}

main().catch(() => {
  document.querySelector("#catalog").innerHTML =
    `<p class="empty">目录没有加载出来。请把整个「外科复习」文件夹放到网站目录下，用浏览器访问 index.html，不要直接双击本地文件。</p>`;
});
