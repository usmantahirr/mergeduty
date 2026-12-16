"""MergeDuty handoff launcher. Python 3.11+ for portable commands, 3.12 for FastAPI."""
import argparse
import hashlib
import json
import os
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT / "backend" / "src"))


def verify() -> None:
    manifest = ROOT / "SHA256.json"
    if not manifest.is_file():
        raise SystemExit("No transfer manifest. Run verify in the extracted transfer package.")
    files = json.loads(manifest.read_text(encoding="utf-8"))
    for name, digest in files.items():
        path = (ROOT / name).resolve()
        if not path.is_relative_to(ROOT) or not path.is_file():
            raise SystemExit(f"Missing file: {name}. Extract the ZIP to a fresh folder.")
        if hashlib.sha256(path.read_bytes()).hexdigest() != digest:
            raise SystemExit(f"Missing or changed file: {name}. Extract the original ZIP to a fresh folder.")
    print(f"Verified {len(files)} packaged files.")


def dashboard(command: str, port: int) -> None:
    if sys.version_info[:2] != (3, 12):
        raise SystemExit("The full dashboard requires Python 3.12. See START-HERE.md.")
    if not (ROOT / "web/out/index.html").is_file():
        raise SystemExit("Missing dashboard export. Use the complete transfer ZIP or build the frontend.")
    # Do not inherit deployment settings, credentials or state from the caller.
    for key in list(os.environ):
        if key.upper().startswith("MERGEDUTY_"):
            del os.environ[key]
    cwd = os.getcwd()
    with tempfile.TemporaryDirectory(prefix="mergeduty-rehearsal-") as work:
        os.chdir(work)
        os.environ.update(MERGEDUTY_DEMO_MODE="true", MERGEDUTY_AUTH_MODE="dev",
                          MERGEDUTY_STATE_FILE=str(Path(work) / "state.json"),
                          MERGEDUTY_AUTH_STATE_FILE=str(Path(work) / "auth.json"),
                          MERGEDUTY_PUBLIC_URL=f"http://127.0.0.1:{port}")
        try:
            if command == "smoke":
                from mergeduty.tools.check_dashboard import main as smoke
                smoke()
            else:
                import uvicorn

                from mergeduty.main import app
                print(f"Sample data only. Open http://127.0.0.1:{port}/sign-in · Ctrl+C to stop.")
                uvicorn.run(app, host="127.0.0.1", port=port, access_log=False)
        except ModuleNotFoundError as e:
            raise SystemExit(f"Missing {e.name}. Install the locked runtime as described in START-HERE.md.") from None
        finally:
            # Leave the temporary folder before it is removed (Windows can't delete the current directory).
            os.chdir(cwd)


def private_home(home: Path) -> None:
    """The pilot folder holds settings and reports: owner-only on POSIX, also when it already exists."""
    home.mkdir(mode=0o700, parents=True, exist_ok=True)
    if os.name == "posix":
        os.chmod(home, 0o700)


def create_private(path: Path, text: str) -> None:
    """Create a new owner-only file; refuse to overwrite (security review 16 Dec)."""
    fd = os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as file:
        file.write(text)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=["verify", "rehearse", "init", "check", "watch", "smoke", "demo"])
    parser.add_argument("--home", type=Path, default=Path.home() / ".mergeduty-pilot",
                        help="Private working directory outside the extracted package")
    parser.add_argument("--port", type=int, default=8000)
    args = parser.parse_args()
    if args.command == "verify":
        verify()
        return
    if args.command in ("smoke", "demo"):
        if not 1024 <= args.port <= 65535:
            parser.error("Choose a port between 1024 and 65535.")
        dashboard(args.command, args.port)
        return
    if sys.version_info < (3, 11):
        parser.error("Use Python 3.11 or newer.")
    from datetime import UTC, datetime
    from zoneinfo import ZoneInfo

    from mergeduty.domain.pilot import compare
    from mergeduty.tools.pilot import WatchError, pilot, read_config
    home = args.home.expanduser().resolve()
    if home.is_relative_to(ROOT):
        parser.error("Use a private working directory outside this package.")
    config = home / "pilot.toml"
    try:
        if args.command == "init":
            private_home(home)
            create_private(config, (ROOT / "pilot.example.toml").read_text(encoding="utf-8"))
            print(f"Edit {config} on the internal laptop. Then run check.")
        elif args.command == "check":
            roster = read_config(config)
            day = datetime.now(UTC if roster.timezone == "UTC" else ZoneInfo(roster.timezone)).date()
            result = compare(roster, day, [])
            print(f"Local configuration valid. Duty date {result.day.date}. No network requests.")
        else:
            private_home(home)
            pilot(home, live=args.command == "watch")
    except FileExistsError:
        parser.error("Configuration already exists. Edit the existing pilot.toml.")
    except FileNotFoundError:
        parser.error("Missing configuration. Run init and edit pilot.toml.")
    except OSError:
        parser.error("Check private folder access, disk space and open files.")
    except (ValueError, WatchError) as error:
        parser.error(str(error))


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        raise SystemExit("Cancelled.") from None
