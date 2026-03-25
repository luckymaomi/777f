# 参考资料指南

这份文档的目的不是“把参考项目全抄一遍”，而是告诉未来继续开发的人：

- 哪些参考最值得看
- 应该学什么
- 适合借到本项目里的是什么
- 什么时候不该照搬

## 先记住一句话

参考项目是“思路来源”，不是“必须原样照搬的模板”。

`agent` 应该吸收它们的架构思想，但继续保持自己的业务聚焦和简单结构。

## 一、最值得保留的核心参考

### 1. claw0

来源：

- 原仓库：`reference-projects/claw0-main/claw0-main`
- 已保留一份关键材料：`docs/reference-preserved/claw0_s01_agent_loop.md`

最值得学什么：

- Agent 最小循环
- `stop_reason` 驱动分支
- 工具调用不是外挂，而是循环的一部分
- 后续所有高级能力，都是在最小循环之上叠加

对本项目最有用的启发：

- 不要把 Agent 理解成“一个大提示词”
- Agent 是“输入 -> 理解 -> 工具/动作 -> 结果反馈 -> 继续推进”的循环
- 以后如果要做更长流程，可以继续沿着这个方向演化

### 2. learn-claude-code

来源：

- 原仓库：`reference-projects/learn-claude-code-main/learn-claude-code-main`

最值得学什么：

- Skill 不是装饰品，而是领域工作说明书
- 一个 Agent 的成长路径：循环、工具、计划、子任务、知识按需加载、上下文管理
- 不是每个知识点都塞进系统提示词，而是需要时再加载

对本项目最有用的启发：

- 当前项目应该继续保持“小而专”
- 真正通用的能力，要在需求出现后再抽象
- 不要一开始就做成很重的框架

### 3. BashClaw

来源：

- 原仓库：`reference-projects/BashClaw-main/BashClaw-main`

最值得学什么：

- 一个 Agent 如何长成“能接多个入口”的产品壳
- Gateway、Channels、UI、插件系统这些概念分别放哪一层
- 多端接入时，应该共用后端 Agent，而不是每个平台各写一套逻辑

对本项目最有用的启发：

- 未来如果要做网页、消息端、控制台，核心 Agent 应该保持一套
- 多端只是入口层，不应该污染业务核心

### 4. KODE SDK

来源：

- 原仓库：`reference-projects/kode-agent-sdk-main/kode-agent-sdk-main`

最值得学什么：

- 长时运行 Agent
- 事件驱动
- 持久化
- 恢复与分叉
- 多 Agent 协作

对本项目最有用的启发：

- 如果以后锁班 Agent 要变成常驻服务，KODE 的思路很有价值
- 但它更适合中后期，不适合当前就整体照搬

## 二、对本项目的“借鉴优先级”

### 现在立刻能借的

- claw0 的最小 Agent 循环思维
- learn-claude-code 的 skill 思维
- 参考项目里的“最小增量演进”方法

### 中期可以借的

- BashClaw 的 gateway / channel 思路
- 更像产品化 Agent 的目录组织方式

### 暂时只做了解的

- KODE SDK 的长时运行、多 Agent、恢复机制

不是因为它不好，而是因为现在这个项目还没走到那一步。

## 三、这些参考对 `agent` 的具体落点

### 已经落地的部分

- `lock_shift skill`：吸收了“技能即业务说明”的思路
- `crew_lookup skill`：吸收了“按需补充局部能力”的思路
- `agent_service.py`：已经有最小业务编排器的形状
- `legacy_adapter.py`：把旧自动化当作 tool，而不是主脑

### 后面可以继续落地的部分

- 更清晰的 skill 注册机制
- 更通用的执行器接口
- 更标准的任务状态和事件输出
- 更稳定的多轮任务推进

## 四、未来 AI 的学习顺序建议

如果未来有新的 AI 要继续升级这个项目，推荐学习顺序：

1. 先读本目录文档，理解当前业务目标
2. 看 `docs/reference-preserved/claw0_s01_agent_loop.md`
3. 再去理解 `learn-claude-code` 的 skill / task / context 思想
4. 需要做多端产品时，再看 BashClaw
5. 需要做长时运行与服务编排时，再看 KODE SDK

## 五、不要误学的地方

看参考项目时，最容易犯的错有两个：

### 错误 1：看到高级框架就想全部照搬

问题是：

- 当前项目规模还没到那个阶段
- 一旦照搬，复杂度会暴涨

### 错误 2：只学界面，不学 Agent 本体

比如只学：

- Web 壳
- 控制台
- 消息接入

却没学：

- 任务怎么理解
- skill 怎么设计
- tool 怎么衔接

那最后会变成“套了个 AI 皮的旧自动化”。

## 六、给未来 AI 的一句话

真正应该从这些参考里学到的，不是“目录长什么样”，而是：

> 怎么把一个具体业务，分成 Agent 的脑子、Skill 的知识、Tool 的动作，然后一步一步长大。
