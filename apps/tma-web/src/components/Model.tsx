import { useEffect, useRef, useState } from 'react';
import { prefersFlat, reducesMotion } from '../lib/motion.ts';
import type { PictureName } from '../lib/pictures.ts';
import type { SolidName } from '../lib/solidNames.ts';

export type Subject =
  | { solid: SolidName }
  /** A whole scene, for exam questions about pictures. It is only ever photographed. */
  | { picture: PictureName }
  /** `pose` picks one position of a pair such as /w/ and /v/; without it both are shown in turn. */
  | { mouth: number; pose?: number | null; /** Fills small places. */ close?: boolean };

/** Photographs are taken once per size and kept for the visit. */
const album = new Map<string, HTMLCanvasElement>();
const queue: Array<() => void> = [];

/** A few photographs per frame at most, so a list full of them never holds up a tap. */
function soon(job: () => void): void {
  queue.push(job);
  if (queue.length > 1) return;
  const work = () => {
    const end = performance.now() + 5;
    while (queue.length > 0 && performance.now() < end) {
      queue[0]();
      queue.shift();
    }
    if (queue.length > 0) requestAnimationFrame(work);
  };
  requestAnimationFrame(work);
}

/** Pictures wait until the page itself has been shown and can be used. */
const whenIdle = () =>
  new Promise<void>((resolve) => {
    if (window.requestIdleCallback) window.requestIdleCallback(() => resolve(), { timeout: 1200 });
    else setTimeout(resolve, 60);
  });

async function takePhoto(target: HTMLCanvasElement, subject: Subject): Promise<boolean> {
  if (prefersFlat()) return false;
  await whenIdle();
  const theme = document.documentElement.dataset.theme;
  const key = JSON.stringify([subject, target.width, target.height, 'mouth' in subject && theme]);
  let develop: ((picture: HTMLCanvasElement) => void) | null = null;
  if ('solid' in subject) {
    const { photographSolid, prepareSolids } = await import('../lib/solids.ts');
    const kit = await prepareSolids();
    if (kit) develop = (picture) => photographSolid(picture, kit, subject.solid);
  } else if ('picture' in subject) {
    const [{ photographPicture }, { prepareSolids }] = await Promise.all([
      import('../lib/pictures.ts'),
      import('../lib/solids.ts'),
    ]);
    const kit = await prepareSolids();
    if (kit) develop = (picture) => photographPicture(picture, kit, subject.picture);
  } else {
    const { photographMouth, prepareMouth } = await import('../lib/mouth.ts');
    const cast = await prepareMouth();
    if (cast) develop = (picture) => photographMouth(picture, cast, subject);
  }
  if (!develop) return false;
  return new Promise((resolve) => {
    soon(() => {
      let picture = album.get(key);
      if (!picture) {
        picture = document.createElement('canvas');
        picture.width = target.width;
        picture.height = target.height;
        develop(picture);
        album.set(key, picture);
      }
      target.getContext('2d')?.drawImage(picture, 0, 0);
      resolve(true);
    });
  });
}

/**
 * A 3D thing that fills its parent. It is a photograph, which costs nothing, until it is `live`:
 * then the one 3D canvas of the app comes here, and it moves and can be turned with a finger.
 */
export function Model({
  subject,
  live = false,
  onPose,
}: {
  subject: Subject;
  live?: boolean;
  /** Tells which sound of a pair the live mouth is saying. */
  onPose?: (pose: number) => void;
}) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const photoRef = useRef<HTMLCanvasElement | null>(null);
  const [losses, setLosses] = useState(0);
  const key = JSON.stringify(subject);

  useEffect(() => {
    const photo = photoRef.current;
    if (!photo) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    photo.width = Math.round(photo.clientWidth * ratio);
    photo.height = Math.round(photo.clientHeight * ratio);
    if (photo.width === 0 || photo.height === 0) return;
    photo.classList.remove('developed');
    let left = false;
    takePhoto(photo, subject).then(
      (taken) => {
        if (left) return;
        photo.classList.toggle('developed', taken);
        hostRef.current?.classList.toggle('absent', !taken);
      },
      () => undefined, // offline: the place stays empty
    );
    return () => {
      left = true;
    };
  }, [key, losses]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !live || losses > 2 || prefersFlat() || 'picture' in subject) return;
    let takeDown: (() => void) | null = null;
    let left = false;
    const options = { still: reducesMotion(), onLost: () => setLosses((n) => n + 1) };
    void (async () => {
      const { whenFree } = await import('../lib/gpu.ts');
      if ('solid' in subject) {
        const { prepareSolids, showSolid } = await import('../lib/solids.ts');
        const kit = await prepareSolids();
        await whenFree();
        if (kit && !left) takeDown = showSolid(host, kit, subject.solid, options);
      } else {
        const { prepareMouth, showMouth } = await import('../lib/mouth.ts');
        const cast = await prepareMouth();
        await whenFree();
        const shown = { ruleId: subject.mouth, pose: subject.pose ?? null };
        if (cast && !left) takeDown = showMouth(host, cast, shown, { ...options, onPose });
      }
      if (takeDown) host.classList.add('hung');
    })().catch(() => undefined);
    return () => {
      left = true;
      takeDown?.();
      host.classList.remove('hung');
    };
  }, [key, live, losses]);

  return (
    <div ref={hostRef} className="model" aria-hidden="true">
      <canvas ref={photoRef} className="photo" />
    </div>
  );
}
