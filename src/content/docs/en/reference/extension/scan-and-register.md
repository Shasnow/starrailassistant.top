---
title: Extension Scanning and Registration
description: How extension directories are discovered, imported, registered, and hot-reloaded, and how configuration and localization stay in sync
sidebar:
  order: 1
---

SRA does not load extensions from a configuration declaration. Instead, it **scans directories and imports modules** at startup or on hot reload, and the `@extension` decorator at module top level performs registration. This page describes the rules along that path and where they are implemented.

The implementation lives in `SRACore/extension/__init__.py`; host-side calls are in `SRACore/services/app_context.py`. For how instances are created, run, stopped, and reloaded after registration, see [Extension Lifecycle](/en/reference/extension/lifecycle/).

## Entry Points

| Entry point | Behavior |
| --- | --- |
| `load_extensions(package="extensions")` | First load: scan the directory and import extension packages not yet loaded |
| `reload_extensions(package="extensions")` | Hot reload: clear the registry, then re-import every extension (including loaded modules) |
| `AppContext.__init__` | Calls `dynamic_import("tasks")`, then `load_extensions()`, so tasks exist when extensions register |
| `AppContext.restart` | Reloads tasks, then calls `reload_extensions()`, then syncs configuration and task hooks |
| `extension reload` command / market install | Goes through `AppContext.extension_reload()`, see "Host Orchestration" below |

`load_extensions` returns nothing; observe the result through logs and `extension_registry.get_ids()`. `reload_extensions` returns `(before_ids, after_ids)` so callers can compute additions and removals.

## Directory Scanning Rules

`_import_extension_modules` iterates the first-level entries of the extension root:

- **Only first-level directories containing `__init__.py`** are treated as extension packages; nested directories inside a package are not loaded separately.
- Directories starting with `__` are skipped (reserved for caches and temporary directories).
- Legacy single-file `*.py` extensions are ignored and a warning suggests migrating to a directory package.
- Entries are sorted by name before iteration, so load and log order is stable.
- A failing package only logs the exception and **does not affect other extensions**; the failed identifier never appears in the registry.

The extension root defaults to `extensions` relative to the current working directory, so SRA must be started from the repository root or the distribution root.

## Module Naming and Import

The directory name determines the module name (`_module_name_for`):

| Directory name | Module name | Import method |
| --- | --- | --- |
| `helloworld` (valid identifier) | `extensions.helloworld` | Regular `importlib.import_module` |
| `Publisher.Extension` (contains a dot) | `extensions.__dir_Publisher_Extension` | `spec_from_file_location` loads `__init__.py` directly |
| Name collision after flattening | A short hash of the directory name is appended | Same as above |

Python interprets dotted directory names as nested packages, so market directories such as `Publisher.Extension` cannot use regular imports. SRA maps them to a flat `__dir_`-prefixed module name and passes `submodule_search_locations`, keeping relative imports (`from .xxx import ...`) inside the package working.

While importing, `_extension_package_dirs` records the mapping from module name to real directory. The decorator later uses `_resolve_package_dir` to look it up and fill `ExtensionEntry.package_dir`. This matters for dotted directories in particular and is what makes reading `locales/` and `README.md` possible.

## Dependency Tracking and Hot Reload

A `sys.modules` snapshot is taken before and after each extension package import:

1. Before importing, read the package's previous dependency set from `_extension_dependencies[module_name]`.
2. After importing, collect new modules whose `__file__` is inside the extension directory and merge them into the old set.
3. This mapping **survives registry clears**, because dependencies imported earlier do not show up in the `sys.modules` delta on the next import.

On hot reload, `_reload_extension_package`:

- Collects modules under the extension directory from `sys.modules`.
- Reloads submodules **deepest first** by dotted depth, then the package `__init__.py`.
- Rebuilds the spec and re-executes flat modules for dotted directories (`importlib.reload` cannot relocate them).

A failing module only logs the exception and reloading continues with the remaining modules. `reload_extensions` clears the registry before reloading, so extensions that fail to import disappear instead of leaving stale classes behind.

## Registration: `@extension`

`@extension` runs while the module is imported. A typical declaration:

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

Registration (`decorator`) resolves:

| Item | Rule |
| --- | --- |
| Identifier | Explicit `identifier`; otherwise the class name with the `Extension` suffix removed |
| Config class | Extracted from the `BaseExtension[Config]` generic argument; `None` without one |
| Display name | Explicit `name`, otherwise the class name |
| Description | Explicit `description`, otherwise the first line of the docstring |
| Background | `background=True` adds it to the background extension set |
| Executable | `executable=False` only exposes enable/disable, with no run/stop |
| Directory | Resolved by `_resolve_package_dir` from the module name |

Rules and warnings:

- The decorated class must inherit from `BaseExtension`, otherwise a `TypeError` is raised and the package import fails.
- A duplicate identifier makes `ExtensionRegistry.register` raise `KeyError`, which also fails that package import; packages never overwrite each other.
- `executable=True` without overriding `run()` only logs a warning and still registers.
- `extension_id` is a deprecated alias for `identifier`; passing both with different values raises `TypeError`.

Whether an extension is enabled comes from the `enabled` field in its configuration (extensions without that field cannot be toggled); registration only puts the extension and its config model into the registry.

## Host Orchestration

`AppContext.extension_reload()` is the shared hot reload path used by the CLI, WebUI, and market:

1. If the extension worker thread is running, reject immediately (`extension_reloadBusy`) to avoid mixing old instances with new classes.
2. Stop currently running background extensions.
3. Call `reload_extensions()` to clear and re-import.
4. `ExtensionConfigManager.refresh()` re-validates existing configuration against the new config classes: keep old values, fill defaults for new fields, drop configuration of removed extensions, and skip per-extension change callbacks.
5. `ExtensionRunner.apply_task_hooks()` calls each extension's `on_tasks_registered` again.
6. Restart background extensions that were running before and still exist after the reload.

Reload fails when no extension remains; otherwise it returns added/removed lists. Classes held by old instances are not updated automatically, so running extensions must be stopped before reloading.

Market installation reuses the same path: install files, hot reload immediately, roll back and reload again if the new identifier is absent from the registry, and only finalize after success.

## Configuration, Localization, and README

- Configuration is stored in `%APPDATA%/SRA/extensions.json` (`~/.config/SRA` on Linux), with `name` and `version` (currently 4) at the top. Loading matches by identifier, skips unknown identifiers, and creates default configuration for new extensions.
- `locales/<lang>.json` is not part of scanning. It is applied by `extension_registry.get_schema()`, `get_all_schemas()`, and `get_meta()` when called, merging `description`, `x-enum-labels`, and display name/description for the current UI language.
- `README.md` (or `readme.md`) in the extension directory is read by `AppContext.extension_list()` for the frontend; a missing file yields an empty string.

## Troubleshooting

| Symptom | Likely cause |
| --- | --- |
| Log says an extension must be a directory containing `__init__.py` | A single-file `*.py` extension is used |
| Extension never appears in the list | Missing `__init__.py`, directory name starting with `__`, or the process was not started from the extension root |
| Log shows `must inherit from BaseExtension` | The decorator is applied to the wrong class |
| Log shows `already exists` | Two extensions use the same identifier |
| Relative imports fail inside a dotted directory | Module name mapping went stale after moving the directory; run `extension reload` |
| Config fields disappear after hot reload | The new config class removed fields or changed aliases; check `extensions.json` and the model |
