---
title: Extension Market
description: Search, install, upgrade, and uninstall community extensions, including index caching, package layout, and installation behavior
sidebar:
  order: 4
---

The extension market moves community extensions out of the main repository: source code stays in the author's repository, the index repository only collects manifests, and SRA reads `index.json` from a CDN and installs on demand. For packaging, integration testing, and publishing on the author side, see [Extension Repository, Integration, and Publishing](/en/reference/extension/repository-and-release/).

## Client Commands

```text
sra> extension search currency            # Search; --refresh forces an index refresh
sra> extension install YukkiSSYB.CurrencyWarsPlus          # Install the latest version
sra> extension install YukkiSSYB.CurrencyWarsPlus@1.0.0    # Install a specific version
sra> extension list --upgradable          # List extensions with updates
sra> extension upgrade YukkiSSYB.CurrencyWarsPlus          # Upgrade one extension
sra> extension upgrade --all              # Upgrade all upgradable extensions
sra> extension uninstall YukkiSSYB.CurrencyWarsPlus        # Uninstall
sra> extension update                     # Refresh the cached index
```

Every market subcommand supports `--json` and returns the `{success, message, data}` envelope.

## Index and Cache

- Default index: `https://resource.starrailassistant.top/extensions/v1/index.json`.
- Cache: `%APPDATA%/SRA/cache/extensions/index.json` (`~/.config/SRA/cache/extensions/` on Linux).
- Default TTL is 24 hours; requests send `If-None-Match` and reuse the cache when the server returns an `ETag`.
- `extension update` forces a refresh and disables fallback, so network errors surface directly; `search` / `install` accept `--refresh` for an early refresh.
- On network failure, other commands fall back to the cache and log that the index may be stale.
- Set `SRA_EXTENSION_INDEX_URL` to override the index URL for mirrors and local integration.
- Downloads must use HTTPS; `install` / `upgrade` accept `--proxy <prefix>` to download through an accelerator.

## Identifier and Package Layout

Market extensions must use the `Publisher.Extension` identifier form: exactly one dot, with letters, digits, and underscores in each segment, for example `YukkiSSYB.CurrencyWarsPlus`. The installation directory uses that identifier directly:

```text
extensions/YukkiSSYB.CurrencyWarsPlus/
```

The artifact is a zip containing exactly one top-level directory named after the identifier, with at least `__init__.py` and `extension.json`:

```text
YukkiSSYB.CurrencyWarsPlus/
├── __init__.py
├── extension.json
├── locales/
└── ...
```

`extension.json` must contain `identifier` and `version` matching the index; display names, author, license, download URL, and compatibility ranges come from the manifest in the index repository.

Artifact limits:

| Item | Limit |
|---|---|
| Zip size | ≤ 20 MB |
| Uncompressed size | ≤ 100 MB |
| File count | ≤ 5000 |
| Single path length | ≤ 200 characters |
| Forbidden | Absolute paths, `..`, symlinks, `__pycache__`, `.exe/.dll/.pyd/.pyc/.so/.dylib` |

The bundled runtime has no pip, so third-party dependencies must be vendored inside the extension directory.

## Installation Behavior

- Install and upgrade write to `extensions/__staging__`, then atomically replace the target; on failure the previous version is restored from `extensions/__backup__`.
- Before install, upgrade, or uninstall, run state is checked: if the target task or a foreground extension is running, it is stopped only when it is the target; otherwise the operation is refused.
- Installed, upgraded, or uninstalled extensions are not restarted automatically; the user enables them again as needed.
- Configuration is stored in `extensions.json` and matched by `identifier`, so upgrades keep it.
- Installation is rejected when the required SRA version range or extension API version does not match, with the required range reported.
- A 404 download and a SHA-256 mismatch produce distinct errors; the client never switches sources automatically.

## Publishing an Extension

For the full flow of preparing a release, generating a manifest, opening an index pull request, and CI validation, see [Extension Repository, Integration, and Publishing](/en/reference/extension/repository-and-release/#publishing-flow).
