"""Records the lessons with Kokoro, and writes when each word starts and ends.

    python voice/record.py kokoro-v1.0.onnx voices-v1.0.bin [section ...]

It needs bun, ffmpeg, and the packages kokoro-onnx and onnx. Both files are from the releases of
github.com/thewh1teagle/kokoro-onnx.
"""

import difflib
import json
import pathlib
import re
import subprocess
import sys

import numpy as np
import onnx
import onnxruntime
from kokoro_onnx.tokenizer import Tokenizer

VOICE = "af_heart"
SPEED = 1.0
RATE = 24_000
FRAME = 600  # samples for each unit of length that the model gives a sound
BREAK = 0.55  # seconds between paragraphs
REST = 0.16  # seconds between sentences

here = pathlib.Path(__file__).parent
out = here.parent / "src" / "voice"
model = onnx.load(sys.argv[1])
lengths = next(node.output[0] for node in model.graph.node if node.op_type == "Clip")
model.graph.output.append(onnx.helper.make_empty_tensor_value_info(lengths))
session = onnxruntime.InferenceSession(model.SerializeToString())
style = np.load(sys.argv[2])[VOICE]
tokenizer = Tokenizer()


def say(words):
    """The sound of a sentence, and the start and end of each word in seconds."""
    sounds = tokenizer.phonemize(" ".join(words), "en-us")
    ids = tokenizer.tokenize(sounds)
    kept = [c for c in sounds if c in tokenizer.vocab]
    assert len(kept) == len(ids)
    audio, units = session.run(
        ["audio", lengths],
        {"tokens": [[0, *ids, 0]], "style": style[len(ids)].reshape(1, -1).astype(np.float32), "speed": np.array([SPEED], np.float32)},
    )
    ends = np.cumsum(units.reshape(-1)) * FRAME / RATE
    begins = np.concatenate([[0], ends[:-1]])
    # Some words have one sound together, such as "of the". So find each word's own sounds in the sentence.
    alone = [re.sub(r"[^\w]", "", tokenizer.phonemize(word, "en-us")) or "ə" for word in words]
    letters = [(c, i + 1) for i, c in enumerate(kept) if c.isalpha() or c in "ːˈˌ"]
    letters = [(c, i) for c, i in letters if c.isalpha()]
    joined = "".join(alone)
    match = difflib.SequenceMatcher(None, joined, "".join(c for c, _ in letters), autojunk=False)
    where = {}
    for block in match.get_matching_blocks():
        for k in range(block.size):
            where[block.a + k] = letters[block.b + k][1]
    known = sorted(where)
    times = []
    at = 0
    for sound in alone:
        first, last = at, at + len(sound) - 1
        at += len(sound)
        start = np.interp(first, known, [begins[where[k]] for k in known])
        end = np.interp(last, known, [ends[where[k]] for k in known])
        times.append((float(start), float(max(end, start + 0.05))))
    return audio.reshape(-1), times


def record(section):
    sound, times, clock = [], [], 0.0

    def add(samples):
        nonlocal clock
        sound.append(samples)
        clock += len(samples) / RATE

    add(np.zeros(int(0.25 * RATE), np.float32))
    for paragraph in section["paragraphs"]:
        sentence = []
        for word in paragraph:
            sentence.append(word)
            if re.search(r"[.!?]$", word) and not word.endswith("..."):
                samples, spoken = say(sentence)
                times += [(clock + start, clock + end) for start, end in spoken]
                add(samples)
                add(np.zeros(int(REST * RATE), np.float32))
                sentence = []
        assert not sentence, f"{section['id']}: a paragraph ends without a period"
        add(np.zeros(int(BREAK * RATE), np.float32))
    samples = np.concatenate(sound)
    samples = np.clip(samples / np.abs(samples).max() * 0.9, -1, 1)
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(RATE), "-ac", "1", "-i", "-", "-b:a", "32k", str(out / f"{section['id']}.mp3")],
        input=samples.astype(np.float32).tobytes(),
        check=True,
    )
    return [round(ms * 1000) for pair in times for ms in pair]


sections = json.loads(subprocess.run(["bun", str(here / "script.ts")], capture_output=True, check=True, text=True).stdout)
chosen = sys.argv[3:]
known = out / "times.json"
times = json.loads(known.read_text()) if known.exists() else {}
for section in sections:
    if not chosen or section["id"] in chosen:
        times[section["id"]] = record(section)
        print(section["id"], times[section["id"]][-1] / 1000)
lines = ",\n".join(f"  {json.dumps(s['id'])}: {json.dumps(times[s['id']], separators=(',', ':'))}" for s in sections)
known.write_text(f"{{\n{lines}\n}}\n")
