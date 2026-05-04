import { describe, expect, it } from 'vitest';
import { eruptionStates, type VolcanoUIState } from './model';
import { createInitialState, setEruptionState, setInquiryControlLevel } from './state';

describe('volcano state', () => {
  it('creates the initial defaults', () => {
    expect(createInitialState()).toEqual({
      chamberDepthLevel: 3,
      waterContentLevel: 3,
      crustThicknessLevel: 3,
      eruptionState: 'rising',
    });
  });

  it('updates eruption state immutably through presets', () => {
    const state: VolcanoUIState = {
      chamberDepthLevel: 3,
      waterContentLevel: 3,
      crustThicknessLevel: 3,
      eruptionState: eruptionStates[1],
    };

    const next = setEruptionState(state, eruptionStates[3]);

    expect(next.eruptionState).toBe(eruptionStates[3]);
    expect(next.waterContentLevel).toBe(5);
    expect(next.crustThicknessLevel).toBe(4);
    expect(next).not.toBe(state);
  });

  it('recomputes eruption state when a single inquiry variable changes', () => {
    const next = setInquiryControlLevel(createInitialState(), 'waterContentLevel', 5);

    expect(next.waterContentLevel).toBe(5);
    expect(next.eruptionState).toBe('overflow');
  });
});
