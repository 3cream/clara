import { useState, type CSSProperties, type SyntheticEvent } from "react";
import { TUTOR } from "../config";

/** How much larger than its real size the live video may be shown. */
const MAX_VIDEO_SCALE = 1.3;

export type FaceState = "idle" | "listening" | "thinking" | "speaking";

const LABEL: Record<FaceState, string> = {
  idle: "",
  listening: "Listening",
  thinking: "Thinking",
  speaking: "Speaking",
};

export interface LiveFace {
  /** id of the <video> element Anam streams into. */
  videoId: string;
  /** True once real video frames are showing. Until then the photo stays visible. */
  playing: boolean;
}

// Two modes. Photo mode: the still portrait with lightweight motion.
// Live mode: Anam's lip-synced video of Clara, shown over the photo once it plays.
export function TutorFace({ state, size = "large", live }: { state: FaceState; size?: "large" | "ring"; live?: LiveFace }) {
  const [failed, setFailed] = useState<string[]>([]);
  // The live video's real size. It's shown at most a little larger than that, never stretched
  // across the screen, because enlarging a video stream is what makes it look blurry.
  const [dims, setDims] = useState<{ w: number; h: number } | null>(null);
  const measure = (e: SyntheticEvent<HTMLVideoElement>) => {
    const { videoWidth: w, videoHeight: h } = e.currentTarget;
    if (w > 0 && h > 0) setDims((d) => (d && d.w === w && d.h === h ? d : { w, h }));
  };
  const photo = TUTOR.photos.find((p) => !failed.includes(p));

  const portrait = photo ? (
    <img
      className="face-photo"
      src={photo}
      alt={`${TUTOR.name}, your AI tutor`}
      onError={() => setFailed((f) => [...f, photo])}
      draggable={false}
    />
  ) : (
    <div className="face-placeholder" aria-label={`${TUTOR.name}, your AI tutor`}>
      {TUTOR.name[0]}
    </div>
  );

  if (size === "ring") return <div className="ring-avatar">{portrait}</div>;

  return (
    <div className={`face face-${state} ${live?.playing ? "face-live" : ""}`}>
      <div className="face-backdrop" aria-hidden>{portrait}</div>
      <div className="face-shift">
        <div className="face-motion">{portrait}</div>
        {live && (
          <video
            id={live.videoId}
            className={`face-video ${live.playing ? "playing" : ""} ${dims ? "sized" : ""}`}
            style={dims ? ({ "--vw": `${Math.round(dims.w * MAX_VIDEO_SCALE)}px`, "--ar": `${dims.w / dims.h}` } as CSSProperties) : undefined}
            onLoadedMetadata={measure}
            onResize={measure}
            autoPlay
            playsInline
            aria-label={`${TUTOR.name}, your AI tutor, live`}
          />
        )}
        {state !== "idle" && (
          <div className={`face-status status-${state}`}>
            {state === "speaking" ? (
              <span className="bars" aria-hidden><i /><i /><i /><i /><i /></span>
            ) : state === "thinking" ? (
              <span className="dots" aria-hidden><i /><i /><i /></span>
            ) : (
              <span className="dot" aria-hidden />
            )}
            {LABEL[state]}
          </div>
        )}
      </div>
      <div className="face-glow" />
    </div>
  );
}
