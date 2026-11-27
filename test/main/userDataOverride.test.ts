import { describe, expect, it, vi } from 'vitest';
import { applyUserDataOverride } from '../../src/main/userDataOverride';

describe('applyUserDataOverride', () => {
  it('sets userData from SPEC_VAULT_USER_DATA', () => {
    const setPath = vi.fn();
    const result = applyUserDataOverride(
      { setPath },
      { SPEC_VAULT_USER_DATA: '/tmp/x' },
    );
    expect(setPath).toHaveBeenCalledWith('userData', '/tmp/x');
    expect(result).toBe('/tmp/x');
  });

  it('does nothing without the variable', () => {
    const setPath = vi.fn();
    expect(applyUserDataOverride({ setPath }, {})).toBeNull();
    expect(setPath).not.toHaveBeenCalled();
  });
});
