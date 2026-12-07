---
title: 扩展市场
description: 搜索、安装、升级与卸载社区扩展，以及索引缓存、包结构与安装行为
sidebar:
  order: 4
---

扩展市场把社区扩展从主仓库拆出去：源码留在作者自己的仓库，索引仓库只收集清单，SRA 读取 CDN 上的
`index.json` 后按需安装。作者侧的打包、联调与发布流程见
[扩展仓库、联调与发布](/reference/extension/repository-and-release/)。

## 客户端命令

```text
sra> extension search 货币                  # 搜索扩展，--refresh 强制刷新索引
sra> extension install YukkiSSYB.CurrencyWarsPlus          # 安装最新版
sra> extension install YukkiSSYB.CurrencyWarsPlus@1.0.0    # 安装指定版本
sra> extension list --upgradable            # 列出可升级的扩展
sra> extension upgrade YukkiSSYB.CurrencyWarsPlus          # 升级指定扩展
sra> extension upgrade --all                # 升级全部可升级扩展
sra> extension uninstall YukkiSSYB.CurrencyWarsPlus        # 卸载
sra> extension update                       # 手动刷新索引缓存
```

所有市场子命令都支持 `--json`，输出 `{success, message, data}` 信封。

## 索引与缓存

- 默认索引：`https://resource.starrailassistant.top/extensions/v1/index.json`。
- 缓存位置为 `%APPDATA%/SRA/cache/extensions/index.json`（Linux 为 `~/.config/SRA/cache/extensions/`）。
- 默认 TTL 24 小时；请求带 `If-None-Match`，服务端返回 `ETag` 时复用缓存。
- `extension update` 强制刷新并绕过回退，网络错误会直接报出；`search` / `install` 可用 `--refresh` 提前刷新。
- 网络失败时其他命令回退到缓存，并在日志中提示索引可能过期。
- 可用环境变量 `SRA_EXTENSION_INDEX_URL` 覆盖索引地址，便于镜像部署与本地联调。
- 下载只接受 HTTPS 直链；`install` / `upgrade` 支持 `--proxy <前缀>` 通过加速地址下载。

## 标识与包结构

市场扩展的 `identifier` 必须是 `Publisher.Extension` 形式：只允许一个点，每段仅包含字母、数字与下划线，
例如 `YukkiSSYB.CurrencyWarsPlus`。安装目录直接使用该标识：

```text
extensions/YukkiSSYB.CurrencyWarsPlus/
```

产物是一个 zip，且只能包含一个以 `identifier` 命名的顶层目录，目录内至少包含 `__init__.py` 与
`extension.json`：

```text
YukkiSSYB.CurrencyWarsPlus/
├── __init__.py
├── extension.json
├── locales/
└── ...
```

`extension.json` 至少包含与索引一致的 `identifier`、`version`；展示名、作者、许可证、下载地址与兼容范围
由索引仓库中的清单维护。

产物限制：

| 项 | 限制 |
|---|---|
| zip 体积 | ≤ 20 MB |
| 解压后体积 | ≤ 100 MB |
| 文件数 | ≤ 5000 |
| 单路径长度 | ≤ 200 字符 |
| 禁止内容 | 绝对路径、`..`、符号链接、`__pycache__`、`.exe/.dll/.pyd/.pyc/.so/.dylib` |

内置运行时没有 pip，第三方依赖必须随包放在扩展目录内。

## 安装行为

- 安装与升级先写入 `extensions/__staging__`，再原子替换目标目录；失败时恢复 `extensions/__backup__` 中的旧版本。
- 安装、升级与卸载前会检查运行状态：目标任务或前台扩展正在运行时只有目标正是该扩展才会被停止，否则拒绝操作。
- 安装、升级与卸载完成后不会自动重启目标扩展，需要用户按需重新启用。
- 配置保存在 `extensions.json` 中并按 `identifier` 匹配，升级不会丢失配置。
- 当扩展要求的 SRA 版本范围或扩展 API 版本与当前不符时，安装会被拒绝并提示所需范围。
- 下载地址 404 与 SHA-256 不匹配分别报错；客户端不会自动换源。

## 发布扩展

准备 Release、生成清单、提交索引 PR 与 CI 校验的完整流程见
[扩展仓库、联调与发布](/reference/extension/repository-and-release/#发布流程)。
