import React from 'react';

interface EduTechLogoMarkProps {
  className?: string;
}

export const EduTechLogoMark: React.FC<EduTechLogoMarkProps> = ({ className = 'w-7 h-7' }) => (
  <svg
    viewBox="0 0 64 64"
    fill="none"
    aria-hidden="true"
    className={className}
  >
    <rect width="64" height="64" rx="14" fill="#0F2D52" />
    <rect x="3" y="3" width="58" height="58" rx="11.5" stroke="#1E4B85" strokeWidth="1.5" />
    <path
      d="M16 47V28C16 20.268 23.163 14 32 14C40.837 14 48 20.268 48 28V47"
      stroke="#0D9488"
      strokeWidth="3.5"
      strokeLinecap="round"
    />
    <path
      d="M19 32.5C23.5 30.2 28.2 30.8 32 33.6C35.8 30.8 40.5 30.2 45 32.5V46C40.5 43.9 35.8 44.3 32 47C28.2 44.3 23.5 43.9 19 46V32.5Z"
      fill="#FFFFFF"
    />
    <path d="M32 33.6V47" stroke="#0F2D52" strokeWidth="2" strokeLinecap="round" />
    <path d="M32 19L36.2 24.2L32 29.4L27.8 24.2L32 19Z" fill="#EAB308" />
  </svg>
);
