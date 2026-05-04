import { describe, expect, it } from 'vitest';
import { evaluateInquiry, inquiryDefaults, resolveStageVisual } from './inquiry';

describe('evaluateInquiry', () => {
  it('maps the default inquiry setup to a gentle rising stage', () => {
    const outcome = evaluateInquiry(inquiryDefaults);

    expect(outcome.eruptionState).toBe('rising');
    expect(outcome.plumeHeightMeters).toBe(180);
    expect(outcome.eruptionLabel).toContain('蒸汽');
  });

  it('finds an explosive 300 meter plume for the challenge combination', () => {
    const outcome = evaluateInquiry({
      chamberDepthLevel: 1,
      waterContentLevel: 5,
      crustThicknessLevel: 4,
    });

    expect(outcome.plumeHeightMeters).toBe(300);
    expect(outcome.eruptionState).toBe('explosive');
    expect(outcome.challengeMatchesPlume300).toBe(true);
    expect(outcome.primaryDriver).toBe('waterContentLevel');
  });

  it('maps slider combinations to continuous stage visuals', () => {
    const dormantVisual = resolveStageVisual({
      chamberDepthLevel: 5,
      waterContentLevel: 1,
      crustThicknessLevel: 1,
    });
    const explosiveVisual = resolveStageVisual({
      chamberDepthLevel: 1,
      waterContentLevel: 5,
      crustThicknessLevel: 4,
    });

    expect(explosiveVisual.chamber).toBeGreaterThan(dormantVisual.chamber);
    expect(explosiveVisual.plume).toBeGreaterThan(dormantVisual.plume);
    expect(explosiveVisual.runoff).toBeGreaterThan(dormantVisual.runoff);
    expect(explosiveVisual.pressure).toBeGreaterThan(dormantVisual.pressure);
  });
});
