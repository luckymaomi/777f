# 开发规范（按当前仓库现状）

## 项目定位

`777f` 现在不是单一的“纯前端离线工具箱”，而是一个混合项目：

- 根站点和工具导航是静态 HTML/CSS/JS
- 多数工具直接在浏览器中运行
- 一部分工具页面只是下载/说明入口，真正功能由本地 Python 脚本执行
- `tool/app/agent/` 是独立的 Agent 子系统，包含网页前端、本地 Python 后台、DeepSeek 接口调用和 Playwright 自动化

当前仓库没有 `package.json`、`pyproject.toml` 或前端构建流程，整体以原生静态文件和少量 Python 脚本为主。

现在补充了一个轻量测试体系：

- 使用 `Vitest`
- 测试目录统一放在根目录 `tests/`
- 重点覆盖工具入口冒烟、日期规则和 Excel 导出回归

## 本地启动

### 主站

推荐直接运行：

```bash
start_index.cmd
```

等价方式：

```bash
python -m http.server 4567
```

然后打开：

```text
http://localhost:4567/index.html
```

不建议再按旧文档那样直接双击 `index.html` 用 `file://` 打开，因为仓库里有多处 `fetch`、模板读取和跨页面资源引用，HTTP 启动更稳定。

### 测试

安装依赖：

```bash
cmd /c npm install
```

运行全部测试：

```bash
cmd /c npm test
```

常用命令：

```bash
cmd /c npm run test:smoke
cmd /c npm run test:tool
```

### Agent 子系统

首次使用：

```bash
cd tool/app/agent
pip install -r requirements.txt
playwright install chromium
```

然后填写：

```text
tool/app/agent/config/settings.json
```

至少要把 `llm.api_key` 改成真实可用的 DeepSeek Key。

启动网页后台：

```bash
python tool/app/agent/main.py --serve
```

默认监听：

```text
http://0.0.0.0:8765
```

网页入口仍然是：

```text
tool/app/agent/index.html
```

### 其他 Python 工具

当前仓库中至少有以下几类非纯前端工具：

- `tool/app/lock-entry-helper/`：Playwright 自动化锁班脚本，页面主要提供说明和下载入口
- `tool/app/flight-stats-helper/`：Playwright + `openpyxl` + `colorama`
- `tool/app/oa-read-helper/`：Playwright + `colorama`
- `tool/app/file-batch-tool/`：单文件 Tkinter 图形工具

这些工具的 `index.html` 往往只是说明页，真实运行方式以各自目录中的 `README.md`、`requirements.txt` 或页面展示命令为准。

## 当前结构

```text
├── index.html
├── README.md
├── DEVELOPMENT.md
├── start_index.cmd
├── assets/
├── home/
│   ├── config.js
│   ├── main.css
│   └── main.js
├── libs/
├── scripts/
│   ├── clear.py
│   ├── force_push.cmd
│   └── push.cmd
├── template/
│   ├── 机组花名册.xlsx
│   ├── 机组花名册-样例.xlsx
│   ├── 通用批量锁班模板.xlsx
│   ├── 飞行经历起落数查询模板.xlsx
│   └── word-filler-sample/
└── tool/
    ├── index.html
    ├── tools-data.js
    ├── tools-render.js
    └── app/
        ├── agent/
        ├── bill-gantt/
        ├── crew-extract-id/
        ├── crew-flight-stats/
        ├── crew-match-name-id/
        ├── excel-to-markdown/
        ├── file-batch-tool/
        ├── flight-filter/
        ├── flight-stats-helper/
        ├── focus-crew/
        ├── hotel-bill-check/
        ├── image-tool/
        ├── lock-entry-helper/
        ├── md-diff/
        ├── oa-read-helper/
        ├── pdf-stamp/
        ├── pdf-tool/
        ├── training-tools-suite/
        ├── word-template-filler/
        └── word-to-markdown/
```

当前 `tool/app/` 下共有 20 个工具目录。

## 关键约定

### 工具列表

- `tool/tools-data.js` 是工具导航的单一数据源
- 当前分类只有 5 个：`common`、`general`、`hotel`、`manual`、`other`
- `tool/index.html` 只负责搜索、分类标签、工具卡片和底部工具数量显示

### 路径规则

- 根页面加载 `home/main.css`、`home/config.js`、`home/main.js`
- 工具统一入口格式是 `tool/app/<tool-name>/index.html`
- 工具目录内引用公共库和模板时，继续使用：
  - `../../../libs/xxx`
  - `../../../template/xxx`

### 第三方库

- 前端依赖直接放在 `libs/`
- 当前是“直接引入产物文件”的仓库，不使用 npm 安装和打包
- 只有真的需要全站复用的库才放入 `libs/`

## 新增或修改工具

### 新增浏览器工具

1. 在 `tool/app/` 下创建新目录，例如 `tool/app/my-tool/`
2. 至少提供 `index.html`，复杂逻辑拆到 `main.js`
3. 在 `tool/tools-data.js` 中补一条工具配置
4. 如需公共依赖，优先复用 `libs/` 中已有文件

示例：

```javascript
{ name: '工具名', desc: '描述', entry: 'my-tool' }
```

### 新增 Python 工具

1. 仍然在 `tool/app/<tool-name>/` 下建独立目录
2. 把脚本、README、依赖文件放在同目录内
3. 页面里明确写出安装依赖和运行命令
4. 如果只是下载页，也照样要在 `tool/tools-data.js` 中登记

### 修改 Agent

改 `tool/app/agent/` 前，先看：

1. `tool/app/agent/AGENTS.md`
2. `tool/app/agent/docs/README.md`

并遵守当前结构方向：

- 配置尽量集中在 `config/`
- 优先复用 `legacy_adapter.py`，不要重写整套旧自动化
- 网页后台目前基于 Python 标准库 `http.server` 和 SSE，不是 Flask / FastAPI
- 行为变化后要同步更新 `tool/app/agent/docs/`

## 敏感文件与配置

- `template/机组花名册.xlsx` 当前被多个功能直接依赖：
  - `crew-match-name-id`
  - `crew-flight-stats`
  - `agent` 的 `crew_lookup`
- `template/机组花名册-样例.xlsx` 是样例文件
- `tool/app/agent/config/settings.json` 里包含 LLM 配置，提交前不要写入真实 API Key

如果后续要对外分发或公开仓库，需要再次确认 `template/机组花名册.xlsx` 是否应该继续保留为真实文件。

## 维护脚本

- `python scripts/clear.py`
  - 删除仓库内所有 `__pycache__`
  - 清空 `tool/app/agent/runs/`
- `scripts/push.cmd`
  - 执行 `git add .`、按提示提交并推送到 `origin master`
- `scripts/force_push.cmd`
  - 会把远端地址设置为 `https://github.com/agentjz/777f`
  - 然后强制推送到 `master`
  - 仅在明确需要覆盖远端时使用

## 当前已知遗留

- 根页免责声明仍写着“所有工具均在浏览器本地运行”，这与 `agent` 需要调用 DeepSeek API、部分 Python 工具要操作外部系统的现状并不完全一致
- `tool/app/lock-entry-helper/index.html` 仍然引用了 `../../../docs/viewer.html?doc=lock-entry-helper`，但根目录当前并没有 `docs/`
- `tool/app/agent/README.md` 仍提到 `scripts/windows/start-agent.cmd` 和 `scripts/linux/start-agent.sh`，仓库里目前并不存在这两个脚本

## 浏览器兼容

推荐 Chromium 内核浏览器，例如 Chrome 或 Edge。
