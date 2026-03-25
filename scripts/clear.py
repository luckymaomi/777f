from __future__ import annotations

import shutil
from pathlib import Path


def remove_directory(path: Path) -> None:
    if path.exists() and path.is_dir():
        shutil.rmtree(path)


def clear_directory_contents(path: Path) -> list[Path]:
    path.mkdir(parents=True, exist_ok=True)
    removed: list[Path] = []

    for child in sorted(path.iterdir(), key=lambda item: item.name.lower()):
        removed.append(child)
        if child.is_dir():
            shutil.rmtree(child)
        else:
            child.unlink()

    return removed


def main() -> None:
    root_dir = Path(__file__).resolve().parent.parent
    runs_dir = root_dir / "tool" / "app" / "agent" / "runs"

    pycache_dirs = sorted(
        [path for path in root_dir.rglob("__pycache__") if path.is_dir()],
        key=lambda item: str(item).lower(),
    )

    removed_pycache: list[str] = []
    for path in pycache_dirs:
        removed_pycache.append(path.relative_to(root_dir).as_posix())
        remove_directory(path)

    cleared_runs_items = [
        path.relative_to(root_dir).as_posix()
        for path in clear_directory_contents(runs_dir)
    ]

    print("清理完成。")
    print("")

    print("已删除的 __pycache__ 目录:")
    if removed_pycache:
        for item in removed_pycache:
            print(f"- {item}")
    else:
        print("- 没有找到 __pycache__ 目录")

    print("")
    print("已清空的 runs 内容:")
    if cleared_runs_items:
        for item in cleared_runs_items:
            print(f"- {item}")
    else:
        print("- runs 目录原本就是空的")

    print("")
    print(f"保留的 runs 目录: {runs_dir.relative_to(root_dir).as_posix()}")


if __name__ == "__main__":
    main()
