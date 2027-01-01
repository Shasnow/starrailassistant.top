---
title: 扩展生命周期
description: 扩展从注册、配置加载、运行、停止到热重载与卸载的完整状态变化
sidebar:
  order: 2
---

扩展的生命周期由注册表、配置管理器和运行器共同驱动。扫描与注册的细节见
[扩展扫描与注册](/reference/extension/scan-and-register/)；本文按时间顺序说明扩展在运行期间经历的各阶段。

涉及实现：`SRACore/extension/__init__.py`、`SRACore/thread/runner.py`、
`SRACore/services/app_context.py`。

## 状态总览

```text
导入模块 → @extension 注册 → 加载配置 → 待运行
                                        ├─ 前台：创建实例 → on_start → run → on_completed / on_failed → 释放资源
                                        └─ 后台：创建实例 → 共享线程反复 run → 停止/异常 → 移除实例
配置变更 / extension reload / 市场安装卸载 → 重建或替换实例
```

注册只发生在导入模块时；运行、停止、重载都不会重新执行装饰器，除非显式热重载。

## 1. 注册与配置

`AppContext.__init__` 的顺序是：

1. `dynamic_import("tasks")` 扫描任务。
2. `load_extensions()` 导入扩展，模块顶层的 `@extension` 完成注册。
3. 创建 `ExtensionConfigManager`，读取 `extensions.json` 并为缺失的扩展补默认配置。
4. 创建 `ExtensionRunner`，随后 `apply_task_hooks()` 触发所有扩展的 `on_tasks_registered`。

此时扩展还没有实例，只有注册表条目（类、配置类、展示信息、`background`、`executable`、`package_dir`）。

`enabled` 不是注册阶段的概念：只有配置模型声明了 `enabled` 字段的扩展才支持启用/禁用。
`extension_set_enabled` 会重新校验配置、写回 `extensions.json`，并触发配置变更回调。

## 2. 前台运行

`extension_run` 的流程：

1. 校验标识已注册，且 `executable=True`；否则拒绝。
2. 如指定了配置名，先切换扩展配置。
3. 非后台扩展调用 `run_in_thread`，在**共享工作线程**中执行。

线程内 `_run_extension`：

- `ExtensionRunner.create` 按标识实例化：注入 `IOperator`（本地或云游戏）、当前配置与 `event_listener`。
- 更新 `Runner.info` 的 `unit`、`configs`、`progress`。
- 调用 `on_start()`。
- 调用 `run()`：
  - 返回 `True` → `on_completed()`，状态记为 `completed`；
  - 返回 `False` → `on_failed()`，状态记为 `failed`；
  - 抛出 `ThreadStoppedError` → 直接向上传播，**不调用** `on_failed`，状态记为 `stopped`；
  - 抛出其他异常 → `on_failed()` 后继续抛出，由 `Runner` 记录并上报，状态为 `failed`。
- 线程结束时 `_cleanup()` 释放本次创建的 Operator 资源（云游戏浏览器按 Operator 策略延迟释放）。

前台扩展与任务共用 `Runner._shared_thread`：同一时刻只能有一个任务或前台扩展在运行。因此每次运行都是
**新实例**，不要假设实例字段会跨运行保留。

## 3. 后台运行

`background=True` 的扩展走 `start_extension`，与前台完全不同：

- `create` 只执行一次，实例放入 `runner.extensions[identifier]`。
- 共享后台线程每约 0.5 秒遍历一次已启用的后台扩展，逐个调用 `run()`。
- 后台扩展**不会**收到 `on_start` / `on_completed` / `on_failed`；生命周期回调只用于前台运行。
- `run()` 返回 `False` 不会被特殊处理，下一轮仍会继续调用；需要自行记录状态。
- 抛出 `ThreadStoppedError` 或任何异常时，运行器会记录日志并调用 `stop_extension`，将该扩展移出轮询列表；
  最后一个后台扩展被移除时后台线程随之结束。
- 后台线程与任务线程相互独立，任务运行时后台扩展仍可继续轮询。

因此后台扩展的 `run()` 必须**短小、非阻塞、可重复调用**：不要在其中写死循环或长时间 `sleep`，
需要等待时使用短间隔返回，或通过 `stop_event` 与事件监听器协作。

## 4. 停止

| 类型 | 行为 |
| --- | --- |
| 前台 | `extension_stop` 校验当前 `info.unit` 是否为该扩展；通过后 `stop_thread()` 设置 `stop_event` 并最多等待 30 秒 |
| 后台 | 从 `extensions` 中移除实例；若已无后台扩展则停止共享后台线程 |

停止是**协作式**的：运行器只设置 `stop_event`，扩展需要定期检查它（或使用会在停止时抛出
`ThreadStoppedError` 的 Operator 调用）才能及时退出。线程超时未退出时只记录 warning，不会强杀。

后台扩展被停止时不会调用 `on_completed` / `on_failed`，也不保证正在执行的 `run()` 立即结束；
移除后下一轮轮询不再调度该实例。

## 5. 配置变更

扩展配置写入会触发 `ExtensionConfigManager` 的变更回调，即 `ExtensionRunner.reload_extension`：

1. 先调用 `apply_task_hooks()`，让所有扩展的 `on_tasks_registered` 立即看到新配置
   （自动切号等无执行逻辑扩展依赖这一步即时生效）。
2. 若该扩展是后台扩展且正在运行，则创建新实例替换旧实例，后台线程保持不变。
3. 前台扩展不受影响；正在运行的实例继续使用旧配置，下一次运行才会用新配置。

启停开关（`enabled`）也走同一路径，因此修改后无需重启 SRA。

## 6. 热重载

`extension reload`、`AppContext.restart` 与市场安装共用 `AppContext.extension_reload()`：

1. 前台扩展或任务正在运行时直接拒绝。
2. 停止所有正在运行的后台扩展。
3. `reload_extensions()` 清空注册表并重新导入，重新执行 `@extension`。
4. `ExtensionConfigManager.refresh()` 按新配置类重建配置实例。
5. 重新执行 `on_tasks_registered`。
6. 重启重载前在运行、且重载后仍存在的后台扩展。

旧实例持有的类不会更新；重载后扩展的标识集合可能变化，新增与移除会体现在返回消息中。

## 7. 卸载与移除

市场卸载时：

1. 若目标任务或前台扩展正在运行，只有目标正是该扩展时才停止，否则拒绝操作。
2. 停止该扩展的后台实例。
3. 删除扩展目录并热重载。
4. **不会自动重启**被卸载的扩展；升级同理，升级后保持停止，由用户重新启用。

手动删除扩展目录后也需要执行一次热重载，注册表中的条目才会消失。`extensions.json` 中的旧配置
不会立即删除：重载时配置管理器会丢弃已不在注册表中的配置，但文件内容要等下一次保存才清理。

## 8. 回调一览

| 回调 | 触发时机 | 说明 |
| --- | --- | --- |
| `on_tasks_registered(tasks, config)` | 启动、任务热重载、扩展热重载、自身配置变更 | 所有已注册扩展都会收到，包括禁用的；必须幂等，并在禁用时撤销修改 |
| `on_start()` | 前台运行开始 | 后台扩展不会收到 |
| `on_completed()` | 前台 `run()` 返回 `True` | 后台扩展不会收到 |
| `on_failed()` | 前台 `run()` 返回 `False` 或抛出非停止异常 | `ThreadStoppedError` 不触发 |
| `run()` | 前台运行一次；后台按轮询反复调用 | 后台实现需短小、非阻塞 |

## 设计约束

- 注册发生在导入期：模块顶层不要执行需要清理的副作用，热重载会重新执行整个包。
- 前台扩展每次运行都是新实例；需要跨运行保存的状态应写入配置或外部存储。
- 后台扩展的实例会在配置变更与热重载时被替换，`__post_init__` 可能被多次执行。
- 运行逻辑应配合 `stop_event` 或 Operator 的停止信号，避免无法及时停止。
- `on_tasks_registered` 会被多次调用，包装任务类时必须可重复执行且能还原。
- 无执行逻辑扩展应声明 `executable=False`，仅通过配置中的 `enabled` 控制行为，不要依赖 `run()`。
