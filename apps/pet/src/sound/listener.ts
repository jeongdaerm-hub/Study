/**
 * 소리 듣기 (웹 전용): 마이크 소리를 약 1초씩 잘라 폰 안에서 YAMNet 으로 종류만 구분
 *  - 녹음 파일을 만들지 않음. 받은 소리 조각은 구분이 끝나면 버림
 *  - 모델·엔진 파일은 우리 웹 주소(ml/)에서 받음 (처음 한 번, 이후 저장본)
 *  - MediaPipe 엔진의 사용 통계 전송(odml.pa.googleapis.com)은 막음: 소리·결과가 밖으로 나가지 않게
 */
import { hasNativeBridge, shellSupports } from '@daro/app-core';
import { MEDIAPIPE_AUDIO_VERSION, pickSound, SoundCounter, SOUND_MIN_SCORE } from '../logic/sound.ts';

const ML_DIR = `ml/mediapipe-audio-${MEDIAPIPE_AUDIO_VERSION}/`;
const MODEL_URL = 'ml/yamnet-1/yamnet.tflite';
/** 처음 받는 크기 (엔진 + 모델, 안내용) */
export const FIRST_DOWNLOAD_MB = 27;

export type MicSupport = 'ok' | 'need-app-update' | 'no-mic';

/** 이 화면에서 마이크를 쓸 수 있는지 (앱 껍데기가 옛날 거면 새 APK 필요) */
export function micSupport(): MicSupport {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) return 'no-mic';
  if (hasNativeBridge() && !shellSupports('mic')) return 'need-app-update';
  return 'ok';
}

const BLOCKED_HOSTS = ['odml.pa.googleapis.com'];
let fetchGuarded = false;
/** 엔진의 사용 통계 전송만 막음 (다른 요청은 그대로) */
function guardTelemetry() {
  if (fetchGuarded || typeof window === 'undefined' || typeof window.fetch !== 'function') return;
  fetchGuarded = true;
  const orig = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    try {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (BLOCKED_HOSTS.includes(new URL(url, document.baseURI).host)) return Promise.resolve(new Response(null, { status: 204 }));
    } catch {
      // 주소를 못 읽으면 원래대로
    }
    return orig(input, init);
  };
}

interface Classifier {
  classify(audioData: Float32Array, sampleRate?: number): { classifications: { categories: { categoryName: string; score: number }[] }[] }[];
  close(): void;
}

let classifierPromise: Promise<Classifier> | null = null;

type EngineModule = typeof import('@mediapipe/tasks-audio');
const ENGINE_GLOBAL = '__daroAudioEngine';

/**
 * 엔진(ES 모듈)을 우리 주소에서 불러옴. 번들러(Metro)가 엔진 안의 동적 import 를 못 다뤄서
 * 앱 번들에 넣지 않고 <script type="module"> 로 따로 읽음
 */
function loadEngineModule(url: string): Promise<EngineModule> {
  const w = window as unknown as Record<string, unknown>;
  if (w[ENGINE_GLOBAL]) return Promise.resolve(w[ENGINE_GLOBAL] as EngineModule);
  return new Promise((resolve, reject) => {
    const done = `${ENGINE_GLOBAL}Ready`;
    const timer = setTimeout(() => reject(new Error('엔진을 불러오지 못했어요 (시간 초과)')), 60000);
    window.addEventListener(
      done,
      () => {
        clearTimeout(timer);
        const m = w[ENGINE_GLOBAL] as EngineModule | undefined;
        if (m) resolve(m);
        else reject(new Error('엔진을 불러오지 못했어요'));
      },
      { once: true },
    );
    const el = document.createElement('script');
    el.type = 'module';
    el.textContent = `import * as m from ${JSON.stringify(url)};window.${ENGINE_GLOBAL}=m;window.dispatchEvent(new Event(${JSON.stringify(done)}));`;
    el.onerror = () => {
      clearTimeout(timer);
      reject(new Error('엔진을 불러오지 못했어요'));
    };
    document.head.appendChild(el);
  });
}

async function loadClassifier(): Promise<Classifier> {
  guardTelemetry();
  const base = new URL(ML_DIR, document.baseURI).href.replace(/\/$/, '');
  const { AudioClassifier, FilesetResolver } = await loadEngineModule(`${base}/audio_bundle.mjs`);
  const fileset = await FilesetResolver.forAudioTasks(base);
  const res = await fetch(new URL(MODEL_URL, document.baseURI).href);
  if (!res.ok) throw new Error(`모델을 받지 못했어요 (${res.status})`);
  const model = new Uint8Array(await res.arrayBuffer());
  return (await AudioClassifier.createFromOptions(fileset, {
    baseOptions: { modelAssetBuffer: model },
    maxResults: 10,
    scoreThreshold: SOUND_MIN_SCORE,
  })) as unknown as Classifier;
}

/** 엔진·모델 준비 (한 번만, 실패하면 다음에 다시 시도) */
export function prepareClassifier(): Promise<Classifier> {
  if (!classifierPromise) {
    classifierPromise = loadClassifier().catch((e) => {
      classifierPromise = null;
      throw e;
    });
  }
  return classifierPromise;
}

export interface ListenSession {
  counter: SoundCounter;
  stop(): void;
}

/**
 * 듣기 시작. onUpdate 는 약 1초마다 불림. maxSec 가 지나면 스스로 멈추고 onEnd 호출
 * 오류(권한 거절 등)는 throw
 */
export async function startListening(opts: { maxSec: number; onUpdate: (c: SoundCounter) => void; onEnd: (c: SoundCounter) => void }): Promise<ListenSession> {
  const classifier = await prepareClassifier();
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 },
  });
  const Ctx: typeof AudioContext = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  let ctx: AudioContext;
  try {
    ctx = new Ctx({ sampleRate: 16000 });
  } catch {
    ctx = new Ctx();
  }
  const source = ctx.createMediaStreamSource(stream);
  // 소리 조각을 약 1초씩 모아서 구분 (모델이 0.975초 단위로 봄)
  const node = ctx.createScriptProcessor(4096, 1, 1);
  const need = Math.round(ctx.sampleRate * 1.0);
  let chunks: Float32Array[] = [];
  let have = 0;
  const counter = new SoundCounter();
  let wake: { release(): Promise<void> } | null = null;
  try {
    wake = (await (navigator as unknown as { wakeLock?: { request(t: 'screen'): Promise<{ release(): Promise<void> }> } }).wakeLock?.request('screen')) ?? null;
  } catch {
    wake = null;
  }
  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    node.onaudioprocess = null;
    try {
      source.disconnect();
      node.disconnect();
    } catch {
      // 이미 끊김
    }
    stream.getTracks().forEach((t) => t.stop());
    void ctx.close().catch(() => undefined);
    void wake?.release().catch(() => undefined);
    opts.onEnd(counter);
  };
  node.onaudioprocess = (e) => {
    if (stopped) return;
    chunks.push(new Float32Array(e.inputBuffer.getChannelData(0)));
    have += e.inputBuffer.length;
    if (have < need) return;
    const data = new Float32Array(have);
    let at = 0;
    for (const c of chunks) {
      data.set(c, at);
      at += c.length;
    }
    chunks = [];
    have = 0;
    const windowSec = data.length / ctx.sampleRate;
    let results: ReturnType<Classifier['classify']> = [];
    try {
      results = classifier.classify(data, ctx.sampleRate);
    } catch {
      results = [];
    }
    if (!results.length) counter.add(null, windowSec);
    else {
      // 결과가 여러 구간으로 나오면 구간 길이를 나눠서 셈
      const each = windowSec / results.length;
      for (const r of results) counter.add(pickSound(r.classifications[0]?.categories ?? []), each);
    }
    opts.onUpdate(counter);
    if (counter.seconds >= opts.maxSec) stop();
  };
  source.connect(node);
  // 일부 브라우저는 출력에 연결해야 처리가 돎 (출력은 무음)
  node.connect(ctx.destination);
  if (ctx.state === 'suspended') await ctx.resume().catch(() => undefined);
  return { counter, stop };
}
