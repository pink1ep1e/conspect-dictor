"""Download the supported Russian Piper models into the local project."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import urllib.request

DIRECTORY = Path(__file__).resolve().parents[1] / ".piper-voices"
REVISION = "293cad0539066f86e6bce3b9780c472cc9157489"
SPEAKERS = ("denis", "irina", "dmitri")


def download(speaker):
    name = f"ru_RU-{speaker}-medium"
    base = f"https://huggingface.co/rhasspy/piper-voices/resolve/{REVISION}/ru/ru_RU/{speaker}/medium/"
    for remote, local in ((f"{name}.onnx", f"{name}.onnx"),
                          (f"{name}.onnx.json", f"{name}.onnx.json"),
                          ("MODEL_CARD", f"{name}.MODEL_CARD")):
        target = DIRECTORY / local
        if not target.is_file():
            temporary = target.with_suffix(target.suffix + ".part")
            try:
                urllib.request.urlretrieve(base + remote, temporary)
                temporary.replace(target)
            finally:
                temporary.unlink(missing_ok=True)
    print(f"{name}: ready", flush=True)


if __name__ == "__main__":
    DIRECTORY.mkdir(exist_ok=True)
    with ThreadPoolExecutor(max_workers=3) as executor:
        list(executor.map(download, SPEAKERS))
