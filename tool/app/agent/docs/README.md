# Agent 文档入口

如果你是人，或者你是在一个新的 AI 对话窗口里接手这个项目，请先看这份。

## 一句话说明

`agent` 现在是一个“先把架构整理好、当前只启用锁班业务 Agent”的实验项目。

它的目标不是做一个泛用聊天机器人，而是把原来的“锁班自动化脚本”升级成一个：

- 能听懂自然语言
- 能自己调用技能补全信息
- 能复用旧自动化工具完成执行
- 能留下运行报告

的最小业务闭环 Agent。

## 建议阅读顺序

1. `docs/PROJECT_INTENT.md`：先知道这个项目为什么存在
2. `docs/TRANSFORMATION_PLAN.md`：再知道它准备怎么演进
3. `docs/ARCHITECTURE.md`：再看现在到底是怎么跑起来的
4. `docs/DEVELOPMENT_RULES.md`：最后看后续开发规范
5. `docs/REFERENCE_GUIDE.md`：如果要继续升级，再看参考学习路径

## 你应该先记住的 5 件事

1. 这是“业务 Agent”，不是“纯 RPA 脚本”了。
2. 但它也不是要抛弃 RPA，而是要把 RPA 变成 Agent 的执行工具。
3. 项目主人是开发小白，所以结构必须简单、配置必须集中、文档必须能看懂。
4. 当前最重要的是把“锁班”这个单一业务场景跑通、跑稳，而不是一下子做成通用平台。
5. 未来如果删掉 `reference-projects/`，本目录下的文档也应该足够让新的 AI 接手继续开发。
6. 现在已经有网页 Agent 模式：前后端都统一放在 `tool/app/agent/`，后台通过 `python tool/app/agent/main.py --serve` 启动；当前只启用锁班 agent

## 当前最关键的入口文件

- `main.py`：CLI 启动入口
- `web_runtime/http_server.py`：多 Agent 网页后台入口
- `web_services/lock_shift_service.py`：锁班网页服务
- `lock_agent/agent_service.py`：主流程编排
- `lock_agent/parser.py`：用 DeepSeek 做意图解析
- `lock_agent/crew_directory.py`：读花名册、补员工号
- `lock_agent/legacy_adapter.py`：调用旧锁班自动化
- `config/settings.json`：主要配置
- `config/skills/lock_shift/SKILL.md`：锁班解析规则
- `config/skills/crew_lookup/SKILL.md`：花名册补全规则

## 为什么这里还保留参考资料笔记

因为 `reference-projects/` 之后可能会被删除。

所以这里已经把最重要的思路重新写进文档里，并额外保留了一份最关键的原始参考：

- `docs/reference-preserved/claw0_s01_agent_loop.md`

这份材料的意义很简单：

> Agent 的最小本质，不是“会不会自动点网页”，而是“会不会在循环里理解、决策、调用工具、继续推进任务”。
