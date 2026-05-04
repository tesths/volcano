import { evaluateInquiry, inquiryDefaults, inquiryPresets } from './inquiry';
import type { EruptionState, InquiryControlKey, VolcanoUIState } from './model';

export function createInitialState(): VolcanoUIState {
  const outcome = evaluateInquiry(inquiryDefaults);

  return {
    ...inquiryDefaults,
    eruptionState: outcome.eruptionState,
  };
}

export function setEruptionState(state: VolcanoUIState, eruptionState: EruptionState): VolcanoUIState {
  const preset = inquiryPresets[eruptionState];

  return {
    ...state,
    ...preset,
    eruptionState: evaluateInquiry(preset).eruptionState,
  };
}

export function setInquiryControlLevel(
  state: VolcanoUIState,
  controlKey: InquiryControlKey,
  level: number,
): VolcanoUIState {
  const nextState = {
    ...state,
    [controlKey]: level,
  };

  return {
    ...nextState,
    eruptionState: evaluateInquiry(nextState).eruptionState,
  };
}
