"""Read synthesis requests from Next.js and return WAV data as JSON lines."""
import base64
import io
import json
from pathlib import Path
import sys
import wave

from piper_tts import PiperVoice, SynthesisConfig

MODELS = Path(__file__).resolve().parents[1] / ".piper-voices"
voices = {}

for line in sys.stdin.buffer:
    request = json.loads(line.decode("utf-8"))
    try:
        name = request["voice"]
        if name not in voices:
            voices[name] = PiperVoice.load(MODELS / f"{name}.onnx")
        with io.BytesIO() as data:
            with wave.open(data, "wb") as wav:
                voices[name].synthesize_wav(
                    request["text"],
                    wav,
                    syn_config=SynthesisConfig(length_scale=1 / request["rate"]),
                )
            reply = {"id": request["id"], "wav": base64.b64encode(data.getvalue()).decode("ascii")}
    except Exception as error:
        print(error, file=sys.stderr, flush=True)
        reply = {"id": request["id"], "error": True}
    print(json.dumps(reply), flush=True)
