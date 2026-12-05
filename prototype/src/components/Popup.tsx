import { useEffect, useState } from "react";
import type { ShowPopup } from "../../shared/events";

const ICON: Record<ShowPopup["kind"], string> = { quiz: "?", fact: "★", tip: "💡", badge: "🏅" };

export function Popup({ popup, onAnswer, onClose }: {
  popup: ShowPopup;
  onAnswer: (choice: string, correct: boolean) => void;
  onClose: () => void;
}) {
  const [picked, setPicked] = useState<number | null>(null);
  useEffect(() => {
    // Facts, tips and badges fade on their own. Quizzes stay until answered.
    if (popup.kind === "quiz" && picked === null) return;
    const t = window.setTimeout(onClose, popup.kind === "quiz" ? 2500 : 9000);
    return () => window.clearTimeout(t);
  }, [popup, picked, onClose]);

  return (
    <div className={`popup popup-${popup.kind}`} role="dialog" aria-label={popup.title}>
      <div className="popup-icon" aria-hidden>{ICON[popup.kind]}</div>
      <div className="popup-content">
        <div className="popup-title">{popup.title}</div>
        <div className="popup-body">{popup.body}</div>
        {popup.kind === "quiz" && popup.choices && (
          <div className="popup-choices">
            {popup.choices.map((c, i) => {
              const state = picked === null ? "" : i === popup.correct_index ? "right" : i === picked ? "wrong" : "dim";
              return (
                <button key={i} className={`choice ${state}`} disabled={picked !== null}
                  onClick={() => { setPicked(i); onAnswer(c, i === popup.correct_index); }}>
                  {c}
                </button>
              );
            })}
          </div>
        )}
      </div>
      <button className="popup-close" onClick={onClose} aria-label="Close">×</button>
    </div>
  );
}
