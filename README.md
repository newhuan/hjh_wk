# 外科学复习

这个仓库是一个复习网站。`server.js` 用 Express 同时提供页面和刷题接口，做题记录写在 SQLite 文件里。部署时按下面做，不要改成纯静态站点。

仓库：https://github.com/newhuan/hjh_wk.git ，分支 `main`。克隆下来的目录就是站点根目录。

## 环境

- Node.js 18 或更高。本机验证过的版本是 18.19.1。
- npm。用仓库里的 `package-lock.json` 安装，命令是 `npm ci`。
- `better-sqlite3` 是原生模块。优先用它自带的预编译包。预编译包对不上当前系统和 Node 版本时，需要本机编译工具：macOS 装 Xcode Command Line Tools；Linux 装 `python3`、`make`、`g++`。
- 不要把另一台机器的 `node_modules` 拷过来。

没有密钥，也没有别的必填环境变量。只认 `PORT`，不设时监听 `8787`。

## 首次部署

1. 克隆并进入仓库：

```bash
git clone git@github.com:newhuan/hjh_wk.git
cd hjh_wk
```

2. 确认这些都在，缺了就不要启动：

- `package.json`、`package-lock.json`、`server.js`
- `index.html`、`chapter.html`、`css/`、`js/`
- `data/catalog.json`，以及 `data/c01.json` 到 `data/c27.json`
- `book/c01.pdf` 到 `book/c27.pdf`（知识点按章拆开的教材页）

3. 安装并启动：

```bash
npm ci
npm start
```

进程监听 `PORT`（默认 `8787`），绑定所有网卡。日志里的 `http://127.0.0.1:8787` 是本机打开用的地址。

4. 检查：

```bash
curl -sS http://127.0.0.1:${PORT:-8787}/api/catalog
```

应返回带 `groups` 的 JSON，而不是 404。再用浏览器打开首页，进入任一章的「习题」，提交一道题，刷新后这道题的对错还在。

## 数据

- 题目来自 `data/c01.json`–`data/c27.json`。每次启动都会按这些文件更新 `questions` 表，不会清空 `progress`。
- 对错、收藏、斩题在 `data/review.db`。SQLite 的 WAL 还会有 `data/review.db-wal` 和 `data/review.db-shm`。这三个文件已在 `.gitignore` 里，首次启动时自动创建。
- 更新或重启时保留 `data/review.db*`。删掉它们会清空做题记录；题目会在下次启动时从 JSON 重新导入。
- 不要把 `data/review.db` 提交进 Git。

## 更新已有部署

1. 停掉正在跑的 `node server.js`。
2. 留下 `data/review.db`、`data/review.db-wal`、`data/review.db-shm`。
3. 在仓库根目录 `git pull`。
4. `package-lock.json` 有变化时再执行 `npm ci`。
5. `npm start`，并重复上面的 `curl` 和做题检查。

## 长期运行

仓库里没有进程守护配置。在 Linux 上需要开机自启时，用 systemd，工作目录填仓库根目录：

```ini
[Service]
WorkingDirectory=/path/to/hjh_wk
ExecStart=/usr/bin/npm start
Restart=on-failure
Environment=PORT=8787
```

`ExecStart` 里的 npm 路径用这台机器上的实际路径。更新时先停服务，再按上一节拉取并启动。

## 不要这样做

- 不要用 `python -m http.server` 或其他静态服务器代替 `node server.js`。页面能打开，但 `/api/catalog`、`/api/chapters/:id`、`/api/progress` 不存在，做题记录不会保存。
- 不要把整本《外科学 十版》PDF 放回仓库。原书约 158MB，超过 GitHub 的 100MB 限制。知识点只用 `book/c01.pdf`–`book/c27.pdf`。
- 不要提交 `node_modules/`、`data/review.db`、`data/review.db-*`。
- 这个服务没有登录。能访问该端口的人都会读写同一份做题记录。只在自己的机器或可信网络上跑。
