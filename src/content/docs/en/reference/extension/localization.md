---
title: Extension Localization
description: Use a locales directory to provide multilingual display names, field descriptions, and enum labels for an extension
sidebar:
  order: 3
---

An extension can ship a `locales/` directory to provide multilingual text for its display name, configuration field descriptions, and enum options without changing the config model. Loading is implemented in `SRACore/extension/locales.py`.

## Directory Layout

```text
extensions/
└── helloworld/
    ├── __init__.py
    ├── locales/
    │   ├── zh-CN.json
    │   ├── en-US.json
    │   └── ru-RU.json
    └── ...
```

Files must be UTF-8 encoded (no BOM) and named exactly `zh-CN.json`, `en-US.json`, and `ru-RU.json`. Other file names are ignored; the supported language set is fixed by `SUPPORTED_LANGS`, and adding a language requires a code change.

## Fallback Rules

- The current UI language comes from `Display.Language` in `settings.json`, mapped to BCP-47 to pick the file.
- When a key is missing, an empty string, or an empty list in the current language, it falls back to `zh-CN.json`.
- When Chinese is also missing, the model/decorator text is kept.
- A missing file or invalid JSON only logs a warning and skips that file; extension loading is unaffected.
- No localization is applied when the extension directory cannot be resolved (for example, it is not a directory package).

Switching the UI language requires an application restart; after restart, the frontend fetches schema and extension lists again and shows the new language.

## Key Rules

`locales/*.json` is a **flat** JSON object whose keys contain dots; it is not a nested object. Supported keys:

| Key | Purpose |
| --- | --- |
| `name` | Extension display name, overriding the decorator `name` |
| `description` | Extension description, overriding the decorator `description` |
| `<field>.title` | Configuration field title |
| `<field>.description` | Configuration field description |
| `<field>.labels` | Enum option labels, in the same order as `enum` |

`<field>` is the property name in the JSON Schema generated from the config model: use the **alias** when the field declares one, otherwise the field name.

Only **root-level** `properties` are processed. Fields inside nested models or array items are not localized; set `title` / `description` directly in the model for those.

## Example

Config model:

```python
from typing import Literal

from pydantic import BaseModel, Field


class HelloConfig(BaseModel):
    enabled: bool = Field(True, description="是否启用")
    mode: Literal["simple", "advanced"] = "simple"
    target: str = Field("世界", alias="targetName")
```

`locales/zh-CN.json`:

```json
{
  "name": "问候",
  "description": "向目标发送问候",
  "enabled.description": "是否启用问候扩展",
  "mode.title": "运行模式",
  "mode.description": "simple 只发送一次，advanced 连续发送",
  "mode.labels": ["简单", "进阶"],
  "targetName.title": "问候对象"
}
```

`locales/en-US.json`:

```json
{
  "name": "Greeting",
  "description": "Send a greeting to the target",
  "enabled.description": "Enable the greeting extension",
  "mode.title": "Mode",
  "mode.description": "simple sends once, advanced sends repeatedly",
  "mode.labels": ["Simple", "Advanced"],
  "targetName.title": "Greeting target"
}
```

`locales/ru-RU.json`:

```json
{
  "name": "Приветствие",
  "description": "Отправляет приветствие указанному получателю",
  "enabled.description": "Включить расширение приветствия",
  "mode.title": "Режим",
  "mode.description": "simple — один раз, advanced — несколько раз",
  "mode.labels": ["Простой", "Расширенный"],
  "targetName.title": "Получатель"
}
```

## When It Applies and Precedence

Localization is not written at registration time. It is **composed on demand** for the current language in these calls:

| Call | Result |
| --- | --- |
| `extension_registry.get_schema(id)` | Field `title`, `description`, and `x-enum-labels` replaced with the current language |
| `extension_registry.get_all_schemas()` | Same as above, for every extension |
| `extension_registry.get_meta(id)` | Returns localized `name` / `description` for the extension list |

Precedence and limitations:

- `labels` are only written when the field has `enum` and the schema does **not** already contain `x-enum-labels`; labels injected dynamically by extension code are never overwritten.
- Root `name` / `description` take precedence over decorator arguments; missing localization falls back to the decorator values.
- `labels` are not validated against `enum`; a wrong count or order misrenders options in the frontend.
- Repeated `apply()` calls are idempotent and do not stack replacements.

## Checklist

- The directory is named `locales` and files are `zh-CN.json` / `en-US.json` / `ru-RU.json`, UTF-8 without BOM.
- JSON is a flat object with dotted keys, not nested objects such as `{ "mode": { "description": ... } }`.
- For fields using `alias`, keys match the alias exactly.
- Enum label count matches the number of `enum` options, in the same order.
- Every field you want localized is at the root level; put nested text directly into the model.
- After editing, run `extension reload` or restart the app, then switch the UI language to verify fallback behavior.
