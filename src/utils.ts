export function isTargetVideo(target: EventTarget | null): target is HTMLVideoElement {
  return target instanceof HTMLVideoElement && target.classList.contains('htmlvideoplayer');
}
