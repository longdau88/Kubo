import React from 'react';

interface KuboLogoProps {
  className?: string;
}

/**
 * Isometric Cube-K Brand Mark for Kubo
 */
export const KuboLogo: React.FC<KuboLogoProps> = ({ className = 'w-8 h-8' }) => (
  <svg
    viewBox="0 0 40 40"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-label="Kubo Logo"
  >
    {/* Top face */}
    <path
      d="M20 4L35 12.5L20 21L5 12.5L20 4Z"
      fill="#3B82F6"
    />
    {/* Left face */}
    <path
      d="M5 12.5L20 21V37L5 28.5V12.5Z"
      fill="#1D4ED8"
    />
    {/* Right face */}
    <path
      d="M35 12.5L20 21V37L35 28.5V12.5Z"
      fill="#1E3A8A"
    />
    {/* Stylized K architectural cut lines */}
    <path
      d="M12.5 16.8V28.2M12.5 22.8L20 18.5M20 21L29 15.8M24.2 18.6L30.5 26.8"
      stroke="#F8FAFC"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);
