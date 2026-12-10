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
const requestLimit = 4096;
let synthesisBudget = 8;
let budgetUpdatedAt = Date.now();

function reserveSynthesis() {
  const now = Date.now();
  synthesisBudget = Math.min(8, synthesisBudget + Math.max(0, now - budgetUpdatedAt) * 0.003);
  budgetUpdatedAt = now;
  if (synthesisBudget < 1 || pending.size >= 4) return false;
  synthesisBudget -= 1;
  return true;
}

async function parseRequest(request) {
  const reader = request.body?.getReader();
  if (!reader) throw new Error('Empty request');
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > requestLimit) {
        void reader.cancel().catch(() => {});
        throw new RangeError('Request too large');
      }
      chunks.push(Buffer.from(value));
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } finally {
    reader.releaseLock();
  }
}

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
    env: { ...globalThis.process.env, OMP_NUM_THREADS: '1', OPENBLAS_NUM_THREADS: '1' },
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
    payload = await parseRequest(request);
  } catch (error) {
    return new Response(null, { status: error instanceof RangeError ? 413 : 400 });
  }
  if (!payload || !available().includes(payload.voice) ||
      typeof payload.text !== 'string' || !payload.text.trim() || payload.text.length > 420 ||
      typeof payload.rate !== 'number' || !Number.isFinite(payload.rate) || payload.rate < 0.7 || payload.rate > 1.3) {
    return new Response(null, { status: 400 });
  }
  if (!reserveSynthesis()) return new Response(null, { status: 429, headers: { 'Retry-After': '1' } });
  const wav = await synthesize({ voice: payload.voice, text: payload.text, rate: payload.rate });
  if (!wav) return new Response(null, { status: 503 });
  return new Response(Buffer.from(wav, 'base64'), { headers: {
    'Content-Type': 'audio/wav',
    'Cache-Control': 'no-store',
  } });
}
