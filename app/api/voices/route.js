import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { neuralVoices } from '../../voice-catalog';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const root = process.cwd();
const python = join(root, '.piper-env', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
const modelDir = join(root, '.piper-voices');
let worker;
let sequence = 0;
const pending = new Map();

function available() {
  if (!existsSync(python)) return [];
  return neuralVoices.filter(({ id }) =>
    existsSync(join(modelDir, id + '.onnx')) && existsSync(join(modelDir, id + '.onnx.json'))
  ).map(({ id }) => id);
}

function startWorker() {
  const process = spawn(python, [join(root, 'scripts', 'piper-worker.py')], {
    cwd: root,
    stdio: ['pipe', 'pipe', 'inherit'],
    windowsHide: true,
  });
  const reader = createInterface({ input: process.stdout });
  function close() {
    if (worker !== process) return;
    worker = undefined;
    reader.close();
    for (const task of pending.values()) task.finish(null);
  }
  process.on('error', close);
  process.on('close', close);
  process.stdin.on('error', () => process.kill());
  reader.on('line', line => {
    try {
      const result = JSON.parse(line);
      pending.get(result.id)?.finish(result.wav ?? null);
    } catch {
      process.kill();
    }
  });
  return process;
}

function synthesize(input) {
  worker ??= startWorker();
  const process = worker;
  const id = ++sequence;
  return new Promise(resolve => {
    const timeout = setTimeout(() => process.kill(), 20000);
    pending.set(id, {
      finish(wav) {
        clearTimeout(timeout);
        pending.delete(id);
        resolve(wav);
      },
    });
    process.stdin.write(JSON.stringify({ id, ...input }) + '\n');
  });
}

export function GET() {
  return Response.json({ voices: available() }, { headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(request) {
  let payload;
  try {
    payload = await request.json();
  } catch {
    return new Response(null, { status: 400 });
  }
  if (!payload || !available().includes(payload.voice) ||
      typeof payload.text !== 'string' || !payload.text.trim() || payload.text.length > 420 ||
      typeof payload.rate !== 'number' || !Number.isFinite(payload.rate) || payload.rate < 0.7 || payload.rate > 1.3) {
    return new Response(null, { status: 400 });
  }
  if (pending.size >= 8) return new Response(null, { status: 503 });
  const wav = await synthesize({ voice: payload.voice, text: payload.text, rate: payload.rate });
  if (!wav) return new Response(null, { status: 503 });
  return new Response(Buffer.from(wav, 'base64'), { headers: {
    'Content-Type': 'audio/wav',
    'Cache-Control': 'no-store',
  } });
}
