'use client';

import React from 'react';
import '@/styles/loading.css';

export interface NeubenchSpinnerProps {
  size?: number;
  className?: string;
  strokeWidth?: number;
  label?: string;
}

/**
 * Universal NeuBench Branching Signal Spinner.
 *
 * Uses the same 3-color branching signal-flow emblem as RouteSignalLoading
 * (Signal Cyan #22E6FF, Marker Yellow #F5D300, Molten Orange #FF6A1A) so every
 * loading state across the application shares one uniform loader.
 */
export function NeubenchSpinner({
  size = 24,
  className = '',
  label,
}: NeubenchSpinnerProps) {
  const height = size;
  const width = Math.round(size * 1.72);
  return (
    <span
      className={`neubench-spinner-wrap ${className}`.trim()}
      role="status"
      aria-label={label || 'Loading'}
      style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: '#FF6A1A' }}
    >
      <svg
        className="neubench-spinner-branch-svg"
        width={width}
        height={height}
        viewBox="0 0 240 140"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        focusable="false"
        aria-hidden="true"
      >
        <path className="route-signal-loading__track" d="M12 28 H50 C88 28 80 70 116 70" />
        <path className="route-signal-loading__track" d="M12 70 H116" />
        <path className="route-signal-loading__track" d="M12 112 H50 C88 112 80 70 116 70" />
        <path className="route-signal-loading__track" d="M160 70 H228" />
        <path className="route-signal-loading__flow route-signal-loading__flow--cyan" d="M12 28 H50 C88 28 80 70 116 70" />
        <path className="route-signal-loading__flow route-signal-loading__flow--yellow" d="M12 70 H116" />
        <path className="route-signal-loading__flow route-signal-loading__flow--orange" d="M12 112 H50 C88 112 80 70 116 70" />
        <path className="route-signal-loading__flow route-signal-loading__flow--route" d="M160 70 H228" />
        <circle className="route-signal-loading__core" cx="138" cy="70" r="22" />
        <rect className="route-signal-loading__bar route-signal-loading__bar--cyan" x="126" y="60" width="24" height="4" rx="2" />
        <rect className="route-signal-loading__bar route-signal-loading__bar--yellow" x="126" y="68" width="24" height="4" rx="2" />
        <rect className="route-signal-loading__bar route-signal-loading__bar--orange" x="126" y="76" width="24" height="4" rx="2" />
      </svg>
      {label && <span className="sr-only">{label}</span>}
    </span>
  );
}

export interface NeubenchLoadingLogoProps {
  size?: number;
  label?: string;
  variant?: 'fullscreen' | 'panel' | 'inline';
  className?: string;
}

export function NeubenchLoadingLogo({
  size = 48,
  label = 'Loading…',
  variant = 'panel',
  className = '',
}: NeubenchLoadingLogoProps) {
  return (
    <div
      className={`neubench-loading-container neubench-loading-${variant} ${className}`.trim()}
      role="status"
      aria-live="polite"
      aria-label={label}
    >
      <NeubenchSpinner size={size} strokeWidth={4.5} />
      {label && <p className="neubench-loading-label">{label}</p>}
    </div>
  );
}

export function LoadingSpinner({
  label = 'Loading…',
  variant = 'panel',
  size = 32,
}: {
  label?: string;
  variant?: 'panel' | 'inline';
  size?: number;
}) {
  if (variant === 'inline') {
    return (
      <span className="neubench-inline-loader" style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
        <NeubenchSpinner size={size} strokeWidth={4.5} />
        {label && <span className="neubench-inline-loader-text">{label}</span>}
      </span>
    );
  }
  return <NeubenchLoadingLogo size={size} label={label} variant={variant} />;
}

export default NeubenchSpinner;
