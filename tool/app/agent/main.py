import sys
from pathlib import Path


HELP_TEXT = """锁班 Agent（agent）

用法：
  python main.py
  python main.py --serve
  python main.py --text "把 123456 张三 2026-03-10 到 2026-03-12 锁年假"
  python main.py --text "把 伍文彬 2026-03-10 到 2026-03-12 锁年假"
  python main.py --input-file request.txt
  python main.py --preview

默认行为：
  解析完成后直接开始执行锁班

首次使用前请先安装依赖：
  pip install -r requirements.txt
  playwright install chromium
"""


def main() -> None:
    if "--help" in sys.argv or "-h" in sys.argv:
        print(HELP_TEXT)
        return

    base_dir = Path(__file__).resolve().parent

    if "--serve" in sys.argv:
        try:
            from web_runtime.http_server import run_platform_server
        except ModuleNotFoundError as error:
            print("缺少运行依赖。")
            print("请先执行：pip install -r requirements.txt")
            print("然后执行：playwright install chromium")
            print(f"当前缺少模块：{error.name}")
            return

        from lock_agent.config_loader import load_settings

        settings = load_settings(base_dir)
        server_settings = settings.get("server", {}) or {}
        host = str(server_settings.get("host", "0.0.0.0")).strip() or "0.0.0.0"
        port = int(server_settings.get("port", 8765))
        run_platform_server(base_dir=base_dir, host=host, port=port)
        return

    try:
        from lock_agent.agent_service import LockShiftAgent
    except ModuleNotFoundError as error:
        print("缺少运行依赖。")
        print("请先执行：pip install -r requirements.txt")
        print("然后执行：playwright install chromium")
        print(f"当前缺少模块：{error.name}")
        return

    agent = LockShiftAgent(base_dir=base_dir)
    agent.run_cli()


if __name__ == "__main__":
    main()
