# AxoZap Demon Sync

The same source supports two separate Windows packages:

| Geometry Dash | SDK / loader | Package |
| --- | --- | --- |
| 2.2081 | Geode 5 | [Download build](releases/v1.3.1/axozap.demon_list_sync-2.2081.geode?raw=true) |
| 2.2091 | Geode 6 | [Download build](releases/v1.3.1/axozap.demon_list_sync-2.2091.geode?raw=true) |

Compiled v1.3.1 packages and their SHA-256 checksums are stored in `releases/v1.3.1/`.

These packages have the same mod ID, so install only the package matching the game and Geode version. Keep the other package outside `geode/mods`. Saved settings and `axozap_auth.txt` use the same mod ID and are retained when switching versions.

## Building

Keep a separate official Geode SDK checkout, including its prebuilt Windows libraries, for each supported major version. Geode 6 requires CLI 4.0.1 or newer; the older CLI can still build the Geode 5 package.

From this directory:

```sh
python build-version.py 2.2081 --sdk /path/to/geode-v5
python build-version.py 2.2091 --sdk /path/to/geode-v6 --cli /path/to/geode-v4-cli
```

For Windows cross-compilation on Linux, append the existing toolchain options to either command:

```sh
-- -DCMAKE_TOOLCHAIN_FILE=/path/to/clang-msvc.cmake -DSPLAT_DIR=/path/to/splat -DHOST_ARCH=x64
```

The script creates an isolated source snapshot and generated manifest under `build-win-<game>/project`, compiles under `build-win-<game>/build`, and copies the versioned package to `build-win-<game>/`. It does not change the root manifest, global SDK selection, game installation, or installed mod. The root `mod.json` remains the default Geode 5 / GD 2.2081 manifest.

Geode 6 uses a result-based filesystem path conversion and `asp::Duration` timeouts. The CMake target defines `AXOZAP_GEODE_V6` only for that SDK; Geode 5 retains its original filesystem and timeout APIs.

To install, close the game, back up the current package, and copy the matching build into the game's `geode/mods` directory as `axozap.demon_list_sync.geode`.
