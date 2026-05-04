export const eruptionStates = ['dormant', 'rising', 'overflow', 'explosive'] as const;
export const inquiryControlKeys = [
  'chamberDepthLevel',
  'waterContentLevel',
  'crustThicknessLevel',
] as const;

export type EruptionState = (typeof eruptionStates)[number];
export type InquiryControlKey = (typeof inquiryControlKeys)[number];

export interface InquiryControls {
  chamberDepthLevel: number;
  waterContentLevel: number;
  crustThicknessLevel: number;
}

export interface EruptionStageVisual {
  chamber: number;
  conduit: number;
  plume: number;
  runoff: number;
  ejecta: number;
  pressure: number;
}

export interface VolcanoUIState extends InquiryControls {
  eruptionState: EruptionState;
}
