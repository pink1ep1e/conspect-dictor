"""Install the local Piper runtime and download its models."""
from pathlib import Path
import subprocess
import sys
import venv

root = Path(__file__).resolve().parents[1]
env = root / ".piper-env"
python = env / ("Scripts/python.exe" if sys.platform == "win32" else "bin/python")
if not python.is_file():
    venv.create(env, with_pip=True)
subprocess.run([str(python), "-m", "pip", "install", "piper-tts==1.9.0"], check=True)
subprocess.run([str(python), str(root / "scripts" / "download-voices.py")], check=True)
