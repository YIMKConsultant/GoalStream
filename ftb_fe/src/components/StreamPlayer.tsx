import React, { useEffect, useRef, useState } from 'react';
import Hls from 'hls.js';
import { RefreshCw, Server, Radio, Tv } from 'lucide-react';
import { StreamLink } from '../types.js';
import { apiUrl } from '../lib/config.js';

// Relayed links come as an API path (/api/relay/…) and are played from the API's origin.
const playable = (url: string) => (url.startsWith('/api/') ? apiUrl(url) : url);

/**
 * HLS playback for one URL, with the recovery behaviour free live streams
 * need: proxied playlists add latency and restreams stall briefly, so the
 * player retries generously and resumes the <video> element after a stall —
 * but never after the viewer pressed pause themselves.
 */
export function HlsPlayer({ src, isHls = true }: { src: string; isHls?: boolean }) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    setError('');
    const video = videoRef.current;
    if (!video) return;
    const cleanup: (() => void)[] = [];

    if (!isHls) {
      video.src = src;
      video.play().catch(() => {});
      return () => { video.removeAttribute('src'); video.load(); };
    }

    if (Hls.isSupported()) {
      const hls = new Hls({
        enableWorker: true,
        manifestLoadingTimeOut: 20000,
        manifestLoadingMaxRetry: 4,
        manifestLoadingRetryDelay: 1000,
        levelLoadingTimeOut: 20000,
        levelLoadingMaxRetry: 6,
        levelLoadingRetryDelay: 1000,
        fragLoadingTimeOut: 30000,
        fragLoadingMaxRetry: 6,
        fragLoadingRetryDelay: 1000,
        liveSyncDurationCount: 3,
        backBufferLength: 90,
      });

      // A `pause` event means the viewer hit pause: a buffer stall fires
      // `waiting` and leaves paused === false. So `pause` is the signal to stop
      // auto-resuming until they press play again.
      let userPaused = false;
      const resume = () => { if (!userPaused) video.play().catch(() => {}); };

      let netRecover = 0;
      let mediaRecover = 0;
      hls.on(Hls.Events.ERROR, (_, data) => {
        if (!data.fatal) {
          if (data.details === Hls.ErrorDetails.BUFFER_STALLED_ERROR) {
            try { hls.startLoad(); } catch { /* ignore */ }
            resume();
          }
          return;
        }
        if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
          if (netRecover++ < 5) {
            setTimeout(() => { try { hls.startLoad(); resume(); } catch { /* ignore */ } }, 1500);
          } else {
            setError('This stream is offline right now. Try another source.');
          }
        } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
          if (mediaRecover++ < 3) {
            try { hls.recoverMediaError(); resume(); } catch { /* ignore */ }
          } else {
            setError('Playback error — the stream could not be decoded.');
          }
        } else {
          setError('This stream could not be played. Try another source.');
        }
      });

      const onPause = () => { userPaused = true; };
      const onPlay = () => {
        userPaused = false;
        // A live stream drifts out of the playlist window while paused; jump
        // back to the live edge after a real gap.
        try {
          const edge = hls.liveSyncPosition;
          if (edge == null || edge - video.currentTime <= 30) return;
          const seekable = video.seekable;
          if (seekable.length && edge <= seekable.end(seekable.length - 1)) video.currentTime = edge;
        } catch { /* ignore */ }
      };
      video.addEventListener('pause', onPause);
      video.addEventListener('play', onPlay);
      cleanup.push(() => {
        video.removeEventListener('pause', onPause);
        video.removeEventListener('play', onPlay);
      });
      // A clean fragment resets the counters, so a stream that hiccups every
      // few minutes keeps healing instead of exhausting its retries.
      hls.on(Hls.Events.FRAG_BUFFERED, () => { netRecover = 0; mediaRecover = 0; });

      hls.loadSource(src);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, () => video.play().catch(() => {}));
      return () => { cleanup.forEach(fn => fn()); hls.destroy(); };
    }

    if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = src;
      video.play().catch(() => {});
      return () => { video.removeAttribute('src'); video.load(); };
    }

    setError('This video can’t play in your browser. Try another browser or the GoalStream app.');
    return undefined;
  }, [src, isHls, reloadKey]);

  if (error) {
    return (
      <div className="w-full h-full rounded-xl flex flex-col items-center justify-center bg-pitch-900 border border-red-800 gap-3 p-6">
        <span className="text-3xl">⚠️</span>
        <p className="text-red-400 text-sm text-center">{error}</p>
        <p className="text-white/55 text-xs text-center">It may be restarting — retry in a moment.</p>
        <button onClick={() => { setError(''); setReloadKey(k => k + 1); }} className="btn-primary text-sm px-4 py-2 flex items-center gap-1.5">
          <RefreshCw size={14} /> Retry
        </button>
      </div>
    );
  }

  return (
    <video
      ref={videoRef}
      controls
      controlsList="nodownload noremoteplayback"
      onContextMenu={(e) => e.preventDefault()}
      className="w-full h-full rounded-xl bg-black"
      playsInline
    />
  );
}

interface StreamPlayerProps {
  streams: StreamLink[];
  isLive: boolean;
}

/** The stage plus a server selector for a match's stream links. */
export default function StreamPlayer({ streams, isLive }: StreamPlayerProps) {
  const [selected, setSelected] = useState(0);
  const stream = streams[selected] ?? streams[0];

  if (!stream) {
    return (
      <div className="aspect-video bg-pitch-800 rounded-xl flex flex-col items-center justify-center text-white/55 border border-white/5">
        <Tv size={40} className="mb-3 text-white/15" />
        <p className="text-lg font-bold text-white/60">No stream available yet</p>
        <p className="text-sm mt-1">Streams appear around kickoff — check back then</p>
      </div>
    );
  }

  return (
    <div>
      <div className="relative aspect-video bg-black rounded-xl overflow-hidden">
        {stream.embed ? (
          // An admin-added player page. Sandboxed: it can play video but not navigate this page.
          <iframe
            key={stream.id + stream.url}
            src={stream.url}
            title={stream.name || 'Live stream'}
            className="w-full h-full rounded-xl bg-black border-0"
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            allowFullScreen
            referrerPolicy="no-referrer"
            sandbox="allow-scripts allow-same-origin allow-presentation"
          />
        ) : (
          <HlsPlayer key={stream.id + stream.url} src={playable(stream.url)} isHls={stream.isHls} />
        )}
        <div className="absolute top-3 left-3 flex items-center gap-2 pointer-events-none">
          {isLive && (
            <span className="flex items-center gap-1.5 rounded-md bg-red-600/90 px-2.5 py-1 text-xs font-bold text-white shadow-lg">
              <span className="h-2 w-2 rounded-full bg-white animate-pulse" /> LIVE
            </span>
          )}
          <span className="hidden sm:flex items-center gap-1.5 rounded-md bg-pitch-900/80 px-2.5 py-1 text-xs font-medium text-white/70 border border-white/10">
            <Radio size={12} className="text-brand-400" /> {stream.quality}
          </span>
        </div>
      </div>

      {/* Server selector */}
      <div className="flex flex-wrap items-center gap-2 mt-3">
        <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-white/60 mr-1">
          <Server size={14} className="text-brand-400" /> {streams.length} {streams.length === 1 ? 'source' : 'sources'}
        </span>
        {streams.map((s, i) => (
          <button
            key={s.id || i}
            onClick={() => setSelected(i)}
            className={`text-sm px-3.5 py-1.5 rounded-lg border transition-colors ${
              i === selected
                ? 'border-brand-400 bg-brand-400/15 text-brand-300'
                : 'border-white/10 text-white/50 hover:border-white/30 hover:text-white'
            }`}
          >
            {s.name || `Source ${i + 1}`} <span className="text-white/55">· {s.quality}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
