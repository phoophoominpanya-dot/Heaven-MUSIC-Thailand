interface YTPlayerOptions {
  height?: string | number;
  width?: string | number;
  videoId?: string;
  playerVars?: Record<string, string | number>;
  events?: {
    onReady?: (event: { target: YTPlayerInstance }) => void;
    onStateChange?: (event: { data: number; target: YTPlayerInstance }) => void;
    onError?: (event: { data: number; target: YTPlayerInstance }) => void;
  };
}

interface YTPlayerInstance {
  loadVideoById: (videoId: string, startSeconds?: number) => void;
  cueVideoById: (videoId: string, startSeconds?: number) => void;
  playVideo: () => void;
  pauseVideo: () => void;
  stopVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead: boolean) => void;
  setVolume: (volume: number) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  getPlayerState: () => number;
  destroy: () => void;
}

interface YTGlobal {
  Player: new (elementId: string | HTMLElement, options: YTPlayerOptions) => YTPlayerInstance;
  PlayerState: {
    UNSTARTED: -1;
    ENDED: 0;
    PLAYING: 1;
    PAUSED: 2;
    BUFFERING: 3;
    CUED: 5;
  };
}

declare global {
  interface Window {
    YT?: YTGlobal;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let apiPromise: Promise<YTGlobal> | null = null;

function loadYouTubeIframeApi(): Promise<YTGlobal> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('No window'));
  }
  if (window.YT?.Player) {
    return Promise.resolve(window.YT);
  }
  if (apiPromise) return apiPromise;

  apiPromise = new Promise<YTGlobal>((resolve, reject) => {
    const prevReady = window.onYouTubeIframeAPIReady;
    const timeout = window.setTimeout(() => {
      reject(new Error('YouTube IFrame API load timed out'));
    }, 9000);

    window.onYouTubeIframeAPIReady = () => {
      window.clearTimeout(timeout);
      if (prevReady) {
        try {
          prevReady();
        } catch {
          // ignore
        }
      }
      if (window.YT?.Player) resolve(window.YT);
      else reject(new Error('YT.Player missing after API ready'));
    };

    const existingScript = document.querySelector('script[src*="youtube.com/iframe_api"]');
    if (!existingScript) {
      const tag = document.createElement('script');
      tag.src = 'https://www.youtube.com/iframe_api';
      tag.async = true;
      tag.onerror = () => {
        window.clearTimeout(timeout);
        apiPromise = null;
        reject(new Error('Failed to load YouTube IFrame API'));
      };
      document.head.appendChild(tag);
    }
  });

  return apiPromise;
}

export interface YtBridgeCallbacks {
  onPlay: () => void;
  onPause: () => void;
  onBuffering: (buffering: boolean) => void;
  onDuration: (duration: number) => void;
  onEnded: () => void;
  onError: (videoId: string, errorCode: number) => void;
}

/**
 * Lightweight hidden YouTube IFrame Player deck acting as an HTMLAudioElement-compatible
 * timing facade for ProgressBar and SyncedLyrics when direct audio streams are blocked.
 */
export class YtEmbedDeckBridge {
  private container: HTMLDivElement | null = null;
  private player: YTPlayerInstance | null = null;
  private ready = false;
  private active = false;
  private playing = false;
  private currentVideoId = '';
  private volume = 0.9;
  private fallbackDuration = 0;
  private lastKnownTime = 0;
  private lastSyncPerfMs = 0;
  private seekedListeners = new Set<() => void>();
  private callbacks: YtBridgeCallbacks;
  private pendingLoad: { videoId: string; autoplay: boolean; duration?: number } | null = null;
  private pollTimer: number | null = null;

  /** Minimal HTMLAudioElement-compatible interface consumed by ProgressBar & SyncedLyrics */
  public readonly audioFacade: HTMLAudioElement;

  constructor(callbacks: YtBridgeCallbacks) {
    this.callbacks = callbacks;
    const bridge = this;
    const facade = {
      get currentTime(): number {
        return bridge.getInterpolatedTime();
      },
      set currentTime(sec: number) {
        bridge.seekTo(sec);
      },
      get duration(): number {
        return bridge.getDuration();
      },
      get paused(): boolean {
        return !bridge.playing;
      },
      playbackRate: 1,
      addEventListener(type: string, listener: EventListenerOrEventListenerObject) {
        if (type === 'seeked' && typeof listener === 'function') {
          bridge.seekedListeners.add(listener as () => void);
        }
      },
      removeEventListener(type: string, listener: EventListenerOrEventListenerObject) {
        if (type === 'seeked' && typeof listener === 'function') {
          bridge.seekedListeners.delete(listener as () => void);
        }
      },
    };
    this.audioFacade = facade as unknown as HTMLAudioElement;
  }

  private getInterpolatedTime(): number {
    if (!this.active) return 0;
    if (this.player && this.ready) {
      try {
        const raw = this.player.getCurrentTime();
        if (Number.isFinite(raw) && raw >= 0) {
          if (Math.abs(raw - this.lastKnownTime) > 0.35 || !this.playing) {
            this.lastKnownTime = raw;
            this.lastSyncPerfMs = performance.now();
            return raw;
          }
        }
      } catch {
        // ignore
      }
    }
    if (this.playing && this.lastSyncPerfMs > 0) {
      const elapsed = Math.max(0, (performance.now() - this.lastSyncPerfMs) / 1000);
      const dur = this.getDuration();
      const est = this.lastKnownTime + elapsed;
      return dur > 0 ? Math.min(dur, est) : est;
    }
    return this.lastKnownTime;
  }

  private getDuration(): number {
    if (this.player && this.ready) {
      try {
        const d = this.player.getDuration();
        if (Number.isFinite(d) && d > 0) return d;
      } catch {
        // ignore
      }
    }
    return this.fallbackDuration || 0;
  }

  private ensureMountContainer(): HTMLDivElement {
    if (this.container && document.body.contains(this.container)) {
      return this.container;
    }
    const host = document.createElement('div');
    host.setAttribute('aria-hidden', 'true');
    host.style.cssText =
      'position:fixed;left:-9999px;top:0;width:16px;height:16px;opacity:0.001;pointer-events:none;overflow:hidden;';
    const mount = document.createElement('div');
    mount.id = `heaven-yt-deck-${Math.random().toString(36).slice(2, 8)}`;
    host.appendChild(mount);
    document.body.appendChild(host);
    this.container = host;
    return host;
  }

  private startSyncPolling(): void {
    if (this.pollTimer !== null) return;
    this.pollTimer = window.setInterval(() => {
      if (!this.active || !this.player || !this.ready) return;
      try {
        const t = this.player.getCurrentTime();
        if (Number.isFinite(t) && t >= 0) {
          this.lastKnownTime = t;
          this.lastSyncPerfMs = performance.now();
        }
        const d = this.player.getDuration();
        if (Number.isFinite(d) && d > 0) {
          this.fallbackDuration = d;
          this.callbacks.onDuration(d);
        }
      } catch {
        // ignore
      }
    }, 250);
  }

  private stopSyncPolling(): void {
    if (this.pollTimer !== null) {
      window.clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  private async ensurePlayer(initialVideoId: string): Promise<void> {
    if (this.player && this.ready) return;
    const YT = await loadYouTubeIframeApi();
    if (this.player && this.ready) return;

    const host = this.ensureMountContainer();
    const targetEl = host.firstElementChild as HTMLElement;

    await new Promise<void>((resolve) => {
      this.player = new YT.Player(targetEl, {
        width: 16,
        height: 16,
        videoId: initialVideoId,
        playerVars: {
          autoplay: 1,
          controls: 0,
          disablekb: 1,
          fs: 0,
          iv_load_policy: 3,
          modestbranding: 1,
          playsinline: 1,
          rel: 0,
          origin: window.location.origin,
        },
        events: {
          onReady: (e) => {
            this.ready = true;
            try {
              e.target.setVolume(Math.round(this.volume * 100));
            } catch {
              // ignore
            }
            resolve();
            if (this.pendingLoad) {
              const next = this.pendingLoad;
              this.pendingLoad = null;
              if (next.videoId !== initialVideoId) {
                if (next.autoplay) e.target.loadVideoById(next.videoId, 0);
                else e.target.cueVideoById(next.videoId, 0);
              } else if (next.autoplay) {
                e.target.playVideo();
              }
            }
          },
          onStateChange: (e) => {
            if (!this.active) return;
            const st = e.data;
            if (st === YT.PlayerState.PLAYING) {
              this.playing = true;
              try {
                this.lastKnownTime = e.target.getCurrentTime() || 0;
                this.lastSyncPerfMs = performance.now();
                const d = e.target.getDuration();
                if (Number.isFinite(d) && d > 0) {
                  this.fallbackDuration = d;
                  this.callbacks.onDuration(d);
                }
              } catch {
                // ignore
              }
              this.callbacks.onBuffering(false);
              this.callbacks.onPlay();
              this.startSyncPolling();
            } else if (st === YT.PlayerState.BUFFERING) {
              this.callbacks.onBuffering(true);
            } else if (st === YT.PlayerState.PAUSED) {
              this.playing = false;
              try {
                this.lastKnownTime = e.target.getCurrentTime() || this.lastKnownTime;
                this.lastSyncPerfMs = performance.now();
              } catch {
                // ignore
              }
              this.callbacks.onBuffering(false);
              this.callbacks.onPause();
            } else if (st === YT.PlayerState.ENDED) {
              this.playing = false;
              this.stopSyncPolling();
              this.callbacks.onBuffering(false);
              this.callbacks.onEnded();
            }
          },
          onError: (e) => {
            if (!this.active) return;
            this.playing = false;
            this.stopSyncPolling();
            this.callbacks.onBuffering(false);
            this.callbacks.onError(this.currentVideoId, Number(e.data) || 150);
          },
        },
      });
    });
  }

  public isActive(): boolean {
    return this.active;
  }

  public isPlayingState(): boolean {
    return this.active && this.playing;
  }

  public async loadAndPlay(videoId: string, durationHint = 0, autoplay = true): Promise<void> {
    this.active = true;
    this.currentVideoId = videoId;
    this.fallbackDuration = durationHint || 0;
    this.lastKnownTime = 0;
    this.lastSyncPerfMs = performance.now();
    this.playing = false;
    this.pendingLoad = { videoId, autoplay, duration: durationHint };

    if (autoplay) {
      this.callbacks.onBuffering(true);
    }

    await this.ensurePlayer(videoId);
    if (!this.active || this.currentVideoId !== videoId) return;

    if (this.player && this.ready) {
      this.pendingLoad = null;
      try {
        this.player.setVolume(Math.round(this.volume * 100));
        if (autoplay) {
          this.player.loadVideoById(videoId, 0);
          this.player.playVideo();
        } else {
          this.player.cueVideoById(videoId, 0);
        }
      } catch {
        this.callbacks.onError(videoId, 150);
      }
    }
  }

  public play(): void {
    if (!this.active || !this.player || !this.ready) return;
    this.player.playVideo();
  }

  public pause(): void {
    this.playing = false;
    if (this.player && this.ready) {
      try {
        this.player.pauseVideo();
      } catch {
        // ignore
      }
    }
    if (this.active) {
      this.callbacks.onPause();
    }
  }

  public stop(): void {
    this.active = false;
    this.playing = false;
    this.currentVideoId = '';
    this.lastKnownTime = 0;
    this.stopSyncPolling();
    if (this.player && this.ready) {
      try {
        this.player.stopVideo();
      } catch {
        // ignore
      }
    }
  }

  public seekTo(seconds: number): void {
    if (!this.active) return;
    const dur = this.getDuration();
    const clamped = Math.max(0, dur > 0 ? Math.min(seconds, dur) : seconds);
    this.lastKnownTime = clamped;
    this.lastSyncPerfMs = performance.now();
    if (this.player && this.ready) {
      try {
        this.player.seekTo(clamped, true);
      } catch {
        // ignore
      }
    }
    this.seekedListeners.forEach((fn) => {
      try {
        fn();
      } catch {
        // ignore
      }
    });
  }

  public setVolume(vol: number): void {
    this.volume = Math.max(0, Math.min(1, vol));
    if (this.player && this.ready) {
      try {
        this.player.setVolume(Math.round(this.volume * 100));
      } catch {
        // ignore
      }
    }
  }

  public destroy(): void {
    this.stop();
    if (this.player) {
      try {
        this.player.destroy();
      } catch {
        // ignore
      }
      this.player = null;
      this.ready = false;
    }
    if (this.container && this.container.parentNode) {
      this.container.parentNode.removeChild(this.container);
      this.container = null;
    }
  }
}
