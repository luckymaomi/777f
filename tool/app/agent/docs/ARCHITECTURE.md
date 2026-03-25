# 当前架构说明

## 一句话架构

现在这套系统可以理解成：

`自然语言入口 + DeepSeek 解析 + 花名册技能补全 + 旧自动化执行 + 报告留痕`

现在已经开始往“未来可扩展的多业务 Agent 共用一个网页后台”演进，但当前真正启用的只有锁班 agent。

入口已经有两种：

- 终端入口
- 网页 Agent 入口

## 目录结构

```text
agent/
├─ main.py
├─ web_runtime/
│  ├─ base_service.py
│  ├─ event_hub.py
│  └─ http_server.py
├─ web_services/
│  └─ lock_shift_service.py
├─ config/
│  ├─ settings.json
│  ├─ leave_types.json
│  └─ skills/
│     ├─ lock_shift/SKILL.md
│     └─ crew_lookup/SKILL.md
├─ lock_agent/
│  ├─ agent_service.py
│  ├─ config_loader.py
│  ├─ deepseek_client.py
│  ├─ parser.py
│  ├─ crew_directory.py
│  ├─ legacy_adapter.py
│  ├─ reporter.py
│  └─ models.py
└─ runs/
```

网页前端入口位于：

```text
tool/app/agent/
├─ index.html
├─ main.css
├─ main.js
├─ _shared/
│  ├─ agent-client.js
│  └─ agent-shell.css
```

## 运行流程

### 1. 用户输入

入口在 `main.py`。

支持几种方式：

- 直接运行后交互输入
- `--text` 直接传一段文本
- `--input-file` 从文件读
- `--preview` 只解析不执行
- `--serve` 启动网页聊天后台

### 2. Agent 主流程编排

`lock_agent/agent_service.py` 是主编排器。

它负责：

- 读取配置
- 初始化 DeepSeek 客户端
- 初始化解析器
- 初始化 `crew_lookup skill`
- 在需要时初始化旧自动化执行器
- 输出阶段日志
- 写运行报告

当以网页模式运行时：

- `web_runtime/http_server.py` 会启动统一的多 Agent HTTP 后台
- `web_services/lock_shift_service.py` 负责锁班页
- 网页通过接口发消息
- 网页通过 SSE 实时接收思考过程、阶段日志和状态变化

### 3. lock_shift skill：意图解析

`lock_agent/parser.py` 会把：

- 用户原话
- `config/skills/lock_shift/SKILL.md`
- 锁班类型表 `config/leave_types.json`
- 当前日期
- 来自花名册 skill 的预检测提示

一起交给 DeepSeek。

DeepSeek 返回结构化 JSON 后，再做一次本地规范化：

- 统一员工号格式
- 统一日期格式
- 尝试补齐结束日期
- 保留可选备注字段 `reason`
- 尝试根据中文标签补锁班类型代码
- 检查缺失信息

### 4. crew_lookup skill：花名册补全

`lock_agent/crew_directory.py` 负责读 Excel 花名册，并在需要时：

- 检测原文里提到的姓名
- 给 LLM 提供“多人输入”预检测提示
- 用姓名去匹配员工号
- 清理已经过时的“缺少员工号”提示

它不是一个死板的“永远先跑的强制步骤”，但只要发现员工号缺失，就应该稳定介入。

### 5. 多人输入重试机制

当前为了提高稳定性，系统增加了一层“按花名册预检测姓名数量，再决定是否重试解析”的机制。

意思很简单：

- 如果原文里明显提到了多个人
- 但 LLM 只拆出了 1 条记录

那就说明这次拆分大概率不对，应该带着更强提示再解析一次。

## 6. legacy tool：真正执行锁班

`lock_agent/legacy_adapter.py` 负责连接旧自动化能力。

这里的定位很重要：

- Agent 不负责重新发明网页自动化
- Agent 负责决定“要做什么”
- legacy tool 负责“具体怎么点网页”

这就是“Agent + Tool”的典型分工。

在当前版本里，它按“单任务单生命周期”工作：

- 每次任务都会新开浏览器
- 任务完成或失败后都会自动关闭浏览器
- 下一次任务再重新开始新的完整流程
- 如果解析结果里带了 `reason`，会在表单里的备注输入框继续补填

### 这个执行器当前还保留的现实逻辑

- 登录页面
- 进入非生产任务录入页面
- 按记录逐条填表
- 提交并检查冲突
- 检测到冲突或执行异常时，当前任务直接停止
- 执行完成后浏览器保持打开，方便人工检查

## 7. reporter：报告留痕

`lock_agent/reporter.py` 会把每次运行结果写到 `runs/时间戳/`。

当前会保留：

- `report.json`
- `report.txt`

这样做的价值有三个：

1. 可回看
2. 可排错
3. 以后可以作为审计和任务历史基础

## 8. 网页聊天模式的额外机制

网页模式不是简单把终端窗口搬到网页上，而是多了一层服务端包装。

这层包装现在负责：

- 单任务占用控制：同一时间只允许一个任务真正处理
- 非占用用户禁发：只提示“当前有任务正在处理，请稍等”
- 聊天式追问：信息不完整时继续用聊天补充，不弹按钮
- 实时事件推送：前端能看到思考过程、skill 日志和执行状态

## Skill 和 Tool 在这个项目里的区别

### Skill

在这个项目里，skill 更偏“业务脑子”：

- 告诉模型要怎么理解锁班业务
- 告诉系统什么时候应该读花名册
- 告诉解析器多人输入该怎么拆

Skill 主要承载：

- 规则
- 约束
- 领域知识
- 局部工作流

### Tool

在这个项目里，tool 更偏“动手能力”：

- 读 Excel
- 调 DeepSeek API
- 操作浏览器
- 写报告

Tool 主要承载：

- 可执行动作
- 外部系统交互
- 确定性的输入输出

## 为什么现在这套结构是合理的

因为它做到了三件关键事情：

1. 没推翻旧资产，而是复用了旧自动化
2. 把“业务理解”从硬编码里抽到了 skill + parser
3. 把项目控制在一个开发小白也能维护的复杂度内

## 当前架构的边界

现在还没有：

- 数据库
- 常驻任务队列
- 统一事件总线
- 多 Agent 协作
- Web 管理后台

这些以后都可以有，但当前不是必须。

## 给未来 AI 的一句话

如果要继续升级，请优先保持这个分层关系不要乱：

- 业务规则进 `SKILL.md`
- 业务编排进 `agent_service.py`
- 外部执行进 `tool / adapter`
- 用户可调参数进 `config/`
