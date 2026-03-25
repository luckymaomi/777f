from __future__ import annotations

import json
from pathlib import Path


def load_json(path: Path) -> dict:
    with path.open("r", encoding="utf-8") as file:
        return json.load(file)


def load_settings(base_dir: Path) -> dict:
    settings_path = base_dir / "config" / "settings.json"
    if not settings_path.exists():
        raise FileNotFoundError(f"找不到配置文件: {settings_path}")
    return load_json(settings_path)


def load_leave_types(base_dir: Path) -> dict[str, str]:
    path = base_dir / "config" / "leave_types.json"
    if not path.exists():
        raise FileNotFoundError(f"找不到锁班类型配置: {path}")
    return load_json(path)


def load_skill_text(base_dir: Path) -> str:
    path = base_dir / "config" / "skills" / "lock_shift" / "SKILL.md"
    if not path.exists():
        raise FileNotFoundError(f"找不到技能文件: {path}")
    return path.read_text(encoding="utf-8")
