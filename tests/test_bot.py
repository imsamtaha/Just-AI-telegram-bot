import asyncio
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest


class FakeClientSession:
    pass


class FakeClientTimeout:
    def __init__(self, total):
        self.total = total


sys.modules.setdefault(
    "aiohttp",
    SimpleNamespace(ClientSession=FakeClientSession, ClientTimeout=FakeClientTimeout),
)
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from bot import handle_update, send_message
from config import AssistantConfig, BotConfig, DEFAULT_ATLAS_DASHBOARD_URL, load_assistant_config, load_bot_config


class FakeResponse:
    def __init__(self) -> None:
        self.status_checked = False

    async def __aenter__(self):
        return self

    async def __aexit__(self, exc_type, exc, traceback):
        return False

    async def json(self):
        return {"ok": True}

    def raise_for_status(self) -> None:
        self.status_checked = True


class FakeSession:
    def __init__(self) -> None:
        self.payloads = []
        self.urls = []
        self.payload = None
        self.url = None
        self.response = FakeResponse()

    def post(self, url, json, **kwargs):
        self.url = url
        self.urls.append(url)
        self.payload = json
        self.payloads.append(json)
        return self.response


def test_load_assistant_config_requires_model(monkeypatch):
    monkeypatch.setenv("TELEGRAM_BOT_TOKEN", "telegram-token")
    monkeypatch.setenv("OPENAI_API_KEY", "openai-key")
    monkeypatch.delenv("OPENAI_MODEL", raising=False)

    with pytest.raises(RuntimeError, match="OPENAI_MODEL"):
        load_assistant_config()


def test_load_assistant_config_does_not_require_telegram_token(monkeypatch):
    monkeypatch.delenv("TELEGRAM_BOT_TOKEN", raising=False)
    monkeypatch.setenv("OPENAI_API_KEY", "openai-key")
    monkeypatch.setenv("OPENAI_MODEL", "example-model")
    monkeypatch.setenv("BOT_SYSTEM_PROMPT", "Be helpful")

    assert load_assistant_config() == AssistantConfig(
        openai_api_key="openai-key",
        openai_model="example-model",
        system_prompt="Be helpful",
    )


def test_load_bot_config_reads_environment(monkeypatch):
    monkeypatch.setenv("TELEGRAM_BOT_TOKEN", "telegram-token")
    monkeypatch.setenv("OPENAI_API_KEY", "openai-key")
    monkeypatch.setenv("OPENAI_MODEL", "example-model")
    monkeypatch.setenv("BOT_SYSTEM_PROMPT", "Be helpful")
    monkeypatch.setenv("POLL_TIMEOUT", "10")
    monkeypatch.setenv("ATLAS_DASHBOARD_URL", "https://example.test/atlas")

    config = load_bot_config()

    assert config == BotConfig(
        telegram_bot_token="telegram-token",
        openai_api_key="openai-key",
        openai_model="example-model",
        system_prompt="Be helpful",
        poll_timeout=10,
        atlas_dashboard_url="https://example.test/atlas",
    )


def test_send_message_splits_telegram_payload():
    session = FakeSession()
    config = BotConfig(
        telegram_bot_token="telegram-token",
        openai_api_key="openai-key",
        openai_model="example-model",
        system_prompt="Be helpful",
        poll_timeout=30,
    )

    asyncio.run(send_message(session, config, chat_id=123, text="x" * 5000))

    assert session.url == "https://api.telegram.org/bottelegram-token/sendMessage"
    assert [len(p["text"]) for p in session.payloads] == [4096, 904]
    assert "".join(p["text"] for p in session.payloads) == "x" * 5000
    assert session.response.status_checked


@pytest.mark.parametrize("command", ["/atlas", "/start atlas", "Atlas dashboard", "Open Atlas dashboard"])
def test_atlas_command_sends_dashboard_link_without_openai(command):
    session = FakeSession()
    config = BotConfig(
        telegram_bot_token="telegram-token",
        openai_api_key="openai-key",
        openai_model="example-model",
        system_prompt="Be helpful",
        poll_timeout=30,
    )

    asyncio.run(handle_update(session, config, {"message": {"chat": {"id": 123}, "text": command}}))

    assert session.payload["chat_id"] == 123
    assert "ATLAS Intelligence" in session.payload["text"]
    assert "sign in" not in session.payload["text"].lower()
    assert "sign-in" not in session.payload["text"].lower()
    assert session.payload["reply_markup"] == {
        "inline_keyboard": [[{"text": "Open ATLAS dashboard", "url": DEFAULT_ATLAS_DASHBOARD_URL}]]
    }
    assert DEFAULT_ATLAS_DASHBOARD_URL == "https://justai-atlas.online/"
    assert session.response.status_checked


def test_atlas_command_supports_group_bot_suffix_and_configured_url():
    session = FakeSession()
    config = BotConfig(
        telegram_bot_token="telegram-token",
        openai_api_key="openai-key",
        openai_model="example-model",
        system_prompt="Be helpful",
        poll_timeout=30,
        atlas_dashboard_url="https://example.test/atlas",
    )

    asyncio.run(handle_update(session, config, {"message": {"chat": {"id": 123}, "text": "/atlas@JustAIBot"}}))

    assert session.payload["reply_markup"]["inline_keyboard"][0][0]["url"] == "https://example.test/atlas"


from openai_client import OPENAI_RESPONSES_URL, create_openai_response


class FakeJsonResponse(FakeResponse):
    async def json(self):
        return {"output_text": "Hello from AI"}


class FakeOpenAISession(FakeSession):
    def __init__(self) -> None:
        super().__init__()
        self.headers = None
        self.response = FakeJsonResponse()

    def post(self, url, **kwargs):
        self.url = url
        self.payload = kwargs["json"]
        self.headers = kwargs["headers"]
        return self.response


def test_create_openai_response_builds_responses_payload():
    session = FakeOpenAISession()

    reply = asyncio.run(
        create_openai_response(
            session=session,
            api_key="openai-key",
            model="example-model",
            system_prompt="Be helpful",
            user_text="Hello",
        )
    )

    assert reply == "Hello from AI"
    assert session.url == OPENAI_RESPONSES_URL
    assert session.headers == {"Authorization": "Bearer openai-key"}
    assert session.payload == {
        "model": "example-model",
        "instructions": "Be helpful",
        "input": "Hello",
    }


@pytest.mark.parametrize("command", ["/start", "/help", "/creative"])
def test_telegram_help_lists_creative_tools_without_openai(command):
    session = FakeSession()
    config = BotConfig("openai-key", "example-model", "Be helpful", "telegram-token", 30)
    update = {"message": {"chat": {"id": 123, "type": "private"}, "text": command}}

    asyncio.run(handle_update(session, config, update))

    for option in ("/video", "/copyedit", "/brand", "/storyboard"):
        assert option in session.payload["text"]


def test_lebanese_entry_and_command(monkeypatch, tmp_path):
    from unittest.mock import AsyncMock
    from memory import Memory

    session = FakeSession()
    config = BotConfig("key", "model", "Base", "token", 30)
    model = AsyncMock(return_value="أكيد")
    monkeypatch.setattr("bot.call_openai", model)
    memory = Memory(tmp_path / "memory.db")

    def send(text):
        message = {"chat": {"id": 123, "type": "private"}, "text": text}
        asyncio.run(handle_update(session, config, {"message": message}, memory))

    send("/start")
    assert "/ar" in session.payload["text"]
    assert "/en" in session.payload["text"]
    assert "/plugins" not in session.payload["text"]
    send("/ar")
    assert "يا هلا" in session.payload["text"]
    send("برمجة Fix this")
    assert "Lebanese Arabic" in model.call_args.args[3]
    assert "Use Lebanese Arabic" in model.call_args.args[3]
    send("barmaje 3tine example")
    assert model.call_args.args[2] == "3tine example"
    assert "Arabizi" in model.call_args.args[3]
    send("/en")
    send("Hello")
    assert "Use English" in model.call_args.args[3]
    memory.close()


def test_saved_skills_are_private_and_activate_as_user_content(monkeypatch, tmp_path):
    from unittest.mock import AsyncMock
    from memory import Memory

    session = FakeSession()
    config = BotConfig("openai-key", "example-model", "Base instructions", "telegram-token", 30)
    model = AsyncMock(return_value="Result")
    monkeypatch.setattr("bot.call_openai", model)
    path = tmp_path / "memory.db"
    memory = Memory(path)

    def send(text, chat_id=123, chat_type="private"):
        update = {"message": {"chat": {"id": chat_id, "type": chat_type}, "text": text}}
        asyncio.run(handle_update(session, config, update, memory))

    send("/addskill editor احذف التكرار")
    send("/skills")
    assert "editor" in session.payload["text"]
    memory.close()
    memory = Memory(path)
    send("/skill editor أهلاً", chat_id=124)
    send("/skill editor أهلاً", chat_type="group")
    model.assert_not_awaited()
    send("/skill editor أهلاً")
    assert "احذف التكرار" in model.call_args.args[2]
    assert "أهلاً" in model.call_args.args[2]
    assert "احذف التكرار" not in model.call_args.args[3]
    send("/delskill editor")
    send("/skill editor أهلاً")
    model.assert_awaited_once()
    memory.close()


@pytest.mark.parametrize(("command", "focus"), [
    ("/coding Fix a test", "software"),
    ("/personal Organize my week", "personal"),
    ("برمجة أصلح الاختبار", "software"),
    ("مساعد رتّب أسبوعي", "personal"),
])
def test_bilingual_assistance_modes(monkeypatch, command, focus):
    from unittest.mock import AsyncMock

    session = FakeSession()
    config = BotConfig("openai-key", "example-model", "Be helpful", "telegram-token", 30)
    model = AsyncMock(return_value="Result")
    monkeypatch.setattr("bot.call_openai", model)
    update = {"message": {"chat": {"id": 123, "type": "private"}, "text": command}}
    asyncio.run(handle_update(session, config, update))

    assert focus in model.call_args.args[3]
    assert "Arabic" in model.call_args.args[3]
    assert model.call_args.args[2] == command.split(maxsplit=1)[1]



@pytest.mark.parametrize("first_message", ["kifak", "/start", "/ar"])
def test_private_welcome_only_once_after_restart(tmp_path, monkeypatch, first_message):
    from unittest.mock import AsyncMock
    from memory import Memory

    config = BotConfig("key", "model", "Base", "token", 30)
    session = FakeSession()
    provider = AsyncMock(return_value="AI reply")
    monkeypatch.setattr("bot.call_openai", provider)
    path = tmp_path / "bot.sqlite3"

    def send(text, chat_type="private"):
        message = {"chat": {"id": 123, "type": chat_type}, "text": text}
        asyncio.run(handle_update(session, config, {"message": message}, memory))

    memory = Memory(path)
    send(first_message)
    assert sum("inline_keyboard" in payload.get("reply_markup", {}) for payload in session.payloads) == 1
    assert len(session.payloads) == (2 if first_message == "kifak" else 1)
    if first_message == "kifak":
        assert session.payloads[-1]["text"] == "AI reply"

    memory.close()
    memory = Memory(path)
    session.payloads.clear()
    send("kifak")
    assert [payload["text"] for payload in session.payloads] == ["AI reply"]
    session.payloads.clear()
    send("kifak", "group")
    assert [payload["text"] for payload in session.payloads] == ["AI reply"]
    memory.close()


def test_register_start_as_first_private_command_in_both_languages():
    from bot import register_private_commands

    session = FakeSession()
    config = BotConfig("key", "model", "Base", "token", 30)
    asyncio.run(register_private_commands(session, config))

    assert session.url.endswith("/setMyCommands")
    assert len(session.payloads) == 2
    assert session.payloads[0].get("language_code") is None
    assert session.payloads[1]["language_code"] == "ar"
    assert session.response.status_checked
    for payload in session.payloads:
        assert payload["scope"] == {"type": "all_private_chats"}
        assert payload["commands"][0]["command"] == "start"
        assert "plugins" not in {row["command"] for row in payload["commands"]}


def test_start_exposes_working_inline_menu_buttons():
    session = FakeSession()
    config = BotConfig("key", "model", "Base", "token", 30)
    update = {"message": {"chat": {"id": 123, "type": "private"}, "text": "/start"}}

    asyncio.run(handle_update(session, config, update))

    markup = session.payload["reply_markup"]
    buttons = [button for row in markup["inline_keyboard"] for button in row]
    assert {button["callback_data"] for button in buttons if "callback_data" in button} >= {
        "cmd:/ar", "cmd:/en", "cmd:/help", "cmd:/creative"
    }
    assert any(button.get("url") == DEFAULT_ATLAS_DASHBOARD_URL for button in buttons)


def test_callback_query_answers_and_routes_language_button():
    session = FakeSession()
    config = BotConfig("key", "model", "Base", "token", 30)
    update = {
        "callback_query": {
            "id": "callback-123",
            "data": "cmd:/ar",
            "message": {"chat": {"id": 123, "type": "private"}},
        }
    }

    asyncio.run(handle_update(session, config, update))

    assert [url.rsplit("/", 1)[-1] for url in session.urls] == ["answerCallbackQuery", "sendMessage"]
    assert session.payloads[0] == {"callback_query_id": "callback-123"}
    assert "يا هلا" in session.payloads[1]["text"]


def test_polling_requests_callback_query_updates():
    from bot import TELEGRAM_ALLOWED_UPDATES

    assert "callback_query" in TELEGRAM_ALLOWED_UPDATES
