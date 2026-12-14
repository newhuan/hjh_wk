const SEEN_KEY = "waike-seen";
const PDF_URL = `book/${encodeURIComponent(chapterId)}.pdf`;

const params = new URLSearchParams(location.search);
const chapterId = params.get("id") || "";

const titleEl = document.querySelector("#title");
const groupEl = document.querySelector("#group");
const bookSwitch = document.querySelector("#book-switch");
const sectionsEl = document.querySelector("#sections");
const pageLabel = document.querySelector("#page-label");
const stage = document.querySelector("#stage");
const stageStatus = document.querySelector("#stage-status");
const canvas = document.querySelector("#pdf-canvas");
const prevBtn = document.querySelector("#prev");
const nextBtn = document.querySelector("#next");
const questionsEl = document.querySelector("#questions");
const sourceFilters = document.querySelector("#source-filters");
const quizSearch = document.querySelector("#quiz-search");

let chapter = null;
let pdfDoc = null;
let flatPages = [];
let pageIndex = 0;
let renderToken = 0;
let sourceFilter = "全部";
let seen = loadSeen();

function loadSeen() {
  try {
    return JSON.parse(localStorage.getItem(SEEN_KEY) || "{}");
  } catch {
    return {};
  }
}

function markSeen(questionId) {
  if (!seen[chapterId]) seen[chapterId] = {};
  seen[chapterId][questionId] = 1;
  localStorage.setItem(SEEN_KEY, JSON.stringify(seen));
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatExplain(raw) {
  if (!raw) return "";
  return raw.split("\n").map((line) => {
    const trimmed = line.trim();
    if (!trimmed) return "";
    let html = escapeHtml(trimmed).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
    if (/^#{1,3}\s*/.test(trimmed)) {
      html = html.replace(/^#{1,3}\s*/, "");
      return `<h4>${html}</h4>`;
    }
    if (/^[-•]\s+/.test(trimmed)) {
      html = html.replace(/^[-•]\s+/, "");
      return `<p class="li">${html}</p>`;
    }
    return `<p>${html}</p>`;
  }).join("");
}

function choiceLetters(answer) {
  return /^[A-H]+$/.test(answer) ? answer.split("") : null;
}

function formatAnswer(question) {
  const letters = choiceLetters(question.answer);
  if (question.kind === "choice" && letters) return letters.join("、");
  return question.answer || "（题库里这道题没有单独的答案行）";
}

function setTab(name) {
  document.querySelectorAll(".tab").forEach((button) => {
    button.classList.toggle("is-on", button.dataset.tab === name);
  });
  document.querySelector("#panel-book").hidden = name !== "book";
  document.querySelector("#panel-quiz").hidden = name !== "quiz";
  if (name === "book") renderCurrentPage();
}

function buildPageList() {
  flatPages = [];
  chapter.books.forEach((book, bookIndex) => {
    for (let page = book.start; page <= book.end; page += 1) {
      flatPages.push({ page, bookIndex, book });
    }
  });
}

function syncBookChrome() {
  const current = flatPages[pageIndex];
  if (!current) return;
  bookSwitch.querySelectorAll(".chip").forEach((button) => {
    button.classList.toggle("is-on", Number(button.dataset.book) === current.bookIndex);
  });
  sectionsEl.innerHTML = current.book.sections.map((section) => {
    const focus = section.focus ? " is-focus" : "";
    const level = section.level === 2 ? " level-2" : "";
    const on = section.page === current.page ? " is-on" : "";
    return `<button type="button" class="chip${focus}${level}${on}" data-page="${section.page}">${escapeHtml(section.title)}</button>`;
  }).join("");
  const focusNote = current.book.sections.some((section) => section.focus) ? " · 浅色是考试重点" : "";
  pageLabel.textContent = `${current.book.label} · 第 ${current.page} 页（${current.book.start}–${current.book.end}）${focusNote}`;
  prevBtn.disabled = pageIndex <= 0;
  nextBtn.disabled = pageIndex >= flatPages.length - 1;
}

function jumpToPdfPage(pageNumber) {
  const index = flatPages.findIndex((item) => item.page === pageNumber);
  if (index >= 0) {
    pageIndex = index;
    renderCurrentPage();
  }
}

async function renderCurrentPage() {
  if (!pdfDoc || !flatPages.length) return;
  const current = flatPages[pageIndex];
  syncBookChrome();
  const token = ++renderToken;
  stage.classList.remove("is-ready");
  stageStatus.textContent = `正在显示第 ${current.page} 页…`;
  try {
    const page = await pdfDoc.getPage(pageIndex + 1);
    if (token !== renderToken) return;
    const width = Math.max(stage.clientWidth - 24, 280);
    const base = page.getViewport({ scale: 1 });
    const cssScale = width / base.width;
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    const viewport = page.getViewport({ scale: cssScale * pixelRatio });
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);
    canvas.style.width = `${Math.floor(base.width * cssScale)}px`;
    canvas.style.height = `${Math.floor(base.height * cssScale)}px`;
    const context = canvas.getContext("2d", { alpha: false });
    await page.render({ canvasContext: context, viewport }).promise;
    if (token !== renderToken) return;
    stage.classList.add("is-ready");
  } catch (error) {
    if (token !== renderToken) return;
    stageStatus.textContent = "这一页没有显示出来，可以再翻一次。";
    console.error(error);
  }
}

async function openPdf() {
  pdfjsLib.GlobalWorkerOptions.workerSrc = "js/pdf.worker.min.js";
  const task = pdfjsLib.getDocument({
    url: PDF_URL,
    disableAutoFetch: true,
    disableStream: false,
  });
  pdfDoc = await task.promise;
  await renderCurrentPage();
}

function renderBookSwitch() {
  bookSwitch.innerHTML = chapter.books.map((book, index) => {
    return `<button type="button" class="chip" data-book="${index}">${escapeHtml(book.label)}</button>`;
  }).join("");
  bookSwitch.hidden = chapter.books.length < 2;
}

function questionVisible(question) {
  if (sourceFilter !== "全部" && question.source !== sourceFilter) return false;
  const keyword = quizSearch.value.trim().toLowerCase();
  if (!keyword) return true;
  const optionText = question.options.map((option) => `${option.key}${option.text}`).join(" ");
  return `${question.stem} ${optionText} ${question.source}`.toLowerCase().includes(keyword);
}

function renderQuestions() {
  const list = chapter.questions.filter(questionVisible);
  if (!list.length) {
    questionsEl.innerHTML = `<p class="empty">没有匹配的题目。</p>`;
    return;
  }
  questionsEl.innerHTML = list.map((question) => {
    const opened = Boolean(seen[chapterId] && seen[chapterId][question.id]);
    const kind = question.kind === "short" ? "简答" : "选择";
    const options = question.options.map((option) => {
      return `<li><button type="button" class="opt" data-key="${escapeHtml(option.key)}"><b>${escapeHtml(option.key)}</b><span>${escapeHtml(option.text)}</span></button></li>`;
    }).join("");
    const seenTag = opened ? `<span class="tag seen">看过</span>` : "";
    return `<article class="q" data-id="${escapeHtml(question.id)}">
      <div class="q-meta">
        <span class="q-no">${String(question.display).padStart(2, "0")}</span>
        <span class="tag">${escapeHtml(question.source)}</span>
        <span class="tag">${kind}</span>
        <span>原题 ${question.no}</span>
        ${seenTag}
      </div>
      <p class="stem">${escapeHtml(question.stem)}</p>
      ${options ? `<ul class="opts">${options}</ul>` : ""}
      <button type="button" class="reveal">查看答案</button>
      <div class="solution" hidden>
        <p class="answer-line">答案 <strong></strong></p>
        <div class="explain"></div>
      </div>
    </article>`;
  }).join("");
}

function renderSourceFilters() {
  const sources = ["全部", ...new Set(chapter.questions.map((question) => question.source))];
  if (sources.length <= 2) {
    sourceFilters.hidden = true;
    return;
  }
  sourceFilters.hidden = false;
  sourceFilters.innerHTML = sources.map((source) => {
    const on = source === sourceFilter ? " is-on" : "";
    return `<button type="button" class="chip${on}" data-source="${escapeHtml(source)}">${escapeHtml(source)}</button>`;
  }).join("");
}

function applyMarks(article, question) {
  const picked = article.dataset.pick || "";
  const letters = new Set(choiceLetters(question.answer) || []);
  article.querySelectorAll(".opt").forEach((button) => {
    button.classList.toggle("is-picked", button.dataset.key === picked);
    button.classList.remove("is-right", "is-wrong");
    if (!article.classList.contains("is-open") || !letters.size) return;
    if (letters.has(button.dataset.key)) button.classList.add("is-right");
    else if (button.dataset.key === picked) button.classList.add("is-wrong");
  });
}

function findQuestion(id) {
  return chapter.questions.find((question) => question.id === id);
}

document.querySelectorAll(".tab").forEach((button) => {
  button.addEventListener("click", () => setTab(button.dataset.tab));
});

prevBtn.addEventListener("click", () => {
  if (pageIndex > 0) {
    pageIndex -= 1;
    renderCurrentPage();
  }
});
nextBtn.addEventListener("click", () => {
  if (pageIndex < flatPages.length - 1) {
    pageIndex += 1;
    renderCurrentPage();
  }
});

bookSwitch.addEventListener("click", (event) => {
  const button = event.target.closest("[data-book]");
  if (!button) return;
  const book = chapter.books[Number(button.dataset.book)];
  jumpToPdfPage(book.start);
});

sectionsEl.addEventListener("click", (event) => {
  const button = event.target.closest("[data-page]");
  if (!button) return;
  jumpToPdfPage(Number(button.dataset.page));
});

sourceFilters.addEventListener("click", (event) => {
  const button = event.target.closest("[data-source]");
  if (!button) return;
  sourceFilter = button.dataset.source;
  renderSourceFilters();
  renderQuestions();
});

quizSearch.addEventListener("input", renderQuestions);

questionsEl.addEventListener("click", (event) => {
  const article = event.target.closest(".q");
  if (!article) return;
  const question = findQuestion(article.dataset.id);
  if (!question) return;
  const option = event.target.closest(".opt");
  if (option) {
    article.dataset.pick = option.dataset.key;
    applyMarks(article, question);
    return;
  }
  const reveal = event.target.closest(".reveal");
  if (!reveal) return;
  const solution = article.querySelector(".solution");
  const open = solution.hidden;
  solution.hidden = !open;
  article.classList.toggle("is-open", open);
  reveal.classList.toggle("is-open", open);
  reveal.textContent = open ? "收起答案" : "查看答案";
  if (open) {
    solution.querySelector(".answer-line strong").textContent = formatAnswer(question);
    solution.querySelector(".explain").innerHTML = formatExplain(question.explain);
    markSeen(question.id);
    const tag = article.querySelector(".tag.seen");
    if (!tag) {
      article.querySelector(".q-meta").insertAdjacentHTML("beforeend", `<span class="tag seen">看过</span>`);
    }
  }
  applyMarks(article, question);
});

let resizeTimer = 0;
window.addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    if (!document.querySelector("#panel-book").hidden) renderCurrentPage();
  }, 150);
});

document.addEventListener("keydown", (event) => {
  if (event.target.matches("input, textarea") || document.querySelector("#panel-book").hidden) return;
  if (event.key === "ArrowLeft") prevBtn.click();
  if (event.key === "ArrowRight") nextBtn.click();
});

async function main() {
  if (!chapterId) throw new Error("missing id");
  const response = await fetch(`data/${encodeURIComponent(chapterId)}.json`);
  if (!response.ok) throw new Error("missing chapter");
  chapter = await response.json();
  document.title = `${chapter.title} · 外科学复习`;
  titleEl.textContent = chapter.title;
  groupEl.textContent = chapter.group;
  const quizTab = document.querySelector('[data-tab="quiz"]');
  quizTab.textContent = `习题 ${chapter.questions.length}`;
  buildPageList();
  renderBookSwitch();
  renderSourceFilters();
  renderQuestions();
  syncBookChrome();
  await openPdf();
}

main().catch((error) => {
  console.error(error);
  if (!chapter) {
    titleEl.textContent = "这一章没有打开";
    stageStatus.textContent = "请从目录进入，并确认整个文件夹已经放在网站上。";
  } else {
    stageStatus.textContent = "教材没有打开。请确认用网站访问这个文件夹，而不是直接双击本地文件。";
  }
});
