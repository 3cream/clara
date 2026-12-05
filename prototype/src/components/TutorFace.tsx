import { useState } from "react";
import { TUTOR } from "../config";

export type FaceState = "idle" | "listening" | "thinking" | "speaking";

const LABEL: Record<FaceState, string> = {
  idle: "",
  listening: "Listening",
  thinking: "Thinking",
  speaking: "Speaking",
};

// Photo mode: the still portrait with lightweight motion. A live avatar engine
// (Anam, Simli, Tavus) replaces the <img> with its video stream later.
export function TutorFace({ state, size = "large" }: { state: FaceState; size?: "large" | "ring" }) {
  const [photoIndex, setPhotoIndex] = useState(0);
  const photo = TUTOR.photos[photoIndex];

  const portrait = photo ? (
    <img
      className="face-photo"
      src={photo}
      alt={`${TUTOR.name}, your AI tutor`}
      onError={() => setPhotoIndex((i) => i + 1)}
      draggable={false}
    />
  ) : (
    <div className="face-placeholder" aria-label={`${TUTOR.name}, your AI tutor`}>
      {TUTOR.name[0]}
    </div>
  );

  if (size === "ring") return <div className="ring-avatar">{portrait}</div>;

  return (
    <div className={`face face-${state}`}>
      <div className="face-backdrop" aria-hidden>{portrait}</div>
      <div className="face-shift">
        <div className="face-motion">{portrait}</div>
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
