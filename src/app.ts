import {
  evaluateInquiry,
  formatInquiryValue,
  inquiryControlMeta,
  inquiryDefaults,
  resolveStageVisual,
} from './inquiry';
import type { EruptionState, InquiryControlKey } from './model';
import { inquiryControlKeys, eruptionStates } from './model';
import { createCrossSectionStage } from './eruption-stage';
import { createInitialState, setEruptionState, setInquiryControlLevel } from './state';

interface EruptionSceneConfig {
  name: string;
  summary: string;
  plume: string;
  surface: string;
  tremor: string;
  badge: string;
}

const eruptionScenes: Record<EruptionState, EruptionSceneConfig> = {
  dormant: {
    name: '休眠剖面',
    summary: '岩浆腔仍有余热，主通道基本封闭，山体处于安静蓄压状态。',
    plume: '山顶仅有微弱热雾',
    surface: '外坡没有熔岩外流',
    tremor: '背景性沉降震动',
    badge: '低压状态',
  },
  rising: {
    name: '岩浆上涌',
    summary: '岩浆沿主通道持续上升，逐步抬升并加热火山口下方区域。',
    plume: '火山口出现蒸汽与气体',
    surface: '坡面仍然干燥',
    tremor: '浅层压力脉冲增强',
    badge: '岩浆柱抬升',
  },
  overflow: {
    name: '熔岩溢流',
    summary: '岩浆抵达口缘并开始越过山口，沿坡面形成高温熔岩外流。',
    plume: '蒸汽中夹杂熔岩喷溅',
    surface: '外坡出现熔岩外流',
    tremor: '主通道持续翻涌',
    badge: '地表突破',
  },
  explosive: {
    name: '熔岩喷泉喷发',
    summary: '内部压力达到峰值，炽亮岩浆喷泉冲出火山口并伴随强烈抛射。',
    plume: '炽亮熔岩喷泉',
    surface: '高温熔岩快速下泄',
    tremor: '剧烈通道轰鸣',
    badge: '喷泉峰值',
  },
};

const eruptionButtonLabels: Record<EruptionState, string> = {
  dormant: '休眠',
  rising: '上涌',
  overflow: '溢流',
  explosive: '喷发',
};

const defaultStageAssist =
  '拖动右侧滑杆，左侧会同步突出岩浆腔、通道压力和喷流高度；想再看一遍，点“重播变化”。';

const stageAssistByFocus: Record<InquiryControlKey, string> = {
  chamberDepthLevel: '看左侧岩浆腔：越浅越容易上顶，液面和腔体光晕会明显抬升。',
  waterContentLevel: '看左侧主通道和喷流：含水量越高，喷泉越亮、越高，抛射也更明显。',
  crustThicknessLevel: '看左侧火山口和围岩：地壳越厚，封盖越强，压力环和裂隙会更明显。',
};

let activeMountCleanup: (() => void) | null = null;

function getRequiredElement<T extends Element>(root: ParentNode, selector: string): T {
  const element = root.querySelector(selector);

  if (!(element instanceof Element)) {
    throw new Error(`Missing required element: ${selector}`);
  }

  return element as T;
}

function renderButtons<T extends string>(
  values: readonly T[],
  attributeName: string,
  labels: Record<T, string>,
): string {
  return values
    .map(
      (value) => `
        <button class="control-button" type="button" ${attributeName}="${value}" aria-pressed="false">
          <span>${labels[value]}</span>
        </button>
      `,
    )
    .join('');
}

function updatePressedState(
  root: ParentNode,
  selector: string,
  attributeName: string,
  activeValue: string,
): void {
  root.querySelectorAll<HTMLButtonElement>(selector).forEach((button) => {
    const isActive = button.getAttribute(attributeName) === activeValue;

    button.setAttribute('aria-pressed', String(isActive));
    button.classList.toggle('is-active', isActive);
  });
}

function updateText(element: HTMLElement, nextValue: string): void {
  if (element.textContent !== nextValue) {
    element.textContent = nextValue;
  }
}

function updateDataAttribute(element: HTMLElement, key: string, nextValue: string): void {
  if (element.dataset[key] !== nextValue) {
    element.dataset[key] = nextValue;
  }
}

function updateWidth(element: HTMLElement, nextWidth: string): void {
  if (element.style.width !== nextWidth) {
    element.style.width = nextWidth;
  }
}

function isEruptionState(value: string | undefined): value is EruptionState {
  return value !== undefined && eruptionStates.includes(value as EruptionState);
}

function isInquiryControlKey(value: string | undefined): value is InquiryControlKey {
  return value !== undefined && inquiryControlKeys.includes(value as InquiryControlKey);
}

function renderInquirySliders(): string {
  return inquiryControlKeys
    .map((controlKey) => {
      const meta = inquiryControlMeta[controlKey];
      const minValue = meta.values[0];
      const maxValue = meta.values[meta.values.length - 1];

      return `
        <label class="inquiry-slider-card">
          <div class="inquiry-slider-head">
            <span class="inquiry-slider-label">${meta.label}</span>
            <strong data-role="${controlKey}-value"></strong>
          </div>
          <input
            class="inquiry-slider"
            data-role="inquiry-slider"
            type="range"
            min="1"
            max="5"
            step="1"
            value="${inquiryDefaults[controlKey]}"
            name="${controlKey}"
          />
          <div class="inquiry-slider-scale" aria-hidden="true">
            <span>${minValue}${meta.unit}</span>
            <span>${maxValue}${meta.unit}</span>
          </div>
        </label>
      `;
    })
    .join('');
}

export function mountApp(root: HTMLElement): void {
  activeMountCleanup?.();
  activeMountCleanup = null;

  let state = createInitialState();

  root.innerHTML = `
    <div class="app-shell">
      <header class="masthead">
        <p class="eyebrow">Volcano Home Lab</p>
        <h1>火山喷发的成因及作用</h1>
        <p class="masthead-summary">
          观察整山剖面，调三项变量，解释喷发柱为什么会升高。
        </p>
      </header>

      <article class="eruption-stage-card" data-role="eruption-stage">
        <div class="experience-grid">
          <section class="stage-panel">
            <div class="stage-head">
              <div class="scene-copy" aria-live="polite" aria-atomic="true">
                <h2 data-role="state-name"></h2>
                <p class="scene-summary" data-role="state-summary"></p>
              </div>
              <div class="stage-badge" data-role="stage-badge"></div>
            </div>

            <div class="stage-viewport">
              <div
                class="cross-section-stage"
                data-role="cross-section-stage"
                aria-label="火山剖面动画场景"
              >
                <div class="stage-sky-glow" aria-hidden="true"></div>
                <div class="stage-loading" data-role="eruption-loading">火山剖面装载中</div>
                <div class="stage-label stage-label-vent" data-role="stage-label-vent">火山口</div>
                <div class="stage-label stage-label-conduit" data-role="stage-label-conduit">主通道</div>
                <div class="stage-label stage-label-chamber" data-role="stage-label-chamber">岩浆腔</div>
                <div class="stage-label stage-label-runoff" data-role="stage-label-runoff">坡面熔岩流</div>
                <div class="stage-ruler" aria-hidden="true">
                  <span>内部</span>
                  <span>地表</span>
                </div>
              </div>
            </div>

            <div class="stage-dock">
              <div class="dock-readouts">
                <dl class="signal-grid">
                  <div>
                    <dt>羽流</dt>
                    <dd data-role="metric-plume"></dd>
                  </div>
                  <div>
                    <dt>地表</dt>
                    <dd data-role="metric-surface"></dd>
                  </div>
                  <div>
                    <dt>震动</dt>
                    <dd data-role="metric-tremor"></dd>
                  </div>
                </dl>

                <div class="intensity-block">
                  <div class="intensity-meta">
                    <span>强度</span>
                    <strong data-role="intensity-value"></strong>
                  </div>
                  <div class="intensity-track">
                    <span class="intensity-fill" data-role="intensity-fill"></span>
                  </div>
                </div>
              </div>

              <div class="control-row stage-controls" role="group" aria-label="推荐情境">
                ${renderButtons(eruptionStates, 'data-eruption-button', eruptionButtonLabels)}
              </div>
              <button class="control-button stage-replay-button" type="button" data-role="replay-stage-button">
                <span>重播变化</span>
              </button>
              <p class="stage-assist" data-role="stage-assist">${defaultStageAssist}</p>
            </div>
          </section>

          <section class="inquiry-panel" data-role="inquiry-panel">
            <div class="study-head">
              <div class="inquiry-copy">
                <p class="eyebrow">回家自学</p>
                <h3>拖三条滑杆，完成 300 米挑战</h3>
                <p class="inquiry-question" data-role="inquiry-question">
                  先点左侧情境，再拖动滑杆，观察左侧火山内部怎样抬升、增压和喷出；需要时可点“重播变化”。
                </p>
              </div>

              <div class="study-steps" aria-label="操作步骤">
                <span class="step-chip">1 看剖面</span>
                <span class="step-chip">2 拖滑杆</span>
                <span class="step-chip">3 达成 300 米</span>
              </div>
            </div>

            <div class="study-grid">
              <div class="inquiry-controls">
                ${renderInquirySliders()}
              </div>

              <div class="inquiry-readout">
                <div class="inquiry-stat inquiry-plume">
                  <span>喷发柱高度</span>
                  <strong data-role="plume-height"></strong>
                </div>
                <div class="inquiry-stat">
                  <span>喷发形态</span>
                  <strong data-role="eruption-label"></strong>
                </div>
                <div class="inquiry-stat">
                  <span>关键变量</span>
                  <strong data-role="primary-driver"></strong>
                </div>
                <div class="inquiry-note">
                  <p class="inquiry-summary" data-role="inquiry-summary"></p>
                  <p class="inquiry-insight" data-role="ai-insight"></p>
                </div>

                <article class="task-card" data-role="task-card">
                  <span class="task-kicker">任务一</span>
                  <h4>300 米挑战</h4>
                  <p class="task-status" data-role="challenge-status"></p>
                </article>
              </div>
            </div>
          </section>
        </div>
      </article>
    </div>
  `;

  const eruptionStage = getRequiredElement<HTMLElement>(root, '[data-role="eruption-stage"]');
  const crossSectionStage = getRequiredElement<HTMLElement>(root, '[data-role="cross-section-stage"]');
  const eruptionLoading = getRequiredElement<HTMLElement>(root, '[data-role="eruption-loading"]');
  const stageBadge = getRequiredElement<HTMLElement>(root, '[data-role="stage-badge"]');
  const stateName = getRequiredElement<HTMLElement>(root, '[data-role="state-name"]');
  const stateSummary = getRequiredElement<HTMLElement>(root, '[data-role="state-summary"]');
  const intensityValue = getRequiredElement<HTMLElement>(root, '[data-role="intensity-value"]');
  const intensityFill = getRequiredElement<HTMLElement>(root, '[data-role="intensity-fill"]');
  const metricPlume = getRequiredElement<HTMLElement>(root, '[data-role="metric-plume"]');
  const metricSurface = getRequiredElement<HTMLElement>(root, '[data-role="metric-surface"]');
  const metricTremor = getRequiredElement<HTMLElement>(root, '[data-role="metric-tremor"]');
  const stageAssist = getRequiredElement<HTMLElement>(root, '[data-role="stage-assist"]');
  const plumeHeight = getRequiredElement<HTMLElement>(root, '[data-role="plume-height"]');
  const eruptionLabel = getRequiredElement<HTMLElement>(root, '[data-role="eruption-label"]');
  const primaryDriver = getRequiredElement<HTMLElement>(root, '[data-role="primary-driver"]');
  const inquirySummary = getRequiredElement<HTMLElement>(root, '[data-role="inquiry-summary"]');
  const aiInsight = getRequiredElement<HTMLElement>(root, '[data-role="ai-insight"]');
  const challengeStatus = getRequiredElement<HTMLElement>(root, '[data-role="challenge-status"]');
  const inquiryValueElements = Object.fromEntries(
    inquiryControlKeys.map((controlKey) => [
      controlKey,
      getRequiredElement<HTMLElement>(root, `[data-role="${controlKey}-value"]`),
    ]),
  ) as Record<InquiryControlKey, HTMLElement>;
  const inquiryInputs = Object.fromEntries(
    inquiryControlKeys.map((controlKey) => [
      controlKey,
      getRequiredElement<HTMLInputElement>(
        root,
        `[data-role="inquiry-slider"][name="${controlKey}"]`,
      ),
    ]),
  ) as Record<InquiryControlKey, HTMLInputElement>;
  const replayStageButton = getRequiredElement<HTMLButtonElement>(
    root,
    '[data-role="replay-stage-button"]',
  );
  const canScheduleRender =
    typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function';
  let stageFocus: InquiryControlKey | null = null;
  let renderFrame = 0;
  let pendingReplayStage = false;
  const initialInquiry = evaluateInquiry(state);
  const stageRuntime = createCrossSectionStage(crossSectionStage, {
    eruptionState: state.eruptionState,
    visual: resolveStageVisual(state, initialInquiry),
    focus: stageFocus,
  });

  let cleanup = (): void => undefined;
  const handleClick = (event: MouseEvent): void => {
    const target = event.target;

    if (!(target instanceof Element)) {
      return;
    }

    const button = target.closest<HTMLButtonElement>('[data-eruption-button]');
    const replayButton = target.closest<HTMLButtonElement>('[data-role="replay-stage-button"]');

    if (replayButton && root.contains(replayButton)) {
      stageRuntime.replay();
      return;
    }

    if (!button || !root.contains(button) || !isEruptionState(button.dataset.eruptionButton)) {
      return;
    }

    state = setEruptionState(state, button.dataset.eruptionButton);
    stageFocus = null;
    queueRender({ replayStage: true });
  };

  const handleInput = (event: Event): void => {
    const target = event.target;

    if (!(target instanceof HTMLInputElement) || !isInquiryControlKey(target.name)) {
      return;
    }

    state = setInquiryControlLevel(state, target.name, Number(target.value));
    stageFocus = target.name;
    queueRender();
  };

  const handleBeforeUnload = (): void => {
    cleanup();
  };

  const render = ({ replayStage = false }: { replayStage?: boolean } = {}): void => {
    const inquiryOutcome = evaluateInquiry(state);
    const currentScene = eruptionScenes[state.eruptionState];
    const stageIntensity = Math.min(96, Math.max(18, inquiryOutcome.pressureIndex));
    const primaryDriverLabel = inquiryControlMeta[inquiryOutcome.primaryDriver].label;
    const stageState = state.eruptionState;
    const stageIntensityWidth = `${stageIntensity}%`;
    const plumeText = `${currentScene.plume} · ${inquiryOutcome.plumeHeightMeters} 米`;
    const surfaceText = `${currentScene.surface} · ${inquiryOutcome.eruptionLabel}`;
    const tremorText = `${currentScene.tremor} · 压力指数 ${inquiryOutcome.pressureIndex}`;
    const plumeHeightText = `${inquiryOutcome.plumeHeightMeters} 米`;
    const insightText = `AI提示：最强驱动是${primaryDriverLabel}，优先调它最容易抬高喷发柱。`;
    const stageAssistText = stageFocus ? stageAssistByFocus[stageFocus] : defaultStageAssist;
    const challengeText = inquiryOutcome.challengeMatchesPlume300
      ? '已达成：喷发柱稳定在 300 米。'
      : `目标 300 米：当前 ${inquiryOutcome.plumeHeightMeters} 米，差 ${Math.abs(
          300 - inquiryOutcome.plumeHeightMeters,
        )} 米。`;

    updateDataAttribute(eruptionStage, 'eruptionState', stageState);
    updateDataAttribute(crossSectionStage, 'eruptionState', stageState);

    updateText(stateName, currentScene.name);
    updateText(stateSummary, `${currentScene.summary} 当前喷发柱约 ${inquiryOutcome.plumeHeightMeters} 米。`);
    updateText(stageBadge, currentScene.badge);
    updateText(eruptionLoading, `剖面场景：${currentScene.name}`);
    updateText(intensityValue, stageIntensityWidth);
    updateWidth(intensityFill, stageIntensityWidth);
    updateText(metricPlume, plumeText);
    updateText(metricSurface, surfaceText);
    updateText(metricTremor, tremorText);

    updateText(plumeHeight, plumeHeightText);
    updateText(eruptionLabel, inquiryOutcome.eruptionLabel);
    updateText(primaryDriver, primaryDriverLabel);
    updateText(inquirySummary, inquiryOutcome.summary);
    updateText(aiInsight, insightText);
    updateText(stageAssist, stageAssistText);
    updateText(challengeStatus, challengeText);

    inquiryControlKeys.forEach((controlKey) => {
      const nextLevel = String(state[controlKey]);
      const formattedValue = formatInquiryValue(controlKey, state[controlKey]);

      updateText(inquiryValueElements[controlKey], formattedValue);

      if (inquiryInputs[controlKey].value !== nextLevel) {
        inquiryInputs[controlKey].value = nextLevel;
      }
    });

    updatePressedState(root, '[data-eruption-button]', 'data-eruption-button', stageState);
    replayStageButton.setAttribute('aria-label', `重播${currentScene.name}剖面变化`);
    stageRuntime.update({
      eruptionState: stageState,
      visual: resolveStageVisual(state, inquiryOutcome),
      focus: stageFocus,
    });

    if (replayStage) {
      stageRuntime.replay();
    }
  };

  const queueRender = ({ replayStage = false }: { replayStage?: boolean } = {}): void => {
    pendingReplayStage = pendingReplayStage || replayStage;

    if (!canScheduleRender) {
      const shouldReplayStage = pendingReplayStage;
      pendingReplayStage = false;
      render({ replayStage: shouldReplayStage });
      return;
    }

    if (renderFrame !== 0) {
      return;
    }

    renderFrame = window.requestAnimationFrame(() => {
      renderFrame = 0;
      const shouldReplayStage = pendingReplayStage;
      pendingReplayStage = false;
      render({ replayStage: shouldReplayStage });
    });
  };

  cleanup = (): void => {
    root.removeEventListener('click', handleClick);
    root.removeEventListener('input', handleInput);
    window.removeEventListener('beforeunload', handleBeforeUnload);

    if (renderFrame !== 0 && typeof window.cancelAnimationFrame === 'function') {
      window.cancelAnimationFrame(renderFrame);
      renderFrame = 0;
    }

    stageRuntime.dispose();

    if (activeMountCleanup === cleanup) {
      activeMountCleanup = null;
    }
  };

  activeMountCleanup = cleanup;
  root.addEventListener('click', handleClick);
  root.addEventListener('input', handleInput);
  window.addEventListener('beforeunload', handleBeforeUnload);

  render();
}
