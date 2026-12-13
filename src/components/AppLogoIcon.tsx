import React from 'react';

interface AppLogoIconProps {
  className?: string;
}

export const AppLogoIcon: React.FC<AppLogoIconProps> = ({ className = 'w-7 h-7' }) => (
  <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
    <rect width="64" height="64" rx="14" fill="#007F85" stroke="rgba(255,255,255,0.28)" strokeWidth="2" />
    <g stroke="#FFFFFF" strokeWidth="2.6" strokeLinecap="round" opacity="0.92">
      <line x1="25" y1="11" x2="25" y2="17" />
      <line x1="39" y1="11" x2="39" y2="17" />
      <line x1="25" y1="47" x2="25" y2="53" />
      <line x1="39" y1="47" x2="39" y2="53" />
      <line x1="11" y1="25" x2="17" y2="25" />
      <line x1="11" y1="39" x2="17" y2="39" />
      <line x1="47" y1="25" x2="53" y2="25" />
      <line x1="47" y1="39" x2="53" y2="39" />
    </g>
    <rect x="17" y="17" width="30" height="30" rx="6" fill="#00979D" stroke="#FFFFFF" strokeWidth="2.8" />
    <path d="M24 32 H32 V24 H40" stroke="#FFFFFF" strokeWidth="2.8" strokeLinecap="square" strokeLinejoin="miter" />
    <circle cx="32" cy="32" r="3.4" fill="#E47128" stroke="#FFFFFF" strokeWidth="1.5" />
  </svg>
);
