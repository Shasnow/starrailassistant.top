---
title: Extension Repository, Integration, and Publishing
description: Separation between author and index repositories, manifest rules, local index testing, and the release and CI validation flow
sidebar:
  order: 5
---

Community extensions use an "author repository + separate index repository" model: source code stays in the author's repository, the index repository only accepts manifest pull requests, and the SRA client reads `index.json` hosted on a CDN and installs on demand. This page covers repository structure, integration testing, and publishing.

For client installation and upgrades see [Extension Market](/en/reference/extension/market/); for loading and registration see [Extension Scanning and Registration](/en/reference/extension/scan-and-register/).

## Repository Responsibilities

| Repository | Responsibility | Not responsible for |
| --- | --- | --- |
| Author repository | Extension source, release artifacts, README, locales | Submitting extension source PRs to the main repository |
| Index repository [Shasnow/sra-extensions](https://github.com/Shasnow/sra-extensions) | Manifests `extension.json`, schema, validation scripts, index generation | Mirroring artifacts; it only records HTTPS URLs and SHA-256 |
| SRA main repository | Built-in extensions such as `account_switch` and `currency_wars_plus` | Accepting community extension source |

At runtime only one root, `extensions/`, is scanned. The directory name of a third-party extension is its `identifier` (`Publisher.Extension`), which never collides with the bare ids of built-in extensions.

## Author Repository

### Extension Directory

```text
your-repo/
├── Publisher.Extension/
│   ├── __init__.py
│   ├── extension.json
│   ├── README.md          # optional, shown in the frontend
│   ├── locales/           # optional
│   │   ├── zh-CN.json
│   │   ├── en-US.json
│   │   └── ru-RU.json
│   └── helper.py
└── .github/workflows/release.yml
```

Requirements:

- `identifier` must match `^[A-Za-z0-9]+(?:_[A-Za-z0-9]+)*\.[A-Za-z0-9]+(?:_[A-Za-z0-9]+)*$`, with exactly one dot.
- The inner `extension.json` must contain at least `identifier` and `version` matching the manifest:

```json
{
  "identifier": "Publisher.Extension",
  "version": "1.0.0"
}
```

- The runtime is Python 3.12 and the bundled distribution has **no pip**; third-party dependencies must be vendored inside the extension directory.
- Do not ship `.exe`, `.dll`, `.pyd`, `.pyc`, `.so`, `.dylib`, or `__pycache__`; CI rejects them.
- Relative imports inside the package (`from .helper import ...`) work; dotted directories are loaded through a spec by the loader.

### Release Artifact

Publish a zip containing exactly **one** top-level directory named after the `identifier`:

```text
Publisher.Extension/
├── __init__.py
├── extension.json
├── README.md
├── locales/
└── helper.py
```

Never replace a published release asset; publish a new tag/version directory for updates. Record the zip's SHA-256 and byte size for the manifest.

## Index Repository

```text
sra-extensions/
├── manifests/
│   └── y/
│       └── YukkiSSYB/
│           └── CurrencyWarsPlus/
│               ├── 1.0.0/
│               │   ├── extension.json
│               │   └── status.json        # optional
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

Manifest paths are fixed:

```text
manifests/<first letter of identifier, lowercase>/<Publisher>/<Extension>/<Version>/extension.json
```

**A merged version directory is immutable**; only new version directories may be added. Metadata descriptions may be fixed, but `artifact.sha256` and the version directory may not change.

### Manifest Fields

| Field | Required | Description |
| --- | --- | --- |
| `schema_version` | Yes | Fixed at `1` |
| `identifier` | Yes | Unique key and installation directory name |
| `version` | Yes | `^[A-Za-z0-9][A-Za-z0-9._+-]{0,63}$`, exactly matching the directory name |
| `display` | Yes | Per-language (`zh-CN` / `en-US` / `ru-RU`) `name` and `description`, at least one |
| `author` | Yes | Author or organization |
| `license` | Yes | SPDX identifier |
| `homepage` | No | Project URL |
| `artifact.url` | Yes | **HTTPS** direct URL, preferably a GitHub Release asset |
| `artifact.sha256` | Yes | Lowercase SHA-256 of the raw zip bytes |
| `artifact.size` | Yes | Zip byte size, at most 20 MB |
| `compatibility.sra` | Yes | PEP 440 range, for example `>=2.28.0,<3.0.0` |
| `compatibility.extension_api` | Yes | Currently `1` |
| `compatibility.python` | No | Defaults to `3.12` |
| `capabilities` | Yes | `operator` / `filesystem` / `network` / `subprocess` / `notification` |
| `python_dependencies` | No | Empty by default; non-empty entries must be vendored |
| `release_notes` | No | Up to 2000 characters |
| `published_at` | Yes | ISO 8601, must not be earlier than the previous version |

Example:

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

### Versions and Status

- `version` is not compared for ordering; `latest` is the non-yanked version with the greatest `published_at`.
- `status.json` can set `yanked: true` (the client skips it by default and installed users are notified) or `deprecated` (migration target).
- The index is generated by `publish-index.yml` and uploaded to:

```text
https://resource.starrailassistant.top/extensions/v1/index.json
```

## Integration Testing

### 1. Load Directly from Source

Place the extension directory under SRA's `extensions/` using the full `identifier` as the directory name; it is picked up on the next start:

```bash
python main.py -c "extension list"
python main.py -c "extension schema Publisher.Extension"
python main.py -c "extension run Publisher.Extension"
python main.py -c "extension reload"
```

Check:

- The extension appears in `extension list`, with display text matching the current locale.
- `extension schema` returns correct field titles, descriptions, and enum labels.
- Relative imports inside the dotted directory, `locales/`, and `README.md` all load correctly.
- Configuration changes take effect immediately; background extensions can be stopped with `extension stop`.
- After switching the UI language and restarting, fallback behavior matches expectations.

### 2. Test with a Local Index

Compute artifact details first:

```powershell
Get-FileHash .\Publisher.Extension-1.0.0.zip -Algorithm SHA256
(Get-Item .\Publisher.Extension-1.0.0.zip).Length
```

```bash
sha256sum Publisher.Extension-1.0.0.zip
stat -c %s Publisher.Extension-1.0.0.zip
```

Then write a local `index.json` (structure below) and point `artifact.url` at an **HTTPS** address. The client rejects `http://` artifacts; during testing, use a GitHub pre-release asset or another HTTPS static host.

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

Serve the index locally and override its URL (the index itself may use `http://`):

```powershell
python -m http.server 8000
$env:SRA_EXTENSION_INDEX_URL = "http://127.0.0.1:8000/index.json"
```

```bash
python -m http.server 8000
export SRA_EXTENSION_INDEX_URL=http://127.0.0.1:8000/index.json
```

Suggested order:

1. `extension update` forces an index refresh (bypasses the 24-hour cache and surfaces network errors).
2. `extension search <keyword>` checks display name, version, and installation state.
3. `extension install Publisher.Extension@1.0.0` and confirm files land in `extensions/Publisher.Extension/`.
4. Re-run `extension list` / `extension schema` / `extension run` to verify the installed extension.
5. Publish a higher version, update `index.json`, then run `extension upgrade Publisher.Extension`.
6. Deliberately break `sha256` or `size` and confirm installation fails while the previous version stays usable.
7. `extension uninstall Publisher.Extension` and confirm the directory is removed and a hot reload runs.

The cache lives at `%APPDATA%/SRA/cache/extensions/index.json` (`~/.config/SRA/cache/extensions/` on Linux). Index requests use `ETag` with a 24-hour TTL; delete the directory and run `extension update` when troubleshooting stale cache.

### 3. Test Through the Server

`sra serve` shares the same `AppContext` as the CLI, so extension loading, configuration, and run state are consistent. After placing an extension into the server process's `extensions/` directory, trigger a reload:

```bash
curl -X POST http://127.0.0.1:5073/api/extensions/reload
```

Then verify with `GET /api/extensions`, `GET /api/extensions/{id}/schema`, `PUT /api/extensions/{id}/config`, and `POST /api/extensions/{id}/run`. The server does not expose market endpoints yet; search, install, and upgrade still go through the CLI.

## Publishing Flow

1. Publish an immutable release in the author repository containing a structurally valid zip.
2. In [Shasnow/sra-extensions](https://github.com/Shasnow/sra-extensions), generate the manifest:

```bash
python scripts/submit.py --release-url https://github.com/.../Publisher.Extension-1.0.0.zip
```

The script only downloads the artifact, computes SHA-256 and size, and generates a manifest skeleton; the author must fill in compatibility ranges and capability declarations.

3. Fork [Shasnow/sra-extensions](https://github.com/Shasnow/sra-extensions), add `manifests/.../<version>/extension.json`, and open a pull request against upstream.
4. Fix issues reported by CI and wait for review and merge.

### CI Validation

`validate.yml` runs when a pull request changes `manifests/**`:

- Schema validation and path/version-directory consistency.
- A new identifier must not exist; an update must have a previous version and a `published_at` not earlier than it.
- Download the artifact and verify reachability, byte size, and SHA-256.
- Verify the zip has a single top-level directory named after `identifier`, with safe paths and no symlinks.
- Check size, file count, and banned content (`.exe/.dll/.pyd/.pyc/__pycache__`, and so on).
- Verify the inner `extension.json` `identifier` / `version` match the manifest.
- Statically compile all Python files and check imports only use the stdlib, SRA modules, or declared dependencies.
- Import the extension in an isolated environment using the lower SRA version bound and confirm `extension_registry.has_id(identifier)` is true.

Any failure applies `Validation-Failed`; there is no degraded pass.

### Auto-Merge Conditions

Automatic merging requires all of:

- It is a version update of an existing identifier (not a new extension).
- The submitter matches the author/publisher verification record of the previous version.
- `capabilities` did not grow.
- `python_dependencies` is still empty or unchanged.
- All checks pass.

New extensions, permission expansion, and identifier changes always require manual review.

## Common Failures

| CI message | Cause |
| --- | --- |
| Schema failure | Missing required fields, `schema_version` not `1`, or `display` language outside the allowed set |
| Path mismatch | First letter, Publisher/Extension casing, or version directory disagrees with the manifest |
| Artifact unreachable | Non-HTTPS URL, 404, or authentication required |
| SHA-256 mismatch | Release asset was replaced or the manifest recorded the uncompressed content |
| Size mismatch | Manifest recorded the uncompressed size or the wrong unit |
| Multiple top-level directories | Zip contains `__MACOSX`, several directories, or flat files |
| Inner identifier mismatch | `identifier`/`version` in `extension.json` differ from the manifest |
| Import failure | Top-level code raises, vendored dependency missing, or `identifier` is not registered in code |
| `published_at` too early | The new version predates the previous one |
