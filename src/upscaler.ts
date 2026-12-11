import * as Anime4KJS from '../Anime4KJS/src';
import { PRESETS, type Anime4KPreset } from './presets';
import { isTargetVideo } from './utils';

type UpscalerDetachedState = {
  kind: 'detached';
  video?: HTMLVideoElement;
  selectedPreset: Anime4KPreset;
  targetFps: number;
};

type UpscalerAttachedState = {
  kind: 'attached';
  video: HTMLVideoElement;
  canvas: HTMLCanvasElement;
  upscaler: Anime4KJS.VideoUpscaler;
  selectedPreset: Anime4KPreset;
  targetFps: number;
};

type UpscalerState = UpscalerDetachedState | UpscalerAttachedState;

let state: UpscalerState = {
  kind: 'detached',
  video: undefined,
  selectedPreset: PRESETS['Disabled'],
  targetFps: 30,
};

export function setPreset(preset: Anime4KPreset): void {
  state.selectedPreset = preset;

  detach();

  // reattach only if enabled and we have a video
  if (preset !== PRESETS['Disabled'] && state.video) {
    attachAndSync(state.video);
  }
}

export function getSelectedPreset(): Anime4KPreset {
  return state.selectedPreset;
}

function attach(): void {
  if (state.kind === 'attached' || !state.video || state.selectedPreset === PRESETS['Disabled']) {
    return;
  }

  const canvas = document.createElement('canvas');
  canvas.classList.add('htmlvideoplayer');
  canvas.style.height = 'auto';
  canvas.style.width = `min(100%, 100vh * ${state.video.videoWidth} / ${state.video.videoHeight})`;
  canvas.style.setProperty('margin', '0 auto', 'important');

  // move the video out of view instead of disabling it, because otherwise the subtitles are automatically turned off
  state.video.style.position = 'absolute';
  state.video.style.left = '-9999px';
  state.video.before(canvas);

  const upscaler = new Anime4KJS.VideoUpscaler(state.selectedPreset, state.targetFps);
  upscaler.attachVideo(state.video, canvas);

  state = {
    ...state,
    kind: 'attached',
    video: state.video,
    canvas,
    upscaler,
  };
}

function detach(): void {
  if (state.kind !== 'attached') return;

  state.upscaler.detachVideo();
  state.canvas.remove();
  // restore video
  state.video.style.removeProperty('position');
  state.video.style.removeProperty('left');

  state = {
    ...state,
    kind: 'detached',
  };
}

// Whether the upscaler's render loop should be running for the given video:
// playing, not ended, and enough data buffered
function shouldUpscalerRun(video: HTMLVideoElement): boolean {
  return !video.paused && !video.ended && video.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA;
}

function attachAndSync(video: HTMLVideoElement): void {
  // detach first if different video was loaded
  if (state.video !== video) {
    detach();
  }

  state.video = video;

  // Wait for video metadata to be loaded before attaching
  // This fixes the issue where video starts at 00:00 with preset enabled
  // but videoWidth/videoHeight are 0, causing black video
  if (video.readyState >= HTMLMediaElement.HAVE_METADATA) {
    attachAndSyncInternal(video);
    return;
  }

  const onLoadedMetadata = () => {
    video.removeEventListener('loadedmetadata', onLoadedMetadata);
    attachAndSyncInternal(video);
  };
  video.addEventListener('loadedmetadata', onLoadedMetadata);
}

function attachAndSyncInternal(video: HTMLVideoElement): void {
  attach();
  if (shouldUpscalerRun(video)) start();
  else loadSingleFrame();
}

function start(): void {
  if (state.kind !== 'attached') return;
  state.upscaler.start();
  state.canvas.style.visibility = 'visible';
}

function stop(): void {
  if (state.kind !== 'attached') return;
  state.upscaler.stop();
}

function pause(): void {
  if (state.kind !== 'attached') return;
  state.upscaler.stop();
  state.canvas.style.visibility = 'visible';
}

function loadSingleFrame(): void {
  if (state.kind !== 'attached') return;
  start();
  pause();
}

const onVideoEvent = (type: string, listener: (video: HTMLVideoElement) => void) => {
  document.addEventListener(
    type,
    (e) => {
      if (!isTargetVideo(e.target)) return;
      listener(e.target);
    },
    true,
  );
};

export function initVideoListeners(): void {
  onVideoEvent('play', attachAndSync);

  onVideoEvent('pause', pause);
  onVideoEvent('ended', stop);

  onVideoEvent('seeking', pause);
  onVideoEvent('seeked', attachAndSync);

  // loadstart - fires when a new video source starts loading (e.g. next episode)
  // We need to detach the current upscaler so it can re-attach with new video dimensions
  onVideoEvent('loadstart', () => {
    if (state.kind === 'attached') {
      detach();
    }
  });

  // playing - fires when playback actually starts (after canplay/canplaythrough)
  // This is the correct event to re-attach the upscaler after an episode
  // transition: 'play' fires too early (no metadata) and 'loadeddata' fires
  // before playback actually starts.
  onVideoEvent('playing', attachAndSync);
}
