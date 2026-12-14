import express from "express";
import Database from "better-sqlite3";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const root = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.join(root, "data");
const dbPath = path.join(dataDir, "review.db");
const port = Number(process.env.PORT || 8787);

const db = new Database(dbPath);
db.pragma("journal_mode = WAL");
db.exec(`
  CREATE TABLE IF NOT EXISTS questions (
    id TEXT PRIMARY KEY,
    chapter_id TEXT NOT NULL,
    display INTEGER NOT NULL,
    source TEXT,
    no INTEGER,
    kind TEXT,
    qtype TEXT,
    stem TEXT,
    options_json TEXT,
    answer TEXT,
    explain TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_questions_chapter ON questions(chapter_id, display);
  CREATE TABLE IF NOT EXISTS progress (
    question_id TEXT PRIMARY KEY,
    result TEXT,
    picked TEXT,
    favorite INTEGER NOT NULL DEFAULT 0,
    slashed INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL
  );
`);

function optionSignature(question) {
  return JSON.stringify(question.options || []);
}

function isSharedCase(stem) {
  const text = stem.trim();
  return /^[（(]材料题/.test(text) || text.includes("共用题干");
}

function isClinicalCase(stem) {
  if (/患者|患儿|孕妇|产妇/.test(stem)) return true;
  if (/(男|女)[性，,].{0,8}\d+\s*岁/.test(stem)) return true;
  return /\d+\s*岁/.test(stem) && /查体|就诊|入院|主诉|病史|来诊/.test(stem);
}

function assignTypes(questions) {
  const types = questions.map((question) => {
    if (question.kind === "short") return "问答";
    if (/^[A-H]{2,}$/.test(question.answer || "")) return "X";
    if (isSharedCase(question.stem || "")) return "A3";
    return "";
  });
  let index = 0;
  while (index < questions.length) {
    if (types[index] || questions[index].kind !== "choice") {
      index += 1;
      continue;
    }
    const signature = optionSignature(questions[index]);
    let end = index + 1;
    while (
      end < questions.length &&
      !types[end] &&
      questions[end].kind === "choice" &&
      optionSignature(questions[end]) === signature &&
      signature !== "[]"
    ) {
      end += 1;
    }
    if (end - index >= 2) {
      for (let cursor = index; cursor < end; cursor += 1) types[cursor] = "B";
      index = end;
    } else {
      index += 1;
    }
  }
  return types.map((type, cursor) => {
    if (type) return type;
    return isClinicalCase(questions[cursor].stem || "") ? "A2" : "A1";
  });
}

function syncQuestions() {
  const insert = db.prepare(`
    INSERT INTO questions (
      id, chapter_id, display, source, no, kind, qtype, stem, options_json, answer, explain
    ) VALUES (
      @id, @chapter_id, @display, @source, @no, @kind, @qtype, @stem, @options_json, @answer, @explain
    )
    ON CONFLICT(id) DO UPDATE SET
      display = excluded.display,
      source = excluded.source,
      no = excluded.no,
      kind = excluded.kind,
      qtype = excluded.qtype,
      stem = excluded.stem,
      options_json = excluded.options_json,
      answer = excluded.answer,
      explain = excluded.explain
  `);
  const files = fs.readdirSync(dataDir).filter((name) => /^c\d+\.json$/.test(name)).sort();
  const counts = {};
  const write = db.transaction(() => {
    for (const name of files) {
      const chapter = JSON.parse(fs.readFileSync(path.join(dataDir, name), "utf8"));
      const types = assignTypes(chapter.questions);
      chapter.questions.forEach((question, index) => {
        const qtype = types[index];
        counts[qtype] = (counts[qtype] || 0) + 1;
        insert.run({
          id: `${chapter.id}:${question.id}`,
          chapter_id: chapter.id,
          display: question.display,
          source: question.source,
          no: question.no,
          kind: question.kind,
          qtype,
          stem: question.stem,
          options_json: JSON.stringify(question.options || []),
          answer: question.answer || "",
          explain: question.explain || "",
        });
      });
    }
  });
  write();
  console.log("题型统计", counts);
}

function publicQuestion(row) {
  return {
    id: row.id,
    display: row.display,
    source: row.source,
    no: row.no,
    kind: row.kind,
    qtype: row.qtype,
    stem: row.stem,
    options: JSON.parse(row.options_json || "[]"),
    answer: row.answer,
    explain: row.explain,
    result: row.result || null,
    picked: row.picked || null,
    favorite: Boolean(row.favorite),
    slashed: Boolean(row.slashed),
  };
}

function saveOne(item) {
  const existing = db.prepare("SELECT * FROM progress WHERE question_id = ?").get(item.id);
  const next = {
    id: item.id,
    result: Object.prototype.hasOwnProperty.call(item, "result") ? item.result : existing?.result ?? null,
    picked: Object.prototype.hasOwnProperty.call(item, "picked") ? item.picked : existing?.picked ?? null,
    favorite: Object.prototype.hasOwnProperty.call(item, "favorite")
      ? (item.favorite ? 1 : 0)
      : existing?.favorite ?? 0,
    slashed: Object.prototype.hasOwnProperty.call(item, "slashed")
      ? (item.slashed ? 1 : 0)
      : existing?.slashed ?? 0,
    updated_at: new Date().toISOString(),
  };
  db.prepare(`
    INSERT INTO progress (question_id, result, picked, favorite, slashed, updated_at)
    VALUES (@id, @result, @picked, @favorite, @slashed, @updated_at)
    ON CONFLICT(question_id) DO UPDATE SET
      result = excluded.result,
      picked = excluded.picked,
      favorite = excluded.favorite,
      slashed = excluded.slashed,
      updated_at = excluded.updated_at
  `).run(next);
}

syncQuestions();

const app = express();
app.use(express.json({ limit: "2mb" }));

app.get("/api/catalog", (_req, res) => {
  const catalog = JSON.parse(fs.readFileSync(path.join(dataDir, "catalog.json"), "utf8"));
  const stats = db.prepare(`
    SELECT q.chapter_id AS id,
           SUM(CASE WHEN p.result = 'correct' THEN 1 ELSE 0 END) AS correct,
           SUM(CASE WHEN p.result = 'wrong' THEN 1 ELSE 0 END) AS wrong,
           SUM(CASE WHEN p.slashed = 1 THEN 1 ELSE 0 END) AS slashed
    FROM questions q
    LEFT JOIN progress p ON p.question_id = q.id
    GROUP BY q.chapter_id
  `).all();
  const byId = Object.fromEntries(stats.map((row) => [row.id, row]));
  for (const group of catalog.groups) {
    for (const chapter of group.chapters) {
      const row = byId[chapter.id] || { correct: 0, wrong: 0, slashed: 0 };
      const correct = Number(row.correct || 0);
      const wrong = Number(row.wrong || 0);
      const graded = correct + wrong;
      chapter.correct = correct;
      chapter.wrong = wrong;
      chapter.undone = chapter.questions - graded;
      chapter.slashed = Number(row.slashed || 0);
      chapter.accuracy = graded ? ((correct / graded) * 100).toFixed(2) : null;
    }
  }
  res.json(catalog);
});

app.get("/api/chapters/:id", (req, res) => {
  const rows = db.prepare(`
    SELECT q.*, p.result, p.picked, p.favorite, p.slashed
    FROM questions q
    LEFT JOIN progress p ON p.question_id = q.id
    WHERE q.chapter_id = ?
    ORDER BY q.display
  `).all(req.params.id);
  if (!rows.length) {
    res.status(404).json({ error: "没有这一章" });
    return;
  }
  res.json({ id: req.params.id, questions: rows.map(publicQuestion) });
});

app.post("/api/progress", (req, res) => {
  if (!req.body?.id) {
    res.status(400).json({ error: "缺少题目" });
    return;
  }
  saveOne(req.body);
  res.json({ ok: true });
});

app.post("/api/progress/batch", (req, res) => {
  const items = Array.isArray(req.body?.items) ? req.body.items : [];
  const write = db.transaction((list) => {
    for (const item of list) {
      if (item?.id) saveOne(item);
    }
  });
  write(items);
  res.json({ ok: true, count: items.length });
});

app.use(express.static(root));

app.listen(port, () => {
  console.log(`外科学复习 http://127.0.0.1:${port}`);
});
