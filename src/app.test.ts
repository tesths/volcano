import { describe, expect, it } from 'vitest';
import { mountApp } from './app';

async function flushRender(): Promise<void> {
  if (typeof window.requestAnimationFrame === 'function') {
    await new Promise<void>((resolve) => {
      window.requestAnimationFrame(() => resolve());
    });
    return;
  }

  await Promise.resolve();
}

describe('mountApp', () => {
  it('renders the chinese whole-mountain cross-section with compact home-study controls by default', () => {
    document.body.innerHTML = '<div id="app"></div>';

    mountApp(document.querySelector('#app') as HTMLElement);

    const eruptionStage = document.querySelector('[data-role="eruption-stage"]');
    const stageHost = document.querySelector('[data-role="cross-section-stage"]');
    const stageCanvas = document.querySelector('[data-role="cross-section-canvas"]');
    const headline = document.querySelector('[data-role="state-name"]');
    const eruptionButtons = document.querySelectorAll('[data-eruption-button]');

    expect(eruptionStage?.getAttribute('data-eruption-state')).toBe('rising');
    expect(headline?.textContent).toContain('上涌');
    expect(stageHost).not.toBeNull();
    expect(stageCanvas?.tagName).toBe('CANVAS');
    expect(eruptionButtons).toHaveLength(4);
    expect(document.querySelectorAll('[data-camera-button]')).toHaveLength(0);
    expect(document.querySelector('.scene-copy')?.getAttribute('aria-live')).toBe('polite');
    expect(document.querySelector('[data-role="eruption-stage"] iframe')).toBeNull();
    expect(document.querySelector('[data-role="stage-label-conduit"]')?.textContent).toContain('主通道');
    expect(document.querySelector('[data-role="inquiry-panel"]')).not.toBeNull();
    expect(document.querySelector('[data-role="inquiry-question"]')?.textContent).toContain('先点左侧情境');
    expect(document.querySelectorAll('[data-role="inquiry-slider"]')).toHaveLength(3);
    expect(document.querySelector('[data-role="replay-stage-button"]')?.textContent).toContain('重播');
    expect(document.querySelector('[data-role="stage-assist"]')?.textContent).toContain('拖动右侧滑杆');
    expect(document.querySelector('[data-role="plume-height"]')?.textContent).toContain('180');
    expect(document.querySelector('[data-role="primary-driver"]')?.textContent).toContain('岩浆含水量');
    expect(document.querySelector('[data-role="share-qr"]')).toBeNull();
    expect(document.querySelectorAll('[data-role="task-card"]')).toHaveLength(1);
  });

  it('updates the inquiry result to the 300 meter challenge combination', async () => {
    document.body.innerHTML = '<div id="app"></div>';

    mountApp(document.querySelector('#app') as HTMLElement);

    const chamberDepth = document.querySelector(
      '[data-role="inquiry-slider"][name="chamberDepthLevel"]',
    ) as HTMLInputElement;
    const waterContent = document.querySelector(
      '[data-role="inquiry-slider"][name="waterContentLevel"]',
    ) as HTMLInputElement;
    const crustThickness = document.querySelector(
      '[data-role="inquiry-slider"][name="crustThicknessLevel"]',
    ) as HTMLInputElement;

    chamberDepth.value = '1';
    chamberDepth.dispatchEvent(new Event('input', { bubbles: true }));
    waterContent.value = '5';
    waterContent.dispatchEvent(new Event('input', { bubbles: true }));
    crustThickness.value = '4';
    crustThickness.dispatchEvent(new Event('input', { bubbles: true }));
    await flushRender();

    const eruptionStage = document.querySelector('[data-role="eruption-stage"]');
    const stateName = document.querySelector('[data-role="state-name"]');
    const plumeHeight = document.querySelector('[data-role="plume-height"]');
    const challengeStatus = document.querySelector('[data-role="challenge-status"]');
    const waterValue = document.querySelector('[data-role="waterContentLevel-value"]');
    const stageHost = document.querySelector('[data-role="cross-section-stage"]');
    const stageAssist = document.querySelector('[data-role="stage-assist"]');

    expect(eruptionStage?.getAttribute('data-eruption-state')).toBe('explosive');
    expect(stateName?.textContent).toContain('喷发');
    expect(plumeHeight?.textContent).toContain('300');
    expect(challengeStatus?.textContent).toContain('已达成');
    expect(waterValue?.textContent).toContain('9%');
    expect(stageHost?.getAttribute('data-focus')).toBe('crustThicknessLevel');
    expect(stageAssist?.textContent).toContain('封盖');
  });
});
