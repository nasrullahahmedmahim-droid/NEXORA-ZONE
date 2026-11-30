import React from 'react';

interface StudyAtmosphereBackgroundProps {
  className: string;
  src?: string;
  overlayClassName?: string;
}

export const StudyAtmosphereBackground: React.FC<StudyAtmosphereBackgroundProps> = ({
  className,
  src = '/assets/study-workspace-rain.mp4',
  overlayClassName = 'bg-slate-950/65'
}) => (
  <div aria-hidden="true" className={`pointer-events-none z-0 overflow-hidden ${className}`}>
    <video
      autoPlay
      loop
      muted
      playsInline
      preload="metadata"
      poster="/assets/aistudio/image_c5c5aad0.png"
      className="absolute inset-0 h-full w-full object-cover object-center"
    >
      <source src={src} type="video/mp4" />
    </video>
    <div className={`absolute inset-0 ${overlayClassName}`} />
  </div>
);
