---
title: 扩展仓库、联调与发布
description: 作者仓库与索引仓库的分工、清单规范、本地索引联调，以及发布与 CI 校验流程
sidebar:
  order: 5
---

社区扩展采用「作者仓库 + 独立索引仓库」的模式：源码留在作者自己的仓库，索引仓库只接收清单 PR，
SRA 客户端读取托管在 CDN 上的 `index.json` 后按需安装。本文说明仓库结构、联调方法与发布流程。

客户端安装与升级见[扩展市场](/reference/extension/market/)，加载与注册机制见
[扩展扫描与注册](/reference/extension/scan-and-register/)。

## 仓库分工

| 仓库 | 职责 | 不做什么 |
| --- | --- | --- |
| 作者仓库 | 扩展源码、Release 产物、README、locales | 不向主仓库提交扩展源码 PR |
| 索引仓库 [Shasnow/sra-extensions](https://github.com/Shasnow/sra-extensions) | 清单 `extension.json`、Schema、校验脚本、生成索引 | 不镜像产物，只记录 HTTPS 直链与 SHA-256 |
| SRA 主仓库 | 内置扩展（如 `account_switch`、`currency_wars_plus`） | 不再接收社区扩展 |

运行时只扫描 `extensions/` 一个根目录；第三方扩展目录名就是 `identifier`（形如 `Publisher.Extension`），
与内置扩展的裸 id 天然不冲突。

## 作者仓库

### 扩展目录

```text
your-repo/
├── Publisher.Extension/
│   ├── __init__.py
│   ├── extension.json
│   ├── README.md          # 可选，前端展示
│   ├── locales/           # 可选
│   │   ├── zh-CN.json
│   │   ├── en-US.json
│   │   └── ru-RU.json
│   └── helper.py
└── .github/workflows/release.yml
```

要求：

- `identifier` 必须符合 `^[A-Za-z0-9]+(?:_[A-Za-z0-9]+)*\.[A-Za-z0-9]+(?:_[A-Za-z0-9]+)*$`，只允许一个点。
- 目录内 `extension.json` 至少包含与清单一致的 `identifier` 与 `version`：

```json
{
  "identifier": "Publisher.Extension",
  "version": "1.0.0"
}
```

- 运行时为 Python 3.12，内嵌发行版**没有 pip**；第三方依赖必须随包 vendor 在扩展目录内。
- 不要提交 `.exe`、`.dll`、`.pyd`、`.pyc`、`.so`、`.dylib`、`__pycache__`，CI 会拒绝。
- 包内相对导入（`from .helper import ...`）可用；含点目录由加载器通过 spec 加载。

### Release 产物

发布一个 zip，压缩包内**只能有一个**以 `identifier` 命名的顶层目录：

```text
Publisher.Extension/
├── __init__.py
├── extension.json
├── README.md
├── locales/
└── helper.py
```

Release 资产一旦发布不要再替换，更新时发布新的 tag/版本目录。记录 zip 的 SHA-256 与字节大小供清单使用。

## 索引仓库

```text
sra-extensions/
├── manifests/
│   └── y/
│       └── YukkiSSYB/
│           └── CurrencyWarsPlus/
│               ├── 1.0.0/
│               │   ├── extension.json
│               │   └── status.json        # 可选
│               └── plusv1/
│                   └── extension.json
├── schemas/extension.schema.json
├── reserved-ids.json
├── scripts/
│   ├── submit.py
│   ├── validate.py
│   └── generate_index.py
└── .github/workflows/
    ├── validate.yml
    └── publish-index.yml
```

清单路径固定：

```text
manifests/<identifier 首字符小写>/<Publisher>/<Extension>/<Version>/extension.json
```

**版本目录一旦合并不可修改**，只能新增版本目录；元数据描述可以修，但 `artifact.sha256` 与版本目录不允许改。

### 清单字段

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `schema_version` | 是 | 固定 `1` |
| `identifier` | 是 | 唯一键，也是安装目录名 |
| `version` | 是 | `^[A-Za-z0-9][A-Za-z0-9._+-]{0,63}$`，与目录名完全一致 |
| `display` | 是 | 按语言（`zh-CN` / `en-US` / `ru-RU`）的 `name`、`description`，至少一种 |
| `author` | 是 | 作者或组织 |
| `license` | 是 | SPDX 标识 |
| `homepage` | 否 | 项目地址 |
| `artifact.url` | 是 | **HTTPS** 直链，建议 GitHub Release 资产 |
| `artifact.sha256` | 是 | zip 原始字节的小写 SHA-256 |
| `artifact.size` | 是 | zip 字节数，上限 20 MB |
| `compatibility.sra` | 是 | PEP 440 范围，如 `>=2.28.0,<3.0.0` |
| `compatibility.extension_api` | 是 | 当前为 `1` |
| `compatibility.python` | 否 | 默认 `3.12` |
| `capabilities` | 是 | `operator` / `filesystem` / `network` / `subprocess` / `notification` |
| `python_dependencies` | 否 | 默认空；非空必须 vendor |
| `release_notes` | 否 | 最多 2000 字 |
| `published_at` | 是 | ISO 8601，新版本不得早于上一版本 |

示例：

```json
{
  "schema_version": 1,
  "identifier": "Publisher.Extension",
  "version": "1.0.0",
  "display": {
    "zh-CN": { "name": "示例扩展", "description": "演示用的扩展" },
    "en-US": { "name": "Example Extension", "description": "A demo extension" }
  },
  "author": "Publisher",
  "license": "MIT",
  "artifact": {
    "url": "https://github.com/Publisher/Extension/releases/download/v1.0.0/Publisher.Extension-1.0.0.zip",
    "sha256": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
    "size": 123456
  },
  "compatibility": { "sra": ">=2.28.0,<3.0.0", "extension_api": 1, "python": "3.12" },
  "capabilities": ["operator"],
  "python_dependencies": [],
  "published_at": "2026-12-06T10:00:00Z"
}
```

### 版本与状态

- `version` 不参与排序；`latest` 取 `published_at` 最大的非 yank 版本。
- `status.json` 可标记 `yanked: true`（客户端默认不选，已安装用户会收到提示）或 `deprecated`（迁移到新标识）。
- 发布索引由 `publish-index.yml` 生成并上传到：

```text
https://resource.starrailassistant.top/extensions/v1/index.json
```

## 联调

### 1. 直接在源码目录加载

把扩展目录放到 SRA 的 `extensions/` 下，目录名使用完整 `identifier`，即可在本地启动时被扫描：

```bash
python main.py -c "extension list"
python main.py -c "extension schema Publisher.Extension"
python main.py -c "extension run Publisher.Extension"
python main.py -c "extension reload"
```

检查点：

- `extension list` 中出现扩展，展示名与说明符合 `locales/` 当前语言。
- `extension schema` 返回的字段标题、说明、枚举标签正确。
- 含点目录中的相对导入、`locales/` 与 `README.md` 都能正常读取。
- 配置修改后立即生效；后台扩展可通过 `extension stop` 停止。
- 切换界面语言并重启后，本地化回退符合预期。

### 2. 本地索引联调

先计算产物信息：

```powershell
Get-FileHash .\Publisher.Extension-1.0.0.zip -Algorithm SHA256
(Get-Item .\Publisher.Extension-1.0.0.zip).Length
```

```bash
sha256sum Publisher.Extension-1.0.0.zip
stat -c %s Publisher.Extension-1.0.0.zip
```

然后写一份本地 `index.json`（结构见下），把 `artifact.url` 指向一个 **HTTPS** 地址。客户端会拒绝
`http://` 产物；联调时可使用 GitHub 预发布（pre-release）资产或其他 HTTPS 静态托管。

```json
{
  "schema_version": 1,
  "generated_at": "2026-12-06T12:00:00Z",
  "extensions": {
    "Publisher.Extension": {
      "identifier": "Publisher.Extension",
      "display": { "zh-CN": { "name": "示例扩展" } },
      "author": "Publisher",
      "latest": "1.0.0",
      "capabilities": ["operator"],
      "versions": {
        "1.0.0": {
          "download": "https://example.com/Publisher.Extension-1.0.0.zip",
          "sha256": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
          "size": 123456,
          "sra": ">=2.28.0,<3.0.0",
          "extension_api": 1,
          "published_at": "2026-12-06T10:00:00Z"
        }
      }
    }
  }
}
```

本地提供索引并用环境变量覆盖地址（索引本身允许 `http://`）：

```powershell
python -m http.server 8000
$env:SRA_EXTENSION_INDEX_URL = "http://127.0.0.1:8000/index.json"
```

```bash
python -m http.server 8000
export SRA_EXTENSION_INDEX_URL=http://127.0.0.1:8000/index.json
```

联调顺序：

1. `extension update` 强制刷新索引（绕过 24 小时缓存，网络错误会直接暴露）。
2. `extension search <关键词>` 检查展示名、版本与已安装状态。
3. `extension install Publisher.Extension@1.0.0`，确认文件落到 `extensions/Publisher.Extension/`。
4. 重新执行 `extension list` / `extension schema` / `extension run`，验证安装后的扩展可用。
5. 发布一个更高版本，修改 `index.json` 后执行 `extension upgrade Publisher.Extension`。
6. 故意写错 `sha256` 或 `size`，确认安装失败且旧版本仍可用。
7. `extension uninstall Publisher.Extension`，确认目录被移除并自动热重载。

缓存位置为 `%APPDATA%/SRA/cache/extensions/index.json`（Linux 为 `~/.config/SRA/cache/extensions/`）。
索引请求带 `ETag`，默认 TTL 24 小时；排查脏缓存时可删除该目录后重新执行 `extension update`。

### 3. 服务端联调

`sra serve` 与 CLI 共用同一套 `AppContext`，扩展加载、配置与运行状态一致。把扩展放入服务端进程的
`extensions/` 目录后，调用重载接口即可生效：

```bash
curl -X POST http://127.0.0.1:5073/api/extensions/reload
```

随后可通过 `GET /api/extensions`、`GET /api/extensions/{id}/schema`、`PUT /api/extensions/{id}/config`、
`POST /api/extensions/{id}/run` 验证。当前服务端尚未暴露扩展市场接口，搜索、安装、升级仍通过 CLI 完成。

## 发布流程

1. 在作者仓库发布不可变 Release，产物为符合结构的 zip。
2. 在 [Shasnow/sra-extensions](https://github.com/Shasnow/sra-extensions) 中运行清单生成脚本：

```bash
python scripts/submit.py --release-url https://github.com/.../Publisher.Extension-1.0.0.zip
```

该脚本只负责下载产物、计算 SHA-256 与大小、生成清单骨架；兼容范围、权限声明等内容需要作者填写。

3. fork [Shasnow/sra-extensions](https://github.com/Shasnow/sra-extensions)，新增 `manifests/.../<version>/extension.json`，向上游提交 PR。
4. 根据 CI 评论修复问题，等待审核合并。

### CI 校验内容

`validate.yml` 在 PR 修改 `manifests/**` 时运行：

- Schema 校验、路径与版本目录一致性。
- 新标识不能已存在；更新版本必须已有上一版本，且 `published_at` 不早于上一版本。
- 下载产物：检查可达性、字节大小与 SHA-256。
- 检查 zip 只有一个以 `identifier` 命名的顶层目录，路径安全、无符号链接。
- 检查体积、文件数与禁止内容（`.exe/.dll/.pyd/.pyc/__pycache__` 等）。
- 校验包内 `extension.json` 的 `identifier` / `version` 与清单一致。
- 静态编译全部 Python 文件，并检查导入是否仅使用标准库、SRA 模块或已声明的依赖。
- 在隔离环境中按下限 SRA 版本导入扩展，确认 `extension_registry.has_id(identifier)` 为真。

任何一步失败都会打上 `Validation-Failed`，不会降级放行。

### 自动合并条件

只有同时满足以下条件才会自动合并：

- 是已有标识的版本更新（非新扩展）；
- 提交者与上一版本的作者/发布者验证记录一致；
- `capabilities` 没有增加；
- `python_dependencies` 仍为空或未变化；
- 全部校验通过。

新扩展、权限扩张与标识变更必须人工审核。

## 常见失败对照

| CI 提示 | 原因 |
| --- | --- |
| Schema 不通过 | 缺少必填字段、`schema_version` 不是 `1`、`display` 语言不在允许集合 |
| 路径不匹配 | 目录首字母、Publisher/Extension 大小写或版本目录与清单不一致 |
| 产物不可达 | URL 非 HTTPS、返回 404、需要登录 |
| SHA-256 不匹配 | 替换过 Release 资产或清单记录的是解压后内容 |
| size 不一致 | 清单写的是解压后大小或单位错误 |
| 顶层目录不唯一 | zip 内包含 `__MACOSX`、多个目录或直接平铺文件 |
| 包内标识不一致 | `extension.json` 的 `identifier`/`version` 与清单不同 |
| 导入失败 | 顶层代码抛异常、缺少 vendor 依赖、`identifier` 未在代码中注册 |
| `published_at` 过早 | 新版本时间早于上一版本 |
