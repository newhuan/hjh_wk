const TYPE_FILTERS = [
  ["全部", "all"],
  ["单选题", "single"],
  ["A1型题", "A1"],
  ["B型题", "B"],
  ["A3/A4型题", "A3"],
  ["A2型题", "A2"],
  ["X型题", "X"],
  ["问答题", "问答"],
];

const quizState = {
  chapterId: "",
  questions: [],
  mode: "fast",
  slash: "all",
  type: "all",
  klass: "all",
  source: "all",
  keyword: "",
  currentId: null,
  opened: false,
  draft: "",
  shortShown: "",
  session: new Map(),
  testSubmitted: false,
  online: false,
};

function quizEscape(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function quizExplain(raw) {
  if (!raw) return "";
  return raw.split("\n").map((line) => {
    const trimmed = line.trim();
    if (!trimmed) return "";
    let html = quizEscape(trimmed).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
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

function answerText(question) {
  if (question.kind === "choice" && /^[A-H]+$/.test(question.answer || "")) {
    return question.answer.split("").join("、");
  }
  return question.answer || "（题库里这道题没有单独的答案行）";
}

function lettersMatch(picked, answer) {
  const left = (picked || "").split("").sort().join("");
  const right = (answer || "").split("").sort().join("");
  return Boolean(left) && left === right;
}

function filteredQuestions() {
  const keyword = quizState.keyword.toLowerCase();
  return quizState.questions.filter((question) => {
    if (quizState.mode === "test" && question.kind !== "choice") return false;
    if (quizState.slash === "yes" && !question.slashed) return false;
    if (quizState.slash === "no" && question.slashed) return false;
    if (quizState.type === "single" && !["A1", "A2", "A3", "B"].includes(question.qtype)) return false;
    if (!["all", "single"].includes(quizState.type) && question.qtype !== quizState.type) return false;
    if (quizState.klass === "wrong" && question.result !== "wrong") return false;
    if (quizState.klass === "favorite" && !question.favorite) return false;
    if (quizState.klass === "undone" && question.result) return false;
    if (quizState.source !== "all" && question.source !== quizState.source) return false;
    if (!keyword) return true;
    const options = (question.options || []).map((option) => option.text).join(" ");
    return `${question.stem} ${options}`.toLowerCase().includes(keyword);
  });
}

function currentQuestion() {
  return quizState.questions.find((question) => question.id === quizState.currentId) || null;
}

function bubbleClass(question) {
  const classes = ["bubble"];
  if (question.id === quizState.currentId && quizState.opened) classes.push("is-current");
  if (quizState.mode === "test" && !quizState.testSubmitted) {
    if (quizState.session.has(question.id)) classes.push("is-answered");
    return classes.join(" ");
  }
  if (question.result === "correct") classes.push("is-correct");
  if (question.result === "wrong") classes.push("is-wrong");
  return classes.join(" ");
}

function answerVisible(question) {
  if (!question) return false;
  if (quizState.mode === "recite") return true;
  if (question.result === "correct" || question.result === "wrong") {
    return quizState.mode !== "test" || quizState.testSubmitted;
  }
  return quizState.shortShown === question.id;
}

function renderStats() {
  const list = filteredQuestions();
  const correct = list.filter((question) => question.result === "correct").length;
  const wrong = list.filter((question) => question.result === "wrong").length;
  const undone = list.length - correct - wrong;
  const graded = correct + wrong;
  const rate = graded ? ((correct / graded) * 100).toFixed(2) : "0.00";
  const node = document.querySelector("#quiz-stats");
  if (!node) return;
  node.textContent = `当前共${list.length}题，对${correct}题，错${wrong}题，未做${undone}题，正确率${rate}%`;
}

function renderGrid() {
  const grid = document.querySelector("#bubble-grid");
  if (!grid) return;
  const list = filteredQuestions();
  grid.innerHTML = list.length
    ? list.map((question) => {
      return `<button type="button" class="${bubbleClass(question)}" data-bubble="${quizEscape(question.id)}">${question.display}</button>`;
    }).join("")
    : `<p class="empty">没有符合条件的题目。</p>`;
}

function optionButtons(question, revealed) {
  const draft = quizState.draft || "";
  const answer = new Set((question.answer || "").split(""));
  return (question.options || []).map((option) => {
    const picked = draft.includes(option.key);
    let mark = picked ? " is-picked" : "";
    if (revealed && answer.has(option.key)) mark += " is-right";
    else if (revealed && picked) mark += " is-wrong";
    return `<li><button type="button" class="opt${mark}" data-key="${quizEscape(option.key)}"><b>${quizEscape(option.key)}</b><span>${quizEscape(option.text)}</span></button></li>`;
  }).join("");
}

function renderCard() {
  const card = document.querySelector("#quiz-card");
  if (!card) return;
  const list = filteredQuestions();
  if (!quizState.opened || !list.length) {
    card.innerHTML = `<p class="quiz-hint">${quizState.mode === "fast" ? "点上面的题号开始做。绿的是做对，红的是做错，灰的是还没做。" : "这一组里没有题目。"}</p>`;
    return;
  }
  const question = currentQuestion();
  if (!question || !list.some((item) => item.id === question.id)) {
    card.innerHTML = `<p class="quiz-hint">点题号打开题目。</p>`;
    return;
  }
  const revealed = answerVisible(question);
  const index = list.findIndex((item) => item.id === question.id);
  const typeName = { A1: "A1型题", A2: "A2型题", A3: "A3/A4型题", B: "B型题", X: "X型题", 问答: "问答题" }[question.qtype] || "";
  const flags = [
    question.favorite ? `<span class="tag">已收藏</span>` : "",
    question.slashed ? `<span class="tag">已斩</span>` : "",
  ].join("");
  const choices = question.kind === "choice"
    ? `<ul class="opts">${optionButtons(question, revealed)}</ul>`
    : "";
  let actions = "";
  if (quizState.mode === "recite") {
    actions = gradeButtons(question);
  } else if (quizState.mode === "test" && !quizState.testSubmitted) {
    actions = `<button type="button" class="reveal" data-action="stash">选好了</button>
      <button type="button" class="reveal" data-action="handin">交卷</button>`;
  } else if (!revealed && question.kind === "choice") {
    actions = `<button type="button" class="reveal" data-action="submit">提交</button>`;
  } else if (!revealed && question.kind === "short") {
    actions = `<button type="button" class="reveal" data-action="show-short">查看答案</button>`;
  } else {
    actions = `${gradeButtons(question)}<button type="button" class="reveal" data-action="redo">重做</button>`;
  }
  const solution = revealed
    ? `<div class="solution">
        <p class="answer-line">答案 <strong>${quizEscape(answerText(question))}</strong></p>
        <div class="explain">${quizExplain(question.explain)}</div>
      </div>`
    : "";
  card.innerHTML = `<article class="q ${revealed ? "is-open" : ""}">
    <div class="q-meta">
      <span class="q-no">${String(question.display).padStart(2, "0")}</span>
      <span class="tag">${quizEscape(question.source)}</span>
      <span class="tag">${quizEscape(typeName)}</span>
      ${flags}
    </div>
    <p class="stem">${quizEscape(question.stem)}</p>
    ${choices}
    <div class="card-actions">
      <button type="button" class="reveal" data-action="prev" ${index <= 0 ? "disabled" : ""}>上一题</button>
      ${actions}
      <button type="button" class="reveal" data-action="next" ${index >= list.length - 1 ? "disabled" : ""}>下一题</button>
      <button type="button" class="reveal ${question.favorite ? "is-open" : ""}" data-action="favorite">${question.favorite ? "取消收藏" : "收藏"}</button>
      <button type="button" class="reveal ${question.slashed ? "is-open" : ""}" data-action="slash">${question.slashed ? "取消斩题" : "斩题"}</button>
    </div>
    ${solution}
  </article>`;
  card.classList.toggle("is-open", revealed);
}

function gradeButtons(question) {
  if (question.kind !== "short" && quizState.mode !== "recite") return "";
  return `<button type="button" class="reveal" data-action="mark-correct">答对了</button>
    <button type="button" class="reveal" data-action="mark-wrong">答错了</button>`;
}

function syncPills() {
  const root = document.querySelector("#quiz-root");
  if (!root) return;
  root.querySelectorAll("[data-mode]").forEach((button) => {
    button.classList.toggle("is-on", button.dataset.mode === quizState.mode);
  });
  root.querySelectorAll("[data-slash]").forEach((button) => {
    button.classList.toggle("is-on", button.dataset.slash === quizState.slash);
  });
  root.querySelectorAll("[data-type]").forEach((button) => {
    button.classList.toggle("is-on", button.dataset.type === quizState.type);
  });
  root.querySelectorAll("[data-class]").forEach((button) => {
    button.classList.toggle("is-on", button.dataset.class === quizState.klass);
  });
  root.querySelectorAll("[data-source-filter]").forEach((button) => {
    button.classList.toggle("is-on", button.dataset.sourceFilter === quizState.source);
  });
}

function refresh() {
  syncPills();
  renderGrid();
  renderStats();
  renderCard();
}

async function saveProgress(question, patch) {
  Object.assign(question, patch);
  refresh();
  if (!quizState.online) {
    const status = document.querySelector("#quiz-status");
    if (status) status.textContent = "记录服务没连上，这次结果没有写入数据库。";
    return;
  }
  const response = await fetch("/api/progress", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id: question.id, ...patch }),
  });
  const status = document.querySelector("#quiz-status");
  if (status) status.textContent = response.ok ? "" : "这题的记录没有保存上。";
}

function move(step) {
  const list = filteredQuestions();
  const index = list.findIndex((question) => question.id === quizState.currentId);
  const next = list[index + step];
  if (!next) return;
  quizState.currentId = next.id;
  quizState.opened = true;
  quizState.draft = "";
  refresh();
}

async function submitCurrent() {
  const question = currentQuestion();
  if (!question || !quizState.draft) {
    const status = document.querySelector("#quiz-status");
    if (status) status.textContent = "先选一个选项。";
    return;
  }
  if (quizState.mode === "test") {
    quizState.session.set(question.id, quizState.draft);
    const status = document.querySelector("#quiz-status");
    if (status) status.textContent = "已记下，交卷后才显示对错。";
    refresh();
    return;
  }
  const result = lettersMatch(quizState.draft, question.answer) ? "correct" : "wrong";
  await saveProgress(question, { result, picked: quizState.draft });
}

async function handIn() {
  const items = [];
  for (const [id, picked] of quizState.session) {
    const question = quizState.questions.find((item) => item.id === id);
    if (!question) continue;
    const result = lettersMatch(picked, question.answer) ? "correct" : "wrong";
    question.result = result;
    question.picked = picked;
    items.push({ id, result, picked });
  }
  quizState.testSubmitted = true;
  refresh();
  if (!items.length) {
    quizState.testSubmitted = false;
    const status = document.querySelector("#quiz-status");
    if (status) status.textContent = "还没有记下选择。";
    refresh();
    return;
  }
  if (!quizState.online) return;
  const response = await fetch("/api/progress/batch", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ items }),
  });
  const status = document.querySelector("#quiz-status");
  if (status) status.textContent = response.ok ? "已交卷。" : "交卷结果没有保存上。";
}

function onQuizClick(event) {
  const bubble = event.target.closest("[data-bubble]");
  if (bubble) {
    quizState.currentId = bubble.dataset.bubble;
    quizState.opened = true;
    quizState.draft = quizState.session.get(quizState.currentId) || "";
    refresh();
    document.querySelector("#quiz-card")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    return;
  }
  const mode = event.target.closest("[data-mode]");
  if (mode) {
    quizState.mode = mode.dataset.mode;
    quizState.opened = quizState.mode !== "fast";
    quizState.testSubmitted = false;
    quizState.session.clear();
    quizState.draft = "";
    if (quizState.opened) {
      const list = filteredQuestions();
      quizState.currentId = (list.find((question) => !question.result) || list[0] || {}).id || null;
    }
    refresh();
    return;
  }
  const slash = event.target.closest("[data-slash]");
  if (slash) {
    quizState.slash = slash.dataset.slash;
    if (quizState.mode === "fast") quizState.opened = false;
    refresh();
    return;
  }
  const type = event.target.closest("[data-type]");
  if (type) {
    quizState.type = type.dataset.type;
    if (quizState.mode === "fast") quizState.opened = false;
    refresh();
    return;
  }
  const klass = event.target.closest("[data-class]");
  if (klass) {
    quizState.klass = klass.dataset.class;
    if (quizState.mode === "fast") quizState.opened = false;
    refresh();
    return;
  }
  const source = event.target.closest("[data-source-filter]");
  if (source) {
    quizState.source = source.dataset.sourceFilter;
    if (quizState.mode === "fast") quizState.opened = false;
    refresh();
    return;
  }
  const key = event.target.closest("[data-key]");
  if (key) {
    const question = currentQuestion();
    if (!question || answerVisible(question)) return;
    const letter = key.dataset.key;
    if (question.qtype === "X") {
      const set = new Set(quizState.draft.split("").filter(Boolean));
      if (set.has(letter)) set.delete(letter);
      else set.add(letter);
      quizState.draft = [...set].sort().join("");
    } else {
      quizState.draft = letter;
    }
    renderCard();
    return;
  }
  const action = event.target.closest("[data-action]");
  if (!action || action.disabled) return;
  const question = currentQuestion();
  if (action.dataset.action === "prev") move(-1);
  if (action.dataset.action === "next") move(1);
  if (action.dataset.action === "submit" || action.dataset.action === "stash") submitCurrent();
  if (action.dataset.action === "handin") handIn();
  if (action.dataset.action === "show-short" && question) {
    quizState.shortShown = question.id;
    renderCard();
  }
  if (action.dataset.action === "mark-correct" && question) saveProgress(question, { result: "correct" });
  if (action.dataset.action === "mark-wrong" && question) saveProgress(question, { result: "wrong" });
  if (action.dataset.action === "redo" && question) {
    quizState.draft = "";
    saveProgress(question, { result: null, picked: null });
  }
  if (action.dataset.action === "favorite" && question) {
    saveProgress(question, { favorite: !question.favorite });
  }
  if (action.dataset.action === "slash" && question) {
    saveProgress(question, { slashed: !question.slashed });
  }
}

function pill(label, attr, value, on) {
  return `<button type="button" class="pill${on ? " is-on" : ""}" ${attr}="${quizEscape(value)}">${quizEscape(label)}</button>`;
}

function renderShell() {
  const root = document.querySelector("#quiz-root");
  const sources = ["all", ...new Set(quizState.questions.map((question) => question.source))];
  const sourceRow = sources.length > 2
    ? `<div class="filter-line"><span class="filter-name">来源</span><div class="pills">${sources.map((source) => pill(source === "all" ? "全部" : source, "data-source-filter", source, source === "all")).join("")}</div></div>`
    : "";
  root.innerHTML = `
    <div class="filter-line">
      <span class="filter-name">模式</span>
      <div class="pills">
        ${pill("练习模式", "data-mode", "practice", false)}
        ${pill("快刷模式", "data-mode", "fast", true)}
        ${pill("测试模式", "data-mode", "test", false)}
        ${pill("背题模式", "data-mode", "recite", false)}
      </div>
    </div>
    <div class="filter-line">
      <span class="filter-name">斩题</span>
      <div class="pills">
        ${pill("全部", "data-slash", "all", true)}
        ${pill("已斩", "data-slash", "yes", false)}
        ${pill("未斩", "data-slash", "no", false)}
      </div>
    </div>
    <div class="filter-line">
      <span class="filter-name">题型</span>
      <div class="pills">${TYPE_FILTERS.map(([label, value]) => pill(label, "data-type", value, value === "all")).join("")}</div>
    </div>
    <div class="filter-line">
      <span class="filter-name">分类</span>
      <div class="pills">
        ${pill("全部", "data-class", "all", true)}
        ${pill("做错的", "data-class", "wrong", false)}
        ${pill("收藏的", "data-class", "favorite", false)}
        ${pill("未做的", "data-class", "undone", false)}
      </div>
    </div>
    ${sourceRow}
    <label class="search quiz-search">
      <span class="search-label">搜题</span>
      <input id="quiz-search" type="search" placeholder="题干或选项" autocomplete="off">
    </label>
    <div class="sheet">
      <div id="bubble-grid" class="bubble-grid"></div>
      <p id="quiz-stats" class="quiz-stats"></p>
    </div>
    <p id="quiz-status" class="quiz-status"></p>
    <div id="quiz-card"></div>
  `;
  root.querySelector("#quiz-search").addEventListener("input", (event) => {
    quizState.keyword = event.target.value.trim();
    if (quizState.mode === "fast") quizState.opened = false;
    refresh();
  });
  root.addEventListener("click", onQuizClick);
}

async function initQuiz(chapterId) {
  quizState.chapterId = chapterId;
  const root = document.querySelector("#quiz-root");
  const response = await fetch(`/api/chapters/${encodeURIComponent(chapterId)}`);
  if (!response.ok) throw new Error("quiz api");
  const payload = await response.json();
  quizState.online = true;
  quizState.questions = payload.questions;
  renderShell();
  refresh();
  if (root) root.dataset.ready = "1";
}

window.initQuiz = initQuiz;
