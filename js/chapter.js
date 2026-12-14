const params = new URLSearchParams(location.search);
const chapterId = params.get("id") || "";
const PDF_URL = `book/${encodeURIComponent(chapterId)}.pdf`;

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
let chapter = null;
let pdfDoc = null;
let flatPages = [];
let pageIndex = 0;
let renderToken = 0;
function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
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
  syncBookChrome();
  const quizTask = initQuiz(chapterId).catch((error) => {
    console.error(error);
    const root = document.querySelector("#quiz-root");
    if (root) root.innerHTML = `<p class="empty">做题记录需要先运行 node server.js，再用浏览器打开这个地址。</p>`;
  });
  await Promise.all([quizTask, openPdf()]);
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
