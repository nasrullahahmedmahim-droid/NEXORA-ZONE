import React, { useEffect, useRef, useState } from 'react';
import { Camera, CameraOff, Mic, MicOff } from 'lucide-react';

type BlendShape = { categoryName: string; score: number };
type Landmark = { x: number; y: number };
type VisionModule = { FilesetResolver: { forVisionTasks: (url: string) => Promise<unknown> }; FaceLandmarker: { createFromOptions: (wasm: unknown, options: Record<string, unknown>) => Promise<{ detectForVideo: (video: HTMLVideoElement, timestamp: number) => { faceBlendshapes?: Array<{ categories: BlendShape[] }>; faceLandmarks?: Array<Landmark[]> }; close: () => void }> } };
const importRemote = (url: string) => (new Function('url', 'return import(url)') as (url: string) => Promise<VisionModule>)(url);

/** Explicitly enabled, local-only face/eye and ambient sound signals. */
export const FaceFocusMonitor: React.FC<{ onEyesClosed?: () => void }> = ({ onEyesClosed }) => {
  const video = useRef<HTMLVideoElement>(null); const cameraStream = useRef<MediaStream | null>(null); const micStream = useRef<MediaStream | null>(null); const model = useRef<Awaited<ReturnType<VisionModule['FaceLandmarker']['createFromOptions']>> | null>(null); const frame = useRef(0); const lastDetection = useRef(0); const lastPoint = useRef<Landmark | null>(null); const eyesClosedAt = useRef(0); const alertRaised = useRef(false); const alarmContext = useRef<AudioContext | null>(null); const micContext = useRef<AudioContext | null>(null);
  const [cameraOn, setCameraOn] = useState(false); const [micOn, setMicOn] = useState(false); const [faceState, setFaceState] = useState('Camera is off'); const [soundLevel, setSoundLevel] = useState(0); const [error, setError] = useState('');
  const stopCamera = () => { cancelAnimationFrame(frame.current); model.current?.close(); model.current = null; cameraStream.current?.getTracks().forEach((track) => track.stop()); cameraStream.current = null; setCameraOn(false); setFaceState('Camera is off'); eyesClosedAt.current = 0; alertRaised.current = false; };
  const stopMic = () => { micStream.current?.getTracks().forEach((track) => track.stop()); micStream.current = null; if (micContext.current) void micContext.current.close().catch(() => undefined); micContext.current = null; setMicOn(false); setSoundLevel(0); };
  const stopAll = () => { stopCamera(); stopMic(); };
  useEffect(() => () => { cancelAnimationFrame(frame.current); model.current?.close(); cameraStream.current?.getTracks().forEach((track) => track.stop()); micStream.current?.getTracks().forEach((track) => track.stop()); if (micContext.current) void micContext.current.close(); }, []);
  const startCamera = async () => {
    setError('');
    let stream: MediaStream | null = null;
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera access is not supported by this browser.');
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } }, audio: false }); cameraStream.current = stream;
      if (video.current) { video.current.srcObject = stream; await video.current.play(); }
      setCameraOn(true); setFaceState('Loading local face landmark model…');
      const vision = await importRemote('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.22-rc.20250304/vision_bundle.mjs');
      const wasm = await vision.FilesetResolver.forVisionTasks('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.22-rc.20250304/wasm');
      model.current = await vision.FaceLandmarker.createFromOptions(wasm, { baseOptions: { modelAssetPath: 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task' }, runningMode: 'VIDEO', numFaces: 1, outputFaceBlendshapes: true });
      const detect = () => {
        if (!video.current || !model.current || video.current.readyState < 2) { frame.current = requestAnimationFrame(detect); return; }
        if (performance.now() - lastDetection.current < 200) { frame.current = requestAnimationFrame(detect); return; } lastDetection.current = performance.now();
        const result = model.current.detectForVideo(video.current, performance.now()); const shapes = result.faceBlendshapes?.[0]?.categories || [];
        if (!shapes.length) { setFaceState('Face not detected'); eyesClosedAt.current = 0; alertRaised.current = false; }
        else {
          const nose = result.faceLandmarks?.[0]?.[1]; const movement = Boolean(nose && lastPoint.current && Math.hypot(nose.x-lastPoint.current.x,nose.y-lastPoint.current.y) > 0.035); if (nose) lastPoint.current = nose;
          const left = shapes.find((shape) => shape.categoryName === 'eyeBlinkLeft')?.score || 0; const right = shapes.find((shape) => shape.categoryName === 'eyeBlinkRight')?.score || 0;
          if (left > 0.78 && right > 0.78) {
            if (!eyesClosedAt.current) eyesClosedAt.current = Date.now(); const seconds = Math.floor((Date.now()-eyesClosedAt.current)/1000); setFaceState(`Eyes may be closed · ${seconds}s · ${movement ? 'head moving' : 'head steady'}`);
            if (seconds >= 4 && !alertRaised.current) { alertRaised.current = true; onEyesClosed?.(); }
          } else { eyesClosedAt.current = 0; alertRaised.current = false; setFaceState(`Face present · eyes appear open · ${movement ? 'head moved' : 'steady'}`); }
        }
        frame.current = requestAnimationFrame(detect);
      };
      frame.current = requestAnimationFrame(detect);
    } catch (cause) { stream?.getTracks().forEach((track) => track.stop()); stopCamera(); setError(cause instanceof Error ? cause.message : 'Could not start camera monitoring.'); }
  };
  const startMic = async () => {
    setError('');
    let stream: MediaStream | null = null;
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('Microphone access is not supported by this browser.');
      stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false }); micStream.current = stream; const Audio = window.AudioContext || (window as any).webkitAudioContext; if (!Audio) throw new Error('Microphone level tracking is not supported by this browser.'); const context = new Audio(); micContext.current = context; await context.resume();
      const source = context.createMediaStreamSource(stream); const analyser = context.createAnalyser(); analyser.fftSize = 512; source.connect(analyser); const samples = new Uint8Array(analyser.frequencyBinCount); setMicOn(true);
      const measure = () => { if (!micStream.current) return; analyser.getByteTimeDomainData(samples); let sum = 0; for (const value of samples) { const centered=(value-128)/128; sum += centered*centered; } setSoundLevel(Math.min(100,Math.round(Math.sqrt(sum/samples.length)*260))); window.setTimeout(measure,250); };
      window.setTimeout(measure,250);
    } catch (cause) { stream?.getTracks().forEach((track) => track.stop()); stopMic(); setError(cause instanceof Error ? cause.message : 'Could not start microphone tracking.'); }
  };
  const voiceActive = soundLevel >= 8;
  useEffect(() => { if (!cameraOn && !micOn) return; const onVisibility = () => { if (document.visibilityState === 'hidden') stopAll(); }; document.addEventListener('visibilitychange', onVisibility); return () => document.removeEventListener('visibilitychange', onVisibility); }, [cameraOn, micOn]);
  return <section className="rounded-2xl border border-violet-300/20 bg-violet-950/25 p-3" aria-label="Optional camera and voice trackers">
    <div className="flex flex-wrap items-start justify-between gap-2"><div><p className="text-xs font-semibold text-violet-100">Optional focus signals</p><p className="mt-1 max-w-3xl text-[10px] leading-4 text-slate-400">Camera frames and microphone levels are processed on this device only and never stored. Eye closure is an uncertain cue, not proof of sleep or inattention. Model files load from public CDNs after camera opt-in.</p></div></div>
    <div className="mt-3 flex flex-wrap gap-2"><button onClick={() => cameraOn ? stopCamera() : void startCamera()} className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs ${cameraOn ? 'border border-slate-600 text-slate-200' : 'bg-violet-300 font-semibold text-slate-950'}`}>{cameraOn ? <CameraOff size={14}/> : <Camera size={14}/>} {cameraOn ? 'Stop face tracker' : 'Enable face tracker'}</button><button onClick={() => micOn ? stopMic() : void startMic()} className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs ${micOn ? 'border border-slate-600 text-slate-200' : 'border border-violet-300/40 text-violet-100'}`}>{micOn ? <MicOff size={14}/> : <Mic size={14}/>} {micOn ? 'Stop voice tracker' : 'Enable voice tracker'}</button></div>
    <div className="mt-3 grid gap-3 sm:grid-cols-[180px_1fr]"><video ref={video} muted playsInline className={`${cameraOn ? 'block' : 'hidden'} aspect-video w-full rounded-lg bg-black object-cover`}/><div className="rounded-lg bg-slate-950/60 p-3"><p className="text-xs text-cyan-100">{faceState}</p><p className="mt-2 flex items-center gap-2 text-[10px] text-slate-300">{micOn ? <Mic size={13}/> : <MicOff size={13}/>} {micOn ? voiceActive ? 'Sound activity detected' : 'Quiet input' : 'Voice tracker off'} <span className="h-1.5 w-16 overflow-hidden rounded-full bg-slate-800"><span className="block h-full bg-cyan-300" style={{width:`${soundLevel}%`}}/></span></p><p className="mt-1 text-[9px] text-slate-500">Voice cue uses on-device microphone level only; room noise can trigger it. It does not transcribe speech.</p>{error && <p role="alert" className="mt-2 text-[10px] text-rose-200">{error}. Camera-free focus still works.</p>}</div></div>
  </section>;
};
