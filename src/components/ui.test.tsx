import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { clearanceText, StatusBadge } from './ui';

describe('StatusBadge', () => {
  it('says Waiting for data instead of Invalid input while path data loads', () => {
    expect(renderToStaticMarkup(<StatusBadge status="Invalid input" pending />)).toContain('>Waiting for data<');
    expect(renderToStaticMarkup(<StatusBadge status="Invalid input" />)).toContain('>Invalid input<');
    expect(renderToStaticMarkup(<StatusBadge status="Acceptable link" pending />)).toContain('>Acceptable link<');
  });
});

describe('clearance text', () => {
  it('shows words, not internal codes', () => {
    expect(clearanceText('los')).toBe('Clear line of sight');
    expect(clearanceText('fresnel')).toBe('Under 60% Fresnel clearance');
    expect(clearanceText('obstructed')).toBe('Line of sight blocked');
    expect(clearanceText('unknown')).toBe('Clearance unknown');
    expect(clearanceText('unknown', true)).toBe('Free-space model (clearance not checked)');
  });
});
