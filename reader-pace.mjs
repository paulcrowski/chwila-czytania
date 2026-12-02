export function remainingMinutes(progress, start, elapsedMs) {
  const covered = progress - start;
  if (progress >= 1) return 0;
  if (elapsedMs < 30_000 || covered < 0.002) return null;
  return Math.max(1, Math.round(elapsedMs / 60_000 * (1 - progress) / covered));
}

export function mountReadingPace(translate) {
  const display = document.querySelector('#reading-pace');
  let progress = 0;
  let start = 0;
  let elapsed = 0;
  function render() {
    const percent = translate('bookPercent', Math.floor(progress * 100));
    const remaining = remainingMinutes(progress, start, elapsed);
    const estimate = remaining === null ? translate('learningPace') : remaining === 0
      ? translate('bookEnd') : translate('bookRemaining', remaining);
    display.textContent = percent + ' · ' + estimate;
  }
  return {
    render,
    update(value) {
      progress = Math.max(0, Math.min(1, value));
      render();
    },
    restart() {
      start = progress;
      elapsed = 0;
      render();
    },
    tick(duration) {
      elapsed += duration;
      render();
    },
  };
}
