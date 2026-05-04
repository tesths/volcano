import type {
  EruptionStageVisual,
  EruptionState,
  InquiryControlKey,
  InquiryControls,
} from './model';
import { inquiryControlKeys } from './model';

export const inquiryDefaults: InquiryControls = {
  chamberDepthLevel: 3,
  waterContentLevel: 3,
  crustThicknessLevel: 3,
};

type InquiryLevel = 1 | 2 | 3 | 4 | 5;

interface InquiryControlMeta {
  label: string;
  unit: string;
  values: readonly number[];
  descriptors: readonly string[];
  driverLabel: string;
}

export interface InquiryOutcome {
  eruptionState: EruptionState;
  eruptionLabel: string;
  plumeHeightMeters: number;
  chamberDepthKm: number;
  waterContentPercent: number;
  crustThicknessKm: number;
  viscosityLabel: string;
  gasLabel: string;
  summary: string;
  insight: string;
  pressureIndex: number;
  challengeMatchesPlume300: boolean;
  primaryDriver: InquiryControlKey;
}

export const inquiryControlMeta: Record<InquiryControlKey, InquiryControlMeta> = {
  chamberDepthLevel: {
    label: '岩浆房深度',
    unit: 'km',
    values: [2.5, 4, 5.5, 7, 8.5],
    descriptors: ['浅', '较浅', '中等', '较深', '很深'],
    driverLabel: '浅部岩浆房',
  },
  waterContentLevel: {
    label: '岩浆含水量',
    unit: '%',
    values: [1, 3, 5, 7, 9],
    descriptors: ['偏低', '较低', '中等', '较高', '很高'],
    driverLabel: '挥发分与气体',
  },
  crustThicknessLevel: {
    label: '地壳厚度',
    unit: 'km',
    values: [18, 24, 30, 36, 42],
    descriptors: ['薄', '较薄', '中等', '较厚', '很厚'],
    driverLabel: '封盖效应',
  },
};

export const inquiryPresets: Record<EruptionState, InquiryControls> = {
  dormant: {
    chamberDepthLevel: 5,
    waterContentLevel: 1,
    crustThicknessLevel: 1,
  },
  rising: {
    chamberDepthLevel: 3,
    waterContentLevel: 3,
    crustThicknessLevel: 3,
  },
  overflow: {
    chamberDepthLevel: 2,
    waterContentLevel: 4,
    crustThicknessLevel: 3,
  },
  explosive: {
    chamberDepthLevel: 1,
    waterContentLevel: 5,
    crustThicknessLevel: 4,
  },
};

function clampLevel(level: number): InquiryLevel {
  const roundedLevel = Math.round(level);

  return Math.min(5, Math.max(1, roundedLevel)) as InquiryLevel;
}

function resolvePhysicalValue(controlKey: InquiryControlKey, level: number): number {
  const meta = inquiryControlMeta[controlKey];
  const clampedLevel = clampLevel(level);

  return meta.values[clampedLevel - 1];
}

function getPrimaryDriver(controls: InquiryControls): InquiryControlKey {
  const contributions: Record<InquiryControlKey, number> = {
    chamberDepthLevel: (6 - clampLevel(controls.chamberDepthLevel)) * 15,
    waterContentLevel: clampLevel(controls.waterContentLevel) * 35,
    crustThicknessLevel: clampLevel(controls.crustThicknessLevel) * 20,
  };

  return inquiryControlKeys.reduce((bestKey, candidateKey) =>
    contributions[candidateKey] > contributions[bestKey] ? candidateKey : bestKey,
  );
}

function resolveEruptionState(plumeHeightMeters: number, pressureIndex: number): EruptionState {
  if (plumeHeightMeters < 120 && pressureIndex < 38) {
    return 'dormant';
  }

  if (plumeHeightMeters < 200) {
    return 'rising';
  }

  if (plumeHeightMeters < 260) {
    return 'overflow';
  }

  return 'explosive';
}

function resolveEruptionLabel(eruptionState: EruptionState): string {
  switch (eruptionState) {
    case 'dormant':
      return '蓄压安静期';
    case 'rising':
      return '蒸汽上涌期';
    case 'overflow':
      return '熔岩溢流期';
    case 'explosive':
      return '爆炸喷发期';
  }
}

function resolveViscosityLabel(waterContentLevel: number, crustThicknessLevel: number): string {
  const viscosityScore = (6 - clampLevel(waterContentLevel)) * 0.7 + clampLevel(crustThicknessLevel) * 0.5;

  if (viscosityScore < 3.4) {
    return '偏低，流动性较强';
  }

  if (viscosityScore < 4.8) {
    return '中等，容易蓄压';
  }

  return '偏高，容易憋压爆发';
}

function resolveGasLabel(waterContentLevel: number, crustThicknessLevel: number): string {
  const gasScore = clampLevel(waterContentLevel) * 0.72 + clampLevel(crustThicknessLevel) * 0.28;

  if (gasScore < 2.8) {
    return '气体少，释放较快';
  }

  if (gasScore < 4.3) {
    return '气体中等，开始聚集';
  }

  return '气体丰富，容易快速膨胀';
}

function resolveSummary(eruptionState: EruptionState, plumeHeightMeters: number): string {
  switch (eruptionState) {
    case 'dormant':
      return `喷发柱仅约 ${plumeHeightMeters} 米，通道更像在缓慢回温。`;
    case 'rising':
      return `喷发柱抬升到 ${plumeHeightMeters} 米，岩浆正持续上涌并释放蒸汽。`;
    case 'overflow':
      return `喷发柱约 ${plumeHeightMeters} 米，坡面已经具备熔岩外流条件。`;
    case 'explosive':
      return `喷发柱达到 ${plumeHeightMeters} 米，封盖与挥发分共同推高了爆发性。`;
  }
}

export function formatInquiryValue(controlKey: InquiryControlKey, level: number): string {
  const meta = inquiryControlMeta[controlKey];
  const clampedLevel = clampLevel(level);
  const descriptor = meta.descriptors[clampedLevel - 1];
  const value = resolvePhysicalValue(controlKey, clampedLevel);

  return `${value}${meta.unit} · ${descriptor}`;
}

function normalizeLevel(level: number): number {
  return (clampLevel(level) - 1) / 4;
}

function clampRatio(value: number): number {
  return Math.min(1, Math.max(0, value));
}

export function evaluateInquiry(controls: InquiryControls): InquiryOutcome {
  const chamberDepthLevel = clampLevel(controls.chamberDepthLevel);
  const waterContentLevel = clampLevel(controls.waterContentLevel);
  const crustThicknessLevel = clampLevel(controls.crustThicknessLevel);
  const plumeHeightMeters =
    60 + waterContentLevel * 35 + crustThicknessLevel * 20 - chamberDepthLevel * 15;
  const pressureIndex = Math.round(
    (waterContentLevel * 35 + crustThicknessLevel * 24 + (6 - chamberDepthLevel) * 18) / 3,
  );
  const eruptionState = resolveEruptionState(plumeHeightMeters, pressureIndex);
  const primaryDriver = getPrimaryDriver({
    chamberDepthLevel,
    waterContentLevel,
    crustThicknessLevel,
  });
  const primaryDriverLabel = inquiryControlMeta[primaryDriver].driverLabel;

  return {
    eruptionState,
    eruptionLabel: resolveEruptionLabel(eruptionState),
    plumeHeightMeters,
    chamberDepthKm: resolvePhysicalValue('chamberDepthLevel', chamberDepthLevel),
    waterContentPercent: resolvePhysicalValue('waterContentLevel', waterContentLevel),
    crustThicknessKm: resolvePhysicalValue('crustThicknessLevel', crustThicknessLevel),
    viscosityLabel: resolveViscosityLabel(waterContentLevel, crustThicknessLevel),
    gasLabel: resolveGasLabel(waterContentLevel, crustThicknessLevel),
    summary: resolveSummary(eruptionState, plumeHeightMeters),
    insight: `AI判断：当前最强驱动是${primaryDriverLabel}，如果想继续抬高喷发柱，优先调整它。`,
    pressureIndex,
    challengeMatchesPlume300: plumeHeightMeters === 300,
    primaryDriver,
  };
}

export function resolveStageVisual(
  controls: InquiryControls,
  inquiryOutcome = evaluateInquiry(controls),
): EruptionStageVisual {
  const chamberLift = 1 - normalizeLevel(controls.chamberDepthLevel);
  const waterDrive = normalizeLevel(controls.waterContentLevel);
  const crustSeal = normalizeLevel(controls.crustThicknessLevel);
  const plumeProgress = clampRatio((inquiryOutcome.plumeHeightMeters - 40) / 260);
  const pressureProgress = clampRatio((inquiryOutcome.pressureIndex - 25) / 103);

  return {
    chamber: clampRatio(0.14 + chamberLift * 0.44 + pressureProgress * 0.2 + crustSeal * 0.12),
    conduit: clampRatio(0.08 + plumeProgress * 0.52 + chamberLift * 0.12 + waterDrive * 0.16),
    plume: clampRatio(0.02 + plumeProgress * 0.84 + waterDrive * 0.1),
    runoff: clampRatio(Math.max(0, plumeProgress - 0.62) * 2.4 + chamberLift * 0.06),
    ejecta: clampRatio(Math.max(0, pressureProgress - 0.38) * 1.2 + waterDrive * 0.12),
    pressure: clampRatio(0.04 + pressureProgress * 0.82 + crustSeal * 0.14),
  };
}
