export function createSpeaker(synthesis) {
  let stopCurrent;

  function stop() {
    stopCurrent?.();
    stopCurrent = undefined;
  }

  function speak({ text, voice, rate, onEnd, onError }) {
    stop();
    if (voice.browserVoice) {
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.voice = voice.browserVoice;
      utterance.lang = 'ru-RU';
      utterance.rate = rate;
      utterance.onend = onEnd;
      utterance.onerror = onError;
      stopCurrent = () => {
        utterance.onend = null;
        utterance.onerror = null;
        synthesis.cancel();
      };
      try {
        synthesis.speak(utterance);
      } catch {
        onError();
      }
      return;
    }

    const controller = new AbortController();
    const audio = new Audio();
    let url;
    function cleanup() {
      controller.abort();
      audio.onended = null;
      audio.onerror = null;
      audio.pause();
      audio.removeAttribute('src');
      if (url) URL.revokeObjectURL(url);
    }
    function finish(callback) {
      if (controller.signal.aborted) return;
      stop();
      callback();
    }
    stopCurrent = cleanup;
    audio.onended = () => finish(onEnd);
    audio.onerror = () => finish(onError);
    fetch('/api/voices', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ voice: voice.id, text, rate }),
      signal: controller.signal,
    }).then(response => {
      if (!response.ok) throw new Error('Voice synthesis failed');
      return response.blob();
    }).then(blob => {
      if (controller.signal.aborted) return;
      url = URL.createObjectURL(blob);
      audio.src = url;
      return audio.play();
    }).catch(() => finish(onError));
  }

  return { speak, stop };
}
