import React, { useEffect, useRef, useState } from 'react';

interface StudyAtmosphereBackgroundProps {
  className: string;
  src?: string;
  overlayClassName?: string;
  theme?: 'dark' | 'light';
}

export const StudyAtmosphereBackground: React.FC<StudyAtmosphereBackgroundProps> = ({
  className,
  src = '/assets/study-workspace-rain.mp4',
  overlayClassName = 'bg-slate-950/65',
  theme = 'dark'
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const startMutedPlayback = () => {
      video.muted = true;
      video.loop = true;
      const result = video.play();
      if (result && typeof result.catch === 'function') result.catch(() => undefined);
    };
    const replayAtEnd = () => {
      video.currentTime = 0;
      const result = video.play();
      if (result && typeof result.catch === 'function') result.catch(() => undefined);
    };
    const retryPlayback = () => {
      video.muted = true;
      video.loop = true;
      const result = video.play();
      if (result && typeof result.catch === 'function') result.catch(() => undefined);
    };
    const resumeOnUserGesture = () => retryPlayback();
    video.addEventListener('loadeddata', startMutedPlayback, { once: true });
    video.addEventListener('canplay', retryPlayback);
    video.addEventListener('ended', replayAtEnd);
    document.addEventListener('visibilitychange', retryPlayback);
    document.addEventListener('pointerdown', resumeOnUserGesture, { passive: true });
    window.addEventListener('pageshow', retryPlayback);
    window.addEventListener('nexora:resume-wallpaper', retryPlayback);
    video.load();
    if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) startMutedPlayback();
    return () => {
      video.removeEventListener('loadeddata', startMutedPlayback);
      video.removeEventListener('canplay', retryPlayback);
      video.removeEventListener('ended', replayAtEnd);
      document.removeEventListener('visibilitychange', retryPlayback);
      document.removeEventListener('pointerdown', resumeOnUserGesture);
      window.removeEventListener('pageshow', retryPlayback);
      window.removeEventListener('nexora:resume-wallpaper', retryPlayback);
    };
  }, [src]);

  return (
    <div aria-hidden="true" className={`nexora-wallpaper pointer-events-none z-0 overflow-hidden ${theme === 'light' ? 'nexora-wallpaper-light' : 'nexora-wallpaper-dark'} ${className}`}>
      <video
        ref={videoRef}
        autoPlay
        loop
        muted
        playsInline
        preload="auto"
        className="absolute inset-0 h-full w-full object-cover object-center"
      >
        <source src={src} type="video/mp4" />
      </video>
      <div className={`absolute inset-0 ${overlayClassName}`} />
    </div>
  );
};
