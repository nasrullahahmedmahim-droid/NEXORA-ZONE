import React, { useEffect, useRef, useState } from 'react';

interface StudyAtmosphereBackgroundProps {
  className: string;
  src?: string;
  alternateSrc?: string;
  overlayClassName?: string;
  theme?: 'dark' | 'light';
}

export const StudyAtmosphereBackground: React.FC<StudyAtmosphereBackgroundProps> = ({
  className,
  src = '/assets/study-workspace-rain.mp4',
  alternateSrc,
  overlayClassName = 'bg-slate-950/65',
  theme = 'dark'
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const alternateVideoRef = useRef<HTMLVideoElement>(null);
  const themeRef = useRef(theme);
  themeRef.current = theme;
  useEffect(() => {
    if (!alternateSrc) return;
    const activeVideo = theme === 'light' ? alternateVideoRef.current : videoRef.current;
    const inactiveVideo = theme === 'light' ? videoRef.current : alternateVideoRef.current;
    inactiveVideo?.pause();
    if (activeVideo) {
      activeVideo.muted = true;
      activeVideo.loop = true;
      const result = activeVideo.play();
      if (result && typeof result.catch === 'function') result.catch(() => undefined);
    }
  }, [theme, alternateSrc]);
  useEffect(() => {
    const videos = [videoRef.current, alternateVideoRef.current].filter((video): video is HTMLVideoElement => Boolean(video));
    if (!videos.length) return;
    const activeVideos = () => alternateSrc
      ? [themeRef.current === 'light' ? alternateVideoRef.current : videoRef.current].filter((video): video is HTMLVideoElement => Boolean(video))
      : videos;
    const startMutedPlayback = () => {
      activeVideos().forEach(video => {
        video.muted = true;
        video.loop = true;
        const result = video.play();
        if (result && typeof result.catch === 'function') result.catch(() => undefined);
      });
    };
    const replayAtEnd = () => {
      activeVideos().forEach(video => {
        video.currentTime = 0;
        const result = video.play();
        if (result && typeof result.catch === 'function') result.catch(() => undefined);
      });
    };
    const retryPlayback = () => {
      startMutedPlayback();
    };
    const resumeOnUserGesture = () => retryPlayback();
    videos.forEach(video => {
      video.addEventListener('loadeddata', startMutedPlayback, { once: true });
      video.addEventListener('canplay', retryPlayback);
      video.addEventListener('ended', replayAtEnd);
    });
    document.addEventListener('visibilitychange', retryPlayback);
    document.addEventListener('pointerdown', resumeOnUserGesture, { passive: true });
    window.addEventListener('pageshow', retryPlayback);
    window.addEventListener('nexora:resume-wallpaper', retryPlayback);
    videos.forEach(video => video.load());
    if (videos.some(video => video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA)) startMutedPlayback();
    return () => {
      videos.forEach(video => {
        video.removeEventListener('loadeddata', startMutedPlayback);
        video.removeEventListener('canplay', retryPlayback);
        video.removeEventListener('ended', replayAtEnd);
      });
      document.removeEventListener('visibilitychange', retryPlayback);
      document.removeEventListener('pointerdown', resumeOnUserGesture);
      window.removeEventListener('pageshow', retryPlayback);
      window.removeEventListener('nexora:resume-wallpaper', retryPlayback);
    };
  }, [src, alternateSrc]);

  return (
    <div aria-hidden="true" className={`nexora-wallpaper pointer-events-none z-0 overflow-hidden ${theme === 'light' ? 'nexora-wallpaper-light' : 'nexora-wallpaper-dark'} ${className}`}>
      <video
        ref={videoRef}
        autoPlay
        loop
        muted
        playsInline
        preload="auto"
        className={`wallpaper-video absolute inset-0 h-full w-full object-cover object-center ${alternateSrc && theme === 'light' ? 'wallpaper-video-inactive' : ''}`}
      >
        <source src={src} type="video/mp4" />
      </video>
      {alternateSrc && <video
        ref={alternateVideoRef}
        autoPlay
        loop
        muted
        playsInline
        preload="auto"
        className={`wallpaper-video absolute inset-0 h-full w-full object-cover object-center ${theme === 'light' ? '' : 'wallpaper-video-inactive'}`}
      >
        <source src={alternateSrc} type="video/mp4" />
      </video>}
      <div className={`absolute inset-0 ${overlayClassName}`} />
    </div>
  );
};
