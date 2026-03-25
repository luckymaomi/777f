from __future__ import annotations

import json
from typing import Any


class DeepSeekConfigurationError(RuntimeError):
    pass


class DeepSeekAuthenticationError(RuntimeError):
    pass


class DeepSeekClient:
    _PLACEHOLDER_API_KEYS = {
        "",
        "your-api-key",
        "your-api_key",
        "your_api-key",
        "your_api_key",
        "yourapikey",
        "<your-api-key>",
        "<your_api_key>",
        "your key",
    }

    def __init__(self, llm_settings: dict):
        self.base_url = llm_settings.get("base_url", "https://api.deepseek.com").rstrip("/")
        self.api_key = llm_settings.get("api_key", "").strip()
        self.model = llm_settings.get("model", "deepseek-reasoner")
        self.temperature = llm_settings.get("temperature", 0.1)
        self.max_tokens = llm_settings.get("max_tokens", 1800)
        self.timeout_seconds = llm_settings.get("timeout_seconds", 120)
        self.show_reasoning_stream = bool(llm_settings.get("show_reasoning_stream", True))
        self.show_answer_stream = bool(llm_settings.get("show_answer_stream", True))

    def available(self) -> bool:
        return self.get_configuration_error() is None

    def get_configuration_error(self) -> str | None:
        if self._is_placeholder_api_key(self.api_key):
            return "请先在 config/settings.json 里填写 DeepSeek API Key。"
        return None

    def chat_json(
        self,
        system_prompt: str,
        user_prompt: str,
        stream_listener=None,
    ) -> dict[str, Any]:
        configuration_error = self.get_configuration_error()
        if configuration_error:
            raise DeepSeekConfigurationError(configuration_error)

        import requests

        url = f"{self.base_url}/chat/completions"
        headers = {
            "Authorization": f"Bearer {self.api_key}",
            "Content-Type": "application/json",
        }
        payload = self._build_payload(system_prompt=system_prompt, user_prompt=user_prompt)

        try:
            response = requests.post(
                url,
                headers=headers,
                json=payload,
                timeout=self.timeout_seconds,
                stream=True,
            )
            response.raise_for_status()
        except requests.HTTPError as error:
            status_code = error.response.status_code if error.response is not None else 0
            if status_code in {401, 403}:
                raise DeepSeekAuthenticationError(
                    "当前 DeepSeek API Key 无效，请先在 config/settings.json 里设置正确的 API Key。"
                ) from error
            raise RuntimeError(f"DeepSeek 请求失败：{error}") from error
        except requests.RequestException as error:
            raise RuntimeError(f"DeepSeek 请求失败：{error}") from error

        reasoning_buffer = ""
        answer_buffer = ""
        printed_reasoning_start = False
        printed_answer_start = False

        for raw_line in response.iter_lines(decode_unicode=True):
            if not raw_line:
                continue

            line = raw_line.strip()
            if not line.startswith("data:"):
                continue

            data_str = line[5:].strip()
            if data_str == "[DONE]":
                break

            chunk = json.loads(data_str)
            delta = self._extract_delta(chunk)
            if not delta:
                continue

            reasoning_piece = delta.get("reasoning_content") or ""
            answer_piece = delta.get("content") or ""

            if reasoning_piece:
                reasoning_buffer += reasoning_piece
                if stream_listener:
                    stream_listener("reasoning", reasoning_piece)
                if self.show_reasoning_stream:
                    if not printed_reasoning_start:
                        printed_reasoning_start = True
                    print(reasoning_piece, end="", flush=True)

            if answer_piece:
                answer_buffer += answer_piece
                if stream_listener:
                    stream_listener("answer", answer_piece)
                if self.show_answer_stream:
                    if not printed_answer_start and printed_reasoning_start:
                        print("\n", end="", flush=True)
                    printed_answer_start = True
                    print(answer_piece, end="", flush=True)

        if printed_reasoning_start or printed_answer_start:
            print("\n")

        if not answer_buffer.strip():
            raise RuntimeError("DeepSeek 没有返回可解析的内容。")

        return self._safe_load_json(answer_buffer)

    def _build_payload(self, system_prompt: str, user_prompt: str) -> dict[str, Any]:
        payload = {
            "model": self.model,
            "max_tokens": self.max_tokens,
            "response_format": {"type": "json_object"},
            "stream": True,
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
        }

        if self.model != "deepseek-reasoner":
            payload["temperature"] = self.temperature

        return payload

    @staticmethod
    def _extract_delta(chunk: dict[str, Any]) -> dict[str, Any]:
        choices = chunk.get("choices") or []
        if not choices:
            return {}

        delta = choices[0].get("delta")
        if isinstance(delta, dict):
            return delta
        return {}

    @staticmethod
    def _safe_load_json(content: str) -> dict[str, Any]:
        cleaned = content.strip()
        if cleaned.startswith("```"):
            cleaned = cleaned.removeprefix("```json").removeprefix("```").strip()
            if cleaned.endswith("```"):
                cleaned = cleaned[:-3].strip()
        return json.loads(cleaned)

    @classmethod
    def _is_placeholder_api_key(cls, api_key: str) -> bool:
        normalized = (api_key or "").strip().strip("\"'").lower()
        normalized = normalized.replace("_", "-")
        return normalized in cls._PLACEHOLDER_API_KEYS
