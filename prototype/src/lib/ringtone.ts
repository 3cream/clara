// A soft two-tone ring made with Web Audio, so there is no sound file to license.
export function startRingtone(): () => void {
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AC) return () => {};
  const ctx = new AC();
  let stopped = false;
  const ring = () => {
    if (stopped) return;
    const t = ctx.currentTime;
    for (const [offset, freq] of [[0, 659.25], [0.18, 880], [0.5, 659.25], [0.68, 880]] as const) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0, t + offset);
      gain.gain.linearRampToValueAtTime(0.12, t + offset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + offset + 0.3);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t + offset);
      osc.stop(t + offset + 0.32);
    }
  };
  ring();
  const id = window.setInterval(ring, 2400);
  return () => {
    stopped = true;
    window.clearInterval(id);
    void ctx.close();
  };
}
