---
title: 扩展扫描与注册
description: 扩展目录如何被发现、导入、注册、热重载，以及配置与本地化如何同步
sidebar:
  order: 1
---

SRA 的扩展不是通过配置声明加载的，而是在启动或热重载时**扫描目录并导入模块**，由模块顶层的
`@extension` 装饰器完成注册。本文说明这条链路上的规则与实现位置。

相关实现集中在 `SRACore/extension/__init__.py`，宿主侧的调用在 `SRACore/services/app_context.py`。
注册之后实例如何创建、运行、停止与重载，见[扩展生命周期](/reference/extension/lifecycle/)。

## 加载入口

| 入口 | 行为 |
| --- | --- |
| `load_extensions(package="extensions")` | 首次导入：扫描目录，导入尚未加载的扩展包 |
| `reload_extensions(package="extensions")` | 热重载：清空注册表后重新导入全部扩展（含已加载模块） |
| `AppContext.__init__` | 先 `dynamic_import("tasks")`，再 `load_extensions()`，保证扩展注册时任务已可用 |
| `AppContext.restart` | 重载任务后调用 `reload_extensions()`，再同步配置与任务钩子 |
| `extension reload` 命令 / 扩展市场安装 | 走 `AppContext.extension_reload()`，见下文「宿主侧编排」 |

`load_extensions` 的返回值为空，加载结果通过日志与 `extension_registry.get_ids()` 观察；
`reload_extensions` 返回 `(重载前 id 集合, 重载后 id 集合)`，便于计算新增与移除。

## 目录扫描规则

`_import_extension_modules` 遍历扩展根目录的第一级子项：

- **只有包含 `__init__.py` 的一级目录**会被当作扩展包；子目录内的二级目录不会单独加载。
- 以 `__` 开头的目录被跳过（保留给缓存或临时目录）。
- 遗留的 `*.py` 单文件扩展会被忽略，并记录一条 warning 提示迁移为目录包。
- 遍历前按名称排序，因此加载与日志顺序稳定。
- 单个扩展导入失败只记录异常，**不影响其余扩展**；失败包的标识不会出现在注册表中。

扩展根目录默认是相对当前工作目录的 `extensions`，因此必须从仓库根或发行包根目录启动 SRA。

## 模块命名与导入

目录名直接决定模块名（`_module_name_for`）：

| 目录名 | 模块名 | 导入方式 |
| --- | --- | --- |
| `helloworld`（合法标识符） | `extensions.helloworld` | 常规 `importlib.import_module` |
| `Publisher.Extension`（含点） | `extensions.__dir_Publisher_Extension` | `spec_from_file_location` 直接加载 `__init__.py` |
| 扁平化后重名 | 追加目录名的短哈希后缀 | 同上 |

Python 会把含点的目录名解释为嵌套包，因此扩展市场的 `Publisher.Extension` 目录无法用常规导入。
SRA 会把它映射为一个 `__dir_` 前缀的扁平模块名，并传入 `submodule_search_locations`，使包内相对导入
（`from .xxx import ...`）仍然可用。

导入模块的同时，`_extension_package_dirs` 记录模块名到真实目录的映射；装饰器随后用
`_resolve_package_dir` 反查该映射，得到 `ExtensionEntry.package_dir`。这一步对含点目录尤其重要，
也是后续读取 `locales/`、`README.md` 的基础。

## 依赖跟踪与热重载

每个扩展包导入前后都会对 `sys.modules` 做一次快照：

1. 导入前取出该包此前的依赖集合 `_extension_dependencies[module_name]`。
2. 导入完成后，筛选出 `__file__` 位于该扩展目录内的新模块，与旧集合合并。
3. 该映射**不随注册表清空**，因为已经导入过的依赖在下一次导入时不会再出现在 `sys.modules` 的增量中。

热重载时 `_reload_extension_package` 会：

- 收集 `sys.modules` 中属于该扩展目录的模块；
- 按点号层级**由深到浅**重载子模块，最后重载包的 `__init__.py`；
- 对含点目录的扁平模块，重建 spec 后重新执行（`importlib.reload` 无法重新定位这类模块）。

单个模块重载失败只记录异常并继续，其余模块仍会尝试重载。注册表在重载前由 `reload_extensions`
清空，因此导入失败的扩展会从注册表中消失，而不会残留旧类。

## 注册：`@extension`

`@extension` 在模块导入时执行，常见写法：

```python
from pydantic import BaseModel
from SRACore.extension import BaseExtension, extension


class HelloConfig(BaseModel):
    target: str = "世界"


@extension(identifier="Hello", name="问候", description="简单的问候示例")
class HelloExtension(BaseExtension[HelloConfig]):
    def run(self) -> bool:
        self.operator.send_message(f"你好，{self.config.target}")
        return True
```

注册过程（`decorator` 内部）依次确定：

| 项目 | 规则 |
| --- | --- |
| 标识 | 显式 `identifier`；未提供时取类名并去掉 `Extension` 后缀 |
| 配置类 | 从 `BaseExtension[Config]` 泛型实参提取；无泛型参数则为 `None` |
| 展示名 | 显式 `name`，否则类名 |
| 描述 | 显式 `description`，否则类 docstring 第一行 |
| 后台 | `background=True` 时加入后台扩展集合 |
| 可执行 | `executable=False` 表示仅有启用/禁用状态，不提供运行/停止 |
| 目录 | 由 `_resolve_package_dir` 根据模块名反查 |

约束与提示：

- 被装饰类必须继承 `BaseExtension`，否则抛出 `TypeError`，该扩展包导入失败。
- 标识重复时 `ExtensionRegistry.register` 抛出 `KeyError`，同样导致该包导入失败；不同包之间不会互相覆盖。
- `executable=True` 但没有重写 `run()` 时只记录 warning，仍会注册。
- `extension_id` 是 `identifier` 的已弃用别名；两者同时传入且值不同会抛出 `TypeError`。

扩展是否启用由扩展配置中的 `enabled` 字段决定（没有该字段时视为不可切换），与注册无关；
注册只负责把扩展及其配置模型放进注册表。

## 宿主侧编排

`AppContext.extension_reload()` 是 CLI、WebUI 与市场共用的热重载入口：

1. 若扩展工作线程正在运行，直接拒绝（`extension_reloadBusy`），避免旧实例与新类混用。
2. 停止当前处于运行状态的后台扩展。
3. 调用 `reload_extensions()` 清空并重新导入。
4. `ExtensionConfigManager.refresh()` 按新的配置类重新校验已有配置：
   保留旧值、为新增字段补默认值、丢弃已移除扩展的配置，且不触发单个扩展的配置变更回调。
5. `ExtensionRunner.apply_task_hooks()` 重新调用各扩展的 `on_tasks_registered`。
6. 重新启动此前处于运行状态、且重载后仍然存在的后台扩展。

重载后没有任何扩展时返回失败；否则返回新增/移除列表。旧实例持有的类不会自动更新，因此运行中的扩展
必须先停止再重载。

扩展市场安装也复用这条链路：安装文件后立即热重载，若新标识没有出现在注册表中，则回滚文件并再次
重载；成功后才提交安装结果。

## 配置、本地化与 README

- 配置保存在 `%APPDATA%/SRA/extensions.json`（Linux 为 `~/.config/SRA`），文件头包含 `name` 与
  `version`（当前为 4）。加载时按标识匹配，未知标识直接跳过，新扩展自动补默认配置。
- `locales/<lang>.json` 不参与扫描，而是在 `extension_registry.get_schema()`、`get_all_schemas()` 与
  `get_meta()` 被调用时按当前界面语言合成 `description`、`x-enum-labels` 与展示名/说明。
- 扩展目录下的 `README.md`（或 `readme.md`）由 `AppContext.extension_list()` 读取，供前端展示；
  文件不存在时返回空串。

## 排查要点

| 现象 | 可能原因 |
| --- | --- |
| 日志提示「扩展必须为包含 `__init__.py` 的目录」 | 使用了单文件 `*.py` 扩展 |
| 扩展完全没有出现在列表 | 目录缺少 `__init__.py`、目录名以 `__` 开头，或启动目录不是扩展根目录 |
| 日志出现 `must inherit from BaseExtension` | 装饰器用在了错误的类上 |
| 日志出现 `already exists` | 两个扩展使用了同一个标识 |
| 含点目录内相对导入失败 | 目录被移动后模块名映射失效，执行一次 `extension reload` |
| 热重载后配置字段丢失 | 新配置类删除了字段或修改了别名，检查 `extensions.json` 与模型定义 |
