import { formatTime } from './player.js';

// Each player binds its slider once and refreshes it when shown again.
export function wireSeekSlider(slider, audio, container, currentLabel, totalLabel) {
    function refresh() {
        if (container.style.display === 'none') return;
        const duration = Number.isFinite(audio?.duration) ? audio.duration : 0;
        const position = duration > 0 ? audio.currentTime : 0;
        const elapsed = formatTime(position);
        slider.disabled = duration <= 0;
        slider.max = duration || 1;
        slider.value = position;
        slider.style.setProperty('--dar-played', `${duration ? position / duration * 100 : 0}%`);
        slider.setAttribute('aria-valuetext', elapsed);
        if (currentLabel) currentLabel.textContent = elapsed;
        if (totalLabel) totalLabel.textContent = formatTime(duration);
    }

    slider.addEventListener('input', () => {
        if (!Number.isFinite(audio?.duration) || audio.duration <= 0) return;
        audio.currentTime = Math.min(slider.valueAsNumber, audio.duration);
        refresh();
    });
    for (const event of ['timeupdate', 'durationchange', 'emptied']) {
        audio?.addEventListener(event, refresh);
    }
    refresh();
    return refresh;
}
