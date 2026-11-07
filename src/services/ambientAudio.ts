/**
 * NEXORA Ambient Sound Engine (Web Audio API)
 * Synthesizes peaceful, zero-dependency ambient soundscapes for the Cozy Study Zone:
 * - Rain Sounds
 * - White / Pink Noise
 * - Fireplace Ambience (warm crackle)
 * - Summer Night / Wildlife
 * - Soft Harmonic Ambient Chimes
 * - Library Gentle Breeze
 */

class AmbientSoundEngine {
  private ctx: AudioContext | null = null;
  private isRunning: boolean = false;
  private masterGain: GainNode | null = null;
  private nodes: Record<string, { gain: GainNode; stop: () => void }> = {};

  private initContext() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.setValueAtTime(0.5, this.ctx.currentTime);
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
  }

  // Generate continuous noise buffer (Pink / Soft White)
  private createNoiseBuffer(): AudioBuffer {
    const bufferSize = this.ctx!.sampleRate * 2;
    const buffer = this.ctx!.createBuffer(1, bufferSize, this.ctx!.sampleRate);
    const data = buffer.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;

    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      // Pink noise filtering algorithm
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.08;
      b6 = white * 0.115926;
    }
    return buffer;
  }

  public setMasterVolume(vol: number) {
    this.initContext();
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(Math.max(0, Math.min(1, vol)), this.ctx.currentTime, 0.05);
    }
  }

  public setTrackVolume(trackId: string, vol: number) {
    if (this.nodes[trackId] && this.ctx) {
      this.nodes[trackId].gain.gain.setTargetAtTime(Math.max(0, Math.min(1, vol)), this.ctx.currentTime, 0.05);
    }
  }

  public startTrack(trackId: string, initialVolume: number = 0.5) {
    this.initContext();
    if (!this.ctx || !this.masterGain) return;

    // If already playing, update volume
    if (this.nodes[trackId]) {
      this.setTrackVolume(trackId, initialVolume);
      return;
    }

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(initialVolume, this.ctx.currentTime);
    gain.connect(this.masterGain);

    if (trackId === 'rain') {
      // Rain: filtered pink noise with sweeping resonant filter
      const noiseBuffer = this.createNoiseBuffer();
      const noiseSource = this.ctx.createBufferSource();
      noiseSource.buffer = noiseBuffer;
      noiseSource.loop = true;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(800, this.ctx.currentTime);

      noiseSource.connect(filter);
      filter.connect(gain);
      noiseSource.start();

      this.nodes[trackId] = {
        gain,
        stop: () => {
          try {
            noiseSource.stop();
            noiseSource.disconnect();
          } catch {}
        }
      };
    } else if (trackId === 'white_noise') {
      // White noise with soft shelf
      const noiseBuffer = this.createNoiseBuffer();
      const noiseSource = this.ctx.createBufferSource();
      noiseSource.buffer = noiseBuffer;
      noiseSource.loop = true;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(500, this.ctx.currentTime);
      filter.Q.setValueAtTime(0.5, this.ctx.currentTime);

      noiseSource.connect(filter);
      filter.connect(gain);
      noiseSource.start();

      this.nodes[trackId] = {
        gain,
        stop: () => {
          try {
            noiseSource.stop();
            noiseSource.disconnect();
          } catch {}
        }
      };
    } else if (trackId === 'fireplace') {
      // Low rumble + soft crackle generator
      const noiseBuffer = this.createNoiseBuffer();
      const rumble = this.ctx.createBufferSource();
      rumble.buffer = noiseBuffer;
      rumble.loop = true;

      const lowpass = this.ctx.createBiquadFilter();
      lowpass.type = 'lowpass';
      lowpass.frequency.setValueAtTime(160, this.ctx.currentTime);

      rumble.connect(lowpass);
      lowpass.connect(gain);
      rumble.start();

      // Intermittent gentle crackle timer
      const interval = setInterval(() => {
        if (!this.ctx || !this.nodes['fireplace']) return;
        try {
          const osc = this.ctx.createOscillator();
          const popGain = this.ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(200 + Math.random() * 400, this.ctx.currentTime);
          popGain.gain.setValueAtTime(0.06 * initialVolume, this.ctx.currentTime);
          popGain.gain.exponentialRampToValueAtTime(0.0001, this.ctx.currentTime + 0.08);
          osc.connect(popGain);
          popGain.connect(gain);
          osc.start();
          osc.stop(this.ctx.currentTime + 0.09);
        } catch {}
      }, 400);

      this.nodes[trackId] = {
        gain,
        stop: () => {
          clearInterval(interval);
          try {
            rumble.stop();
            rumble.disconnect();
          } catch {}
        }
      };
    } else if (trackId === 'piano' || trackId === 'ambient') {
      // Relaxing ambient pentatonic chimes
      const chords = [261.63, 329.63, 392.00, 523.25, 440.00]; // C, E, G, C5, A
      let chordIndex = 0;

      const chimeInterval = setInterval(() => {
        if (!this.ctx || !this.nodes[trackId]) return;
        try {
          const osc = this.ctx.createOscillator();
          const chimeGain = this.ctx.createGain();
          osc.type = 'sine';
          const freq = chords[chordIndex % chords.length];
          chordIndex++;
          osc.frequency.setValueAtTime(freq, this.ctx.currentTime);
          chimeGain.gain.setValueAtTime(0.04 * initialVolume, this.ctx.currentTime);
          chimeGain.gain.exponentialRampToValueAtTime(0.0001, this.ctx.currentTime + 3.2);

          osc.connect(chimeGain);
          chimeGain.connect(gain);
          osc.start();
          osc.stop(this.ctx.currentTime + 3.3);
        } catch {}
      }, 2400);

      this.nodes[trackId] = {
        gain,
        stop: () => {
          clearInterval(chimeInterval);
        }
      };
    } else {
      // General gentle library breeze / wildlife
      const noiseBuffer = this.createNoiseBuffer();
      const source = this.ctx.createBufferSource();
      source.buffer = noiseBuffer;
      source.loop = true;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(350, this.ctx.currentTime);

      source.connect(filter);
      filter.connect(gain);
      source.start();

      this.nodes[trackId] = {
        gain,
        stop: () => {
          try {
            source.stop();
            source.disconnect();
          } catch {}
        }
      };
    }
  }

  public stopTrack(trackId: string) {
    if (this.nodes[trackId]) {
      this.nodes[trackId].stop();
      delete this.nodes[trackId];
    }
  }

  public stopAll() {
    Object.keys(this.nodes).forEach((key) => {
      this.stopTrack(key);
    });
  }
}

export const ambientSoundEngine = new AmbientSoundEngine();
