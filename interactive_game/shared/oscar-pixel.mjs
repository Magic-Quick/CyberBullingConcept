// One cue spans the commentary and the handoff, including a direct chapter jump.
export function pixelCue(film) {
  if (film?.project?.title !== 'Новогодний Оскар Playbox') return null;
  if (film.sceneId === 'NY-PERSONAL-8') return 'commentary';
  if (film.sceneId === 'NY-R9-HAND') return 'stage';
  return null;
}

export function createPixelCue() {
  let handled = false;
  return (film, busy, available) => {
    if (!pixelCue(film)) { handled = false; return false; }
    if (busy) handled = true;
    if (handled || !available || (!film.isPlaying && film.phase !== 'host')) return false;
    handled = true;
    return true;
  };
}
