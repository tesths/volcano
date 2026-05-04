import { afterEach, describe, expect, it } from 'vitest';
import { createCrossSectionStage, type EruptionStageSnapshot } from './eruption-stage';

const initialStage: EruptionStageSnapshot = {
  eruptionState: 'rising',
  visual: {
    chamber: 0.36,
    conduit: 0.28,
    plume: 0.18,
    runoff: 0.04,
    ejecta: 0.06,
    pressure: 0.24,
  },
};

const explosiveStage: EruptionStageSnapshot = {
  eruptionState: 'explosive',
  visual: {
    chamber: 1,
    conduit: 1,
    plume: 1,
    runoff: 0.94,
    ejecta: 0.9,
    pressure: 1,
  },
  focus: 'waterContentLevel',
};

describe('createCrossSectionStage', () => {
  const originalRaf = window.requestAnimationFrame;
  const originalCancel = window.cancelAnimationFrame;

  afterEach(() => {
    Object.defineProperty(window, 'requestAnimationFrame', {
      configurable: true,
      writable: true,
      value: originalRaf,
    });
    Object.defineProperty(window, 'cancelAnimationFrame', {
      configurable: true,
      writable: true,
      value: originalCancel,
    });
  });

  it('stays idle at rest and stops scheduling frames after the transition settles', () => {
    document.body.innerHTML = '<div id="host"></div>';

    const host = document.querySelector('#host') as HTMLElement;
    const scheduled = new Map<number, FrameRequestCallback>();
    let nextFrameId = 1;

    Object.defineProperty(window, 'requestAnimationFrame', {
      configurable: true,
      writable: true,
      value: (callback: FrameRequestCallback) => {
        const frameId = nextFrameId;
        nextFrameId += 1;
        scheduled.set(frameId, callback);
        return frameId;
      },
    });
    Object.defineProperty(window, 'cancelAnimationFrame', {
      configurable: true,
      writable: true,
      value: (frameId: number) => {
        scheduled.delete(frameId);
      },
    });

    const runtime = createCrossSectionStage(host, initialStage);

    expect(scheduled.size).toBe(0);

    runtime.update(explosiveStage);

    expect(scheduled.size).toBe(1);

    let timestamp = 0;

    for (let index = 0; index < 180 && scheduled.size > 0; index += 1) {
      const nextEntry = scheduled.entries().next().value;

      if (!nextEntry) {
        break;
      }

      const [frameId, callback] = nextEntry;
      scheduled.delete(frameId);
      timestamp += 16;
      callback(timestamp);
    }

    expect(scheduled.size).toBe(0);
    runtime.dispose();
  });
});
