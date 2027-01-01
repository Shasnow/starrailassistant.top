---
title: Extension Lifecycle
description: The complete lifecycle of an extension, from registration and configuration to running, stopping, hot reload, and uninstallation
sidebar:
  order: 2
---

An extension's lifecycle is driven by the registry, the config manager, and the runner. Scanning and registration details are in [Extension Scanning and Registration](/en/reference/extension/scan-and-register/); this page walks through each stage in time order.

Relevant implementation: `SRACore/extension/__init__.py`, `SRACore/thread/runner.py`, and `SRACore/services/app_context.py`.

## State Overview

```text
Import module → @extension registration → load config → idle
                                                        ├─ Foreground: create instance → on_start → run → on_completed / on_failed → release resources
                                                        └─ Background: create instance → shared thread calls run repeatedly → stop/error → remove instance
Config change / extension reload / market install or uninstall → recreate or replace instance
```

Registration only happens when a module is imported; running, stopping, and reloading never re-run the decorator unless a full hot reload is requested.

## 1. Registration and Configuration

`AppContext.__init__` runs in this order:

1. `dynamic_import("tasks")` scans tasks.
2. `load_extensions()` imports extensions, and the top-level `@extension` performs registration.
3. `ExtensionConfigManager` is created, reading `extensions.json` and filling defaults for missing extensions.
4. `ExtensionRunner` is created, then `apply_task_hooks()` calls every extension's `on_tasks_registered`.

At this point no instance exists, only registry entries (class, config class, display info, `background`, `executable`, `package_dir`).

`enabled` is not a registration concept: only extensions whose config model declares an `enabled` field can be enabled or disabled. `extension_set_enabled` re-validates the configuration, writes it back to `extensions.json`, and triggers the config-change callback.

## 2. Foreground Run

`extension_run`:

1. Verifies the identifier is registered and `executable=True`; otherwise it refuses.
2. Loads the named configuration first when one is given.
3. Non-background extensions call `run_in_thread` and run on the **shared worker thread**.

Inside the thread, `_run_extension`:

- Uses `ExtensionRunner.create` to instantiate the extension with an injected `IOperator` (local or cloud game), the current configuration, and `event_listener`.
- Updates `Runner.info` with `unit`, `configs`, and `progress`.
- Calls `on_start()`.
- Calls `run()`:
  - `True` → `on_completed()`, status `completed`;
  - `False` → `on_failed()`, status `failed`;
  - `ThreadStoppedError` → propagates directly, **without** `on_failed`, status `stopped`;
  - Any other exception → `on_failed()`, then re-raises so `Runner` logs and reports it, status `failed`.
- `_cleanup()` releases the Operator created for this run when the thread ends (cloud game browsers follow the Operator's deferred-release policy).

Foreground extensions share `Runner._shared_thread` with tasks: only one task or foreground extension runs at a time. Every run uses a **new instance**, so do not assume instance fields persist across runs.

## 3. Background Run

Extensions with `background=True` use `start_extension`, which differs completely:

- `create` runs once and the instance is stored in `runner.extensions[identifier]`.
- A shared background thread iterates enabled background extensions about every 0.5 seconds and calls `run()` on each.
- Background extensions **never** receive `on_start` / `on_completed` / `on_failed`; lifecycle callbacks are for foreground runs only.
- Returning `False` from `run()` is not treated specially; it is called again on the next tick.
- A `ThreadStoppedError` or any exception is logged, `stop_extension` removes the extension from the polling list, and the background thread exits when the last background extension is removed.
- The background thread is independent of the task thread, so background extensions keep polling while tasks run.

Therefore a background `run()` must be **short, non-blocking, and repeatable**: no infinite loops or long sleeps. To wait, return quickly and retry, or cooperate through `stop_event` and event listeners.

## 4. Stopping

| Type | Behavior |
| --- | --- |
| Foreground | `extension_stop` verifies `info.unit` matches the extension, then `stop_thread()` sets `stop_event` and waits up to 30 seconds |
| Background | Removes the instance from `extensions`; stops the shared background thread when no background extensions remain |

Stopping is **cooperative**: the runner only sets `stop_event`. Extensions must check it periodically (or use Operator calls that raise `ThreadStoppedError` on stop) to exit promptly. A timeout only logs a warning; the thread is not killed.

Stopping a background extension does not call `on_completed` / `on_failed` and does not guarantee that an in-flight `run()` returns immediately; it is simply not scheduled again.

## 5. Configuration Changes

Writing extension configuration triggers the `ExtensionConfigManager` change callback, `ExtensionRunner.reload_extension`:

1. `apply_task_hooks()` runs first so every extension's `on_tasks_registered` sees the new configuration immediately (extensions without execution logic, such as the account switcher, depend on this).
2. If the extension is a running background extension, a new instance replaces the old one while the background thread keeps running.
3. Foreground extensions are unaffected; a running instance keeps using the old configuration until the next run.

The `enabled` toggle follows the same path, so no SRA restart is needed after changing it.

## 6. Hot Reload

`extension reload`, `AppContext.restart`, and market installation share `AppContext.extension_reload()`:

1. Refuses when a foreground extension or task is running.
2. Stops all running background extensions.
3. `reload_extensions()` clears the registry and re-imports everything, re-running `@extension`.
4. `ExtensionConfigManager.refresh()` rebuilds configuration instances against the new config classes.
5. Runs `on_tasks_registered` again.
6. Restarts background extensions that were running before and still exist afterwards.

Classes held by old instances are not updated. The identifier set may change, and additions/removals are reported in the result message.

## 7. Uninstalling and Removal

During market uninstallation:

1. If a task or foreground extension is running, it is stopped only when it is the target extension; otherwise the operation is refused.
2. The extension's background instance is stopped.
3. The extension directory is deleted and a hot reload runs.
4. The uninstalled extension is **not restarted automatically**; upgrades behave the same way and remain stopped until the user enables them again.

After deleting an extension directory manually, run a hot reload so the registry entry disappears. Old configuration in `extensions.json` is not deleted immediately: the config manager drops configuration for unregistered extensions during reload, but the file is only rewritten on the next save.

## 8. Callback Summary

| Callback | Trigger | Notes |
| --- | --- | --- |
| `on_tasks_registered(tasks, config)` | Startup, task hot reload, extension hot reload, own config change | Every registered extension receives it, including disabled ones; it must be idempotent and undo changes when disabled |
| `on_start()` | Foreground run starts | Background extensions never receive it |
| `on_completed()` | Foreground `run()` returned `True` | Background extensions never receive it |
| `on_failed()` | Foreground `run()` returned `False` or raised a non-stop exception | Not triggered by `ThreadStoppedError` |
| `run()` | Once for foreground; repeatedly for background polling | Background implementations must be short and non-blocking |

## Design Constraints

- Registration happens at import time: avoid top-level side effects that need cleanup, because hot reload re-executes the whole package.
- Foreground extensions get a new instance per run; persist cross-run state in configuration or external storage.
- Background instances are replaced on configuration changes and hot reloads, so `__post_init__` may run multiple times.
- Run logic should cooperate with `stop_event` or Operator stop signals so it can stop promptly.
- `on_tasks_registered` is called multiple times; any wrapping of task classes must be repeatable and reversible.
- Extensions without execution logic should declare `executable=False` and rely on the `enabled` config field instead of `run()`.
