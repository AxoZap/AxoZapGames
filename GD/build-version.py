#!/usr/bin/env python3
"""Build one Windows GD target without changing the default 2.2081 manifest."""
import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("game", choices=["2.2081", "2.2091"])
    parser.add_argument("--sdk", type=Path, required=True)
    parser.add_argument("--cli", default="geode")
    parser.add_argument("--jobs", type=int, default=4)
    parser.add_argument("--output", type=Path)
    args, cmake_args = parser.parse_known_args()
    if cmake_args[:1] == ["--"]:
        cmake_args = cmake_args[1:]
    sdk = args.sdk.resolve(strict=True)
    sdk_version = (sdk / "VERSION").read_text().strip()
    expected_major = "5" if args.game == "2.2081" else "6"
    if sdk_version.split(".")[0] != expected_major:
        parser.error(f"GD {args.game} requires a Geode {expected_major} SDK, got {sdk_version}")
    if args.jobs < 1:
        parser.error("--jobs must be positive")

    source = Path(__file__).resolve().parent
    output = (args.output or source / f"build-win-{args.game}").resolve()
    project = output / "project"
    binary = output / "build"
    project.mkdir(parents=True, exist_ok=True)
    # Each build gets its own source snapshot and manifest. Both stay rebuildable
    # without editing mod.json back and forth or replacing the installed mod.
    for name in ["CMakeLists.txt", "about.md", "changelog.md", "logo.png"]:
        shutil.copy2(source / name, project / name)
    for name in ["src", "resources"]:
        shutil.copytree(source / name, project / name, dirs_exist_ok=True)
    manifest = json.loads((source / "mod.json").read_text())
    manifest["geode"] = sdk_version
    manifest["gd"] = {"win": args.game}
    (project / "mod.json").write_text(json.dumps(manifest, indent=2) + "\n")

    build_env = dict(os.environ, GEODE_SDK=str(sdk))
    cli = shutil.which(args.cli)
    if cli is None:
        parser.error(f"Geode CLI not found: {args.cli}")
    subprocess.run([
        "cmake", "-S", str(project), "-B", str(binary),
        "-DCMAKE_BUILD_TYPE=RelWithDebInfo", "-DGEODE_DONT_INSTALL_MODS=ON",
        f"-DGEODE_CLI={cli}", *cmake_args,
    ], env=build_env, check=True)
    subprocess.run(["cmake", "--build", str(binary), "--config", "RelWithDebInfo",
                    "--parallel", str(args.jobs)], env=build_env, check=True)
    package = output / f"{manifest['id']}-{args.game}.geode"
    shutil.copy2(binary / f"{manifest['id']}.geode", package)
    print(f"Built {package}")


if __name__ == "__main__":
    main()
