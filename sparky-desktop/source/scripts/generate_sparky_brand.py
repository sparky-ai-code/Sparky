"""Compatibility entry point. The production desktop exporter now owns all sizes."""

from pathlib import Path
import subprocess


if __name__ == "__main__":
    root = Path(__file__).resolve().parents[1]
    subprocess.run(["node", "scripts/export-sparky-icons.ts"], cwd=root, check=True)
