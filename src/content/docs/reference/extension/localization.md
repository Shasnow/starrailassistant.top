---
title: 扩展本地化
description: 用 locales 目录为扩展的展示名、配置字段说明与枚举标签提供多语言文案
sidebar:
  order: 3
---

扩展可以在自己的目录下放置 `locales/`，为展示名、配置项说明和枚举选项提供多语言文本，而不必修改配置模型。
加载逻辑位于 `SRACore/extension/locales.py`。

## 目录结构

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

文件必须使用 UTF-8 编码（不要带 BOM），文件名严格为 `zh-CN.json`、`en-US.json`、`ru-RU.json`。
其他文件名不会被读取；当前支持的语言集合由 `SUPPORTED_LANGS` 固定，新增语言需要改代码。

## 回退规则

- 当前界面语言取自 `settings.json` 的 `Display.Language`，映射为 BCP-47 后选择对应文件。
- 某个键在当前语言中不存在、为空字符串或空列表时，回退到 `zh-CN.json`。
- 中文也没有时，保留模型/装饰器自带的文案。
- 文件缺失或 JSON 非法只记录一条 warning 并跳过该文件，不影响扩展加载。
- 扩展目录无法解析（例如不是目录包）时不会应用任何本地化。

切换界面语言后需要重启应用；重启后前端重新获取 schema 与扩展列表，即显示新语言。

## 键的规则

`locales/*.json` 是一个**扁平**的 JSON 对象，键名包含点号，不是嵌套对象。支持以下键：

| 键 | 作用 |
| --- | --- |
| `name` | 扩展展示名，覆盖装饰器的 `name` |
| `description` | 扩展说明，覆盖装饰器的 `description` |
| `<字段>.title` | 配置字段的标题 |
| `<字段>.description` | 配置字段的说明 |
| `<字段>.labels` | 枚举字段的选项标签，数组顺序与 `enum` 一致 |

`<字段>` 使用配置模型生成的 JSON Schema 中的属性名：字段声明了 `alias` 时用 **alias**，否则用字段名。

只有**根级** `properties` 会被处理。嵌套模型、数组元素内部的字段不会应用本地化，需要直接在模型中写好
`title` / `description`。

## 示例

配置模型：

```python
from typing import Literal

from pydantic import BaseModel, Field


class HelloConfig(BaseModel):
    enabled: bool = Field(True, description="是否启用")
    mode: Literal["simple", "advanced"] = "simple"
    target: str = Field("世界", alias="targetName")
```

`locales/zh-CN.json`：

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

`locales/en-US.json`：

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

`locales/ru-RU.json`：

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

## 应用时机与优先级

本地化不是注册时写入的，而是在以下调用中按当前语言**即时合成**：

| 调用 | 结果 |
| --- | --- |
| `extension_registry.get_schema(id)` | 字段 `title`、`description`、`x-enum-labels` 替换为当前语言 |
| `extension_registry.get_all_schemas()` | 同上，批量处理所有扩展 |
| `extension_registry.get_meta(id)` | 返回本地化的 `name` / `description`，供扩展列表展示 |

优先级与限制：

- `labels` 只在字段存在 `enum`、且 schema 中**尚未**包含 `x-enum-labels` 时写入；扩展代码动态注入的标签不会被覆盖。
- 根级 `name` / `description` 优先于装饰器参数；本地化缺失时回退到装饰器提供的值。
- `labels` 长度不会与 `enum` 校验，数量或顺序不一致会导致前端显示错位。
- 重复调用 `apply()` 是幂等的，不会叠加或多层替换。

## 检查清单

- 目录名是 `locales`，文件名是 `zh-CN.json` / `en-US.json` / `ru-RU.json`，编码为 UTF-8 无 BOM。
- JSON 是扁平对象，键中带点号，而不是嵌套的 `{ "mode": { "description": ... } }`。
- 使用 `alias` 的字段，键名与 alias 完全一致。
- 枚举标签数量与 `enum` 选项数量一致，顺序对应。
- 需要本地化的字段都在根级；嵌套结构请直接写在模型里。
- 修改后执行 `extension reload`，或重启应用，再切换界面语言验证回退是否符合预期。
