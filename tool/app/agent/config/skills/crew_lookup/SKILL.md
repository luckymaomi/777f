---
name: crew-lookup-skill
description: Read the crew roster Excel file and resolve a crew member name to employee id. Use when the lock-shift request contains a person name but no employee id.
---

# Crew Lookup Skill

## Goal

当用户只给出姓名，没有给员工号时，从花名册 Excel 中补全员工号。

## Input

- 姓名
- 花名册 Excel 文件

## Data source

- 默认读取 `template/机组花名册.xlsx`
- 第一列是员工号
- 第二列是姓名

## Rules

1. 先做精确姓名匹配。
2. 如果精确匹配不到，再尝试唯一的模糊匹配。
3. 如果匹配到多个员工号，不要猜，必须要求用户明确。
4. 如果完全找不到，也不要猜。
5. 只补全员工号，不改动用户原始业务意图。
