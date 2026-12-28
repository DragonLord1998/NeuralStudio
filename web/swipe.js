// A panel that a finger can push away: down where it comes from below, to the side where it stands at the side. handle: where the finger takes hold;
// away(): it is gone. A push that is too short lets it slide back
export function swipe(panel, handle, narrow, away) {
  let held = null;
  const along = (e) => (narrow() ? e.clientY : e.clientX) - held.from,
    show = (by, glide) => {
      panel.style.transition = glide ? 'translate 0.2s ease-out' : 'none';
      panel.style.translate = by ? (narrow() ? `0 ${by}px` : `${by}px 0`) : '';
    };
  handle.addEventListener('pointerdown', (e) => {
    if (held || !e.isPrimary || e.button || e.target.closest('button')) return;
    held = { id: e.pointerId, from: narrow() ? e.clientY : e.clientX, by: 0, at: e.timeStamp, fast: 0 };
    handle.setPointerCapture(e.pointerId);
  });
  handle.addEventListener('pointermove', (e) => {
    if (e.pointerId !== held?.id) return;
    const by = Math.max(0, along(e)),
      dt = e.timeStamp - held.at;
    if (dt > 0) held.fast = 0.5 * held.fast + (0.5 * (by - held.by)) / dt; // points in a millisecond
    Object.assign(held, { by, at: e.timeStamp });
    show(by);
  });
  const end = (e) => {
    if (e.pointerId !== held?.id) return;
    const { by, fast, at } = held,
      gone = e.type === 'pointerup' && (by > 90 || (by > 24 && fast > 0.5 && e.timeStamp - at < 80));
    held = null;
    show(0, !gone);
    if (gone) away();
  };
  handle.addEventListener('pointerup', end);
  handle.addEventListener('pointercancel', end);
}
