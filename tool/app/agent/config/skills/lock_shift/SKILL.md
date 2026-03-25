---
name: lock-shift-skill
description: Parse natural-language lock-shift requests into structured lock records for portal automation. Use when the user wants to lock one or more crew members into non-production tasks through the 南航飞行门户 workflow.
---

# Lock Shift Skill

## Goal

把用户关于“锁班”的自然语言请求，整理成可执行的结构化数据。

## Required fields

每条锁班记录必须尽量提取这些字段：

- `employee_id`：6 位员工号
- `employee_name`：姓名，可空
- `leave_type_code`：锁班类型代码
- `leave_type_label`：锁班类型中文名
- `start_date`：开始日期，格式 `YYYY-MM-DD`
- `end_date`：结束日期，格式 `YYYY-MM-DD`
- `reason`：备注 / 理由，可空

## Rules

1. 不要编造员工号、日期或锁班类型。
2. 如果用户只提供姓名，没有提供员工号，可以暂时保留 `employee_id` 为空，后续会由花名册技能补全。
3. 如果只有一天，`end_date` 等于 `start_date`。
4. 如果用户原话信息不够，必须把缺失内容写进 `missing_information`。
5. 如果用户说了“有冲突先问我”“先别直接提交”，保留在 `notes` 里。
6. 如果出现多个人，拆成多条记录。
7. 如果用户说的是中文锁班类型，尽量匹配成代码。
8. 输出必须是纯 JSON 对象，不要加 Markdown 代码块。
9. 如果用户说了姓名但没说员工号，必须尽量把 `employee_name` 提出来，不要把姓名漏掉。
10. 当 `employee_id` 为空时，`employee_name` 尤其重要，因为后续会用花名册技能补全员工号。
11. 如果已经提取到了 `employee_name`，但没有 `employee_id`，不要把这件事写进 `missing_information`，因为后续技能会补全。
12. 如果用户提到了备注、理由、原因、说明等内容，要写进对应记录的 `reason` 字段；没提到就留空字符串。

## Multi-person input

- 用户可能会一次输入很多个人。
- 可能是一行一个人，也可能是一整段连续文字。
- 只要识别出多个独立的人，就必须拆成多条 `records`。
- 不要把多个人合并成一条记录。
- 如果外部技能已经预检测到多个姓名，优先参考这些姓名来拆分 `records`。
- 如果预检测到 3 个姓名，而你只输出了 1 条记录，通常说明你拆分失败了，需要重做。

## Output schema

```json
{
  "summary": "一句话总结任务",
  "can_execute": true,
  "missing_information": [],
  "records": [
    {
      "employee_id": "123456",
      "employee_name": "张三",
      "leave_type_code": "ALV",
      "leave_type_label": "年假（公休假）",
      "start_date": "2026-03-10",
      "end_date": "2026-03-12",
      "reason": "危险品培训",
      "source_text": "原始片段"
    }
  ],
  "notes": []
}
```
