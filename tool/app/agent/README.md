# 锁班 Agent（agent）

这是一个最小但结构清楚的「锁班 Agent」示例。

它做的事情不是直接让你粘贴固定格式，而是先让 DeepSeek 理解你的自然语言，再把结果整理成结构化锁班记录，最后复用你原来的 Playwright 锁班逻辑去执行。

现在这个版本有两个特点：

- 只走 DeepSeek，不再做规则兜底解析
- 终端会流式打印 DeepSeek 的思考过程和结构化输出
- 如果你只说姓名，Agent 会自动去花名册 Excel 里补员工号
- 解析完成后默认直接执行，不再先问你要不要开始

## 这个版本能做什么

- 接收自然语言任务，比如：
  - `把 123456 张三 2026-03-10 到 2026-03-12 锁年假`
  - `帮我把李四 654321 明天锁地面班`
  - `把下面这些人都锁班，冲突的先停下来问我`
- 调 DeepSeek 把原话整理成结构化数据
- 预览解析结果，发现缺信息时提醒你补充
- 复用原 `tool/app/lock-entry-helper/app.py` 的登录、填表、提交、冲突处理逻辑
- 执行后保存一份运行报告到 `runs/`

## 目录说明

```text
tool/app/agent/
├── main.py
├── requirements.txt
├── config/
│   ├── settings.json
│   ├── leave_types.json
│   └── skills/
│       └── lock_shift/
│           └── SKILL.md
├── lock_agent/
│   ├── agent_service.py
│   ├── config_loader.py
│   ├── deepseek_client.py
│   ├── legacy_adapter.py
│   ├── models.py
│   ├── parser.py
│   └── reporter.py
└── runs/
```

## 怎么跑

### 1. 安装依赖

```bash
cd "tool/app/agent"
pip install -r requirements.txt
playwright install chromium
```

### 2. 填 DeepSeek 配置

打开 `config/settings.json`，把 `api_key` 改成你自己的；默认的 `your-api-key` 只是假值，会被直接判定为未配置。

默认模型已经改成 `deepseek-reasoner`，这样更容易看到思考过程。

### 3. 启动

```bash
python main.py
```

## 网页 Agent 模式

除了终端模式，现在也支持网页 Agent 模式。

### 1. 启动 Python 后台

在 `777f` 根目录执行：

```bash
python tool/app/agent/main.py --serve
```

或者直接用脚本：

```text
scripts/windows/start-agent.cmd
```

Linux / 国产图形系统可以用：

```text
scripts/linux/start-agent.sh
```

默认监听地址：

```text
http://0.0.0.0:8765
```

### 2. 打开网页入口

启动站点后，打开：

```text
tool/app/agent/index.html
```

也可以直接在工具首页点击：

```text
agent
```

### 3. 网页模式的特点

- 聊天式输入，不需要表单式操作
- 实时看到 DeepSeek 思考过程
- 信息缺失时，Agent 会继续追问
- 同一时间只允许一个任务真正处理
- 当前有人处理任务时，其他人会被临时禁用并提示稍等
- 每个任务都是一个独立生命周期，任务结束后浏览器会自动关闭

现在 `--serve` 启动的是统一网页后台，但当前只接入了锁班 agent 页面：

- `tool/app/agent/index.html`：智能锁班 agent

## 推荐输入方式

你可以直接说人话：

```text
把 123456 张三 从 2026-03-10 到 2026-03-12 锁年假。
如果冲突先停下来问我。
END
```

也可以更省字，直接只报姓名：

```text
请帮我把伍文彬 2026-03-10 到 2026-03-12 锁年假
END
```

也支持一次输入多个人：

```text
帮我把下面这些人锁班：
伍文彬 2026-03-10 到 2026-03-12 锁年假
马天浩 2026-03-08 锁健康疗养
李星龙 2026-03-09 锁地面班
END
```

也可以批量：

```text
把下面这些人锁班：
123456 张三 ALV 2026-03-10 2026-03-12
654321 李四 GRD 2026-03-11 2026-03-11
END
```

## 设计思路

- `DeepSeek` 负责“听懂人话”
- `crew_lookup skill` 负责“读花名册 Excel，把姓名补成员工号”
- `SKILL.md` 负责“约束业务规则”
- `legacy_adapter.py` 负责“复用原锁班脚本”
- `reporter.py` 负责“留痕和回放”

## 花名册配置

默认读取：

`template/机组花名册.xlsx`

你也可以在 `config/settings.json` 里改：

```json
"skills": {
  "crew_lookup": {
    "enabled": true,
    "excel_path": "template/机组花名册.xlsx"
  }
}
```

## 执行完成后

执行完锁班后，浏览器不会立刻关闭。

你可以继续在页面上检查结果、手动补点，等你看完了再回到终端按回车关闭浏览器。

## 只预览不执行

如果你只想看解析结果，不想真的开始锁班：

```bash
python main.py --preview
```
