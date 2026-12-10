import courseData from './course.json';
import { neuralVoices } from './voice-catalog';
import { createSpeaker } from './speaker';
import { writingPause, writingUnits } from './writing-pace';
import { phraseEnd, punctuationCue } from './dictation-phrasing';
import { speakDates } from './spoken-dates';
import { createProgressSync } from './progress-sync';

export function mountDictation(root) {
  const course = structuredClone(courseData);
  const listeners = new AbortController();
  const { signal } = listeners;
  const $ = id => root.querySelector("#" + id);
  const fmt = new Intl.NumberFormat("ru");
  const dates = new Intl.DateTimeFormat("ru", {dateStyle:"short", timeStyle:"short"});
  const splitter = new Intl.Segmenter("ru", {granularity:"sentence"});
  const number = n => fmt.format(n);
  const clamp = (n, low, high) => Math.min(high, Math.max(low, n));
  const key = "history-dictation-" + course.revision;
  const synth = window.speechSynthesis;
  const speaker = createSpeaker(synth);
  const narrow = matchMedia("(max-width:767px)");

  for (const chapter of course.chapters) {
    chapter.words = [];
    chapter.sentences = [];
    function add(text, section, kind, paragraph = 0, paragraphStart = false) {
      const start = chapter.words.length;
      const words = text.trim().split(/\s+/).filter(Boolean);
      if (!words.length) return;
      chapter.words.push(...words);
      chapter.sentences.push({start, end:chapter.words.length, section, kind, paragraph, paragraphStart, text:text.trim()});
    }
    add(chapter.title.replace(/^[IVX]+\. /, ""), 0, "title");
    for (const [section, item] of chapter.parts.entries()) {
      item.start = chapter.words.length;
      add(item.title, section, "subtitle");
      for (const [index, paragraph] of item.paragraphs.entries()) {
        for (const {segment, index: offset} of splitter.segment(paragraph)) {
          add(segment, section, "body", index + 1, offset === 0);
        }
      }
    }
  }

  for (const chapter of course.chapters) {
    chapter.units = [0];
    for (const word of chapter.words) chapter.units.push(chapter.units.at(-1) + writingUnits(word));
  }

  const total = course.chapters.reduce((sum, chapter) => sum + chapter.words.length, 0);
  const sampleSentences = course.chapters[0].sentences.filter(sentence => sentence.kind === "body" && sentence.section === 0);
  const sample = { start: sampleSentences[0].start, end: sampleSentences.at(-1).end };
  sample.words = sample.end - sample.start;
  const defaults = {pace:18, density:118, rate:1, size:6, voice:"", punct:true, measured:true, sentenceFirst:true, calibrated:false};
  function emptyState() {
    return {
      revision:course.revision, selected:0, settings:{...defaults}, journal:[],
      chapters:course.chapters.map(() => ({cursor:0, done:[], spoken:[], seconds:0, unlogged:0}))
    };
  }

  function merge(ranges) {
    const result = [];
    for (const [start, end] of [...ranges].sort((a,b) => a[0] - b[0])) {
      const last = result.at(-1);
      if (last && start <= last[1]) last[1] = Math.max(last[1], end);
      else result.push([start,end]);
    }
    return result;
  }

  const count = ranges => ranges.reduce((sum, [a,b]) => sum + b - a, 0);
  const doneCount = item => count(item.done);
  const pendingCount = item => count(merge([...item.done, ...item.spoken])) - doneCount(item);
  const finite = n => typeof n === "number" && Number.isFinite(n);

  function decode(raw) {
    if (raw?.revision !== course.revision || raw.chapters?.length !== course.chapters.length) {
      throw new Error("edition");
    }
    const clean = emptyState();
    clean.selected = Number.isInteger(raw.selected) ? clamp(raw.selected, 0, clean.chapters.length - 1) : 0;
    for (const [name, fallback] of Object.entries(defaults)) {
      const value = raw.settings?.[name];
      if (typeof value !== typeof fallback || (typeof value === "number" && !finite(value))) continue;
      clean.settings[name] = value;
    }
    clean.settings.pace = clamp(Math.round(clean.settings.pace), 4, 90);
    clean.settings.density = clamp(Math.round(clean.settings.density), 20, 350);
    clean.settings.size = clamp(Math.round(clean.settings.size), 1, 6);
    if (![0.8, 0.9, 1, 1.1].includes(clean.settings.rate)) clean.settings.rate = defaults.rate;

    clean.chapters = clean.chapters.map((empty, i) => {
      const entry = raw.chapters[i] || empty;
      const limit = course.chapters[i].words.length;
      const ranges = value => merge(Array.isArray(value) ? value.filter(pair =>
        Array.isArray(pair) && pair.length === 2 && pair.every(Number.isInteger) &&
        pair[0] >= 0 && pair[1] <= limit && pair[0] < pair[1]) : []);
      const seconds = finite(entry.seconds) ? clamp(entry.seconds, 0, 31536000) : 0;
      return {
        cursor:Number.isInteger(entry.cursor) ? clamp(entry.cursor, 0, limit) : 0,
        done:ranges(entry.done), spoken:ranges(entry.spoken), seconds,
        unlogged:finite(entry.unlogged) ? clamp(entry.unlogged, 0, seconds) : 0
      };
    });

    if (Array.isArray(raw.journal)) {
      clean.journal = raw.journal.filter(row =>
        row && Number.isInteger(row.chapter) && row.chapter >= 0 && row.chapter < clean.chapters.length &&
        finite(row.at) && row.at > 0 && row.at < 8e15 && finite(row.seconds) && row.seconds >= 0 &&
        Number.isInteger(row.words) && row.words > 0 && row.words <= course.chapters[row.chapter].words.length
      ).map(({chapter, at, seconds, words}) => ({chapter, at, seconds, words}));
    }
    return clean;
  }

  let state = emptyState();
  let storageNote = "";
  try {
    const previous = localStorage.getItem(key);
    if (previous) state = decode(JSON.parse(previous));
  } catch {
    storageNote = "Не удалось открыть сохранение. Можно загрузить резервную копию.";
  }
  let playing = false;
  let stamp = 0;
  let callback = null;
  let watchdog = null;
  let generation = 0;
  let fragment = null;
  let sampleMode = false;
  let voices = [];
  let installed = [];
  let previewing = false;
  let checkingVoices = true;
  let journalLimit = 12;
  const activeChapter = () => course.chapters[state.selected];
  const entry = () => state.chapters[state.selected];
  const settings = () => state.settings;

  function cloudSnapshot() {
    return {
      revision: course.revision, selected: state.selected, settings: {...state.settings},
      chapters: state.chapters.map(({cursor, done, seconds}) => ({
        cursor, seconds:Math.min(31536000, Math.round(seconds / 5) * 5), done
      }))
    };
  }
  const cloud = createProgressSync({
    snapshot: cloudSnapshot, signal,
    message: text => { $("sync-note").textContent = text; },
    restore(checkpoint, fromAnotherDevice) {
      const received = decode(checkpoint);
      const wasPlaying = playing;
      if (wasPlaying) pause(false);
      for (const [i, local] of state.chapters.entries()) {
        const remote = received.chapters[i];
        local.cursor = remote.cursor;
        local.done = merge([...local.done, ...remote.done]);
        local.seconds = Math.max(local.seconds, remote.seconds);
      }
      state.selected = received.selected;
      state.settings = received.settings;
      fillSettings();
      renderReader();
      render();
      save(false);
      if (wasPlaying && fromAnotherDevice) status("Позиция изменилась на другом устройстве. Нажмите «Продолжить».");
    }
  });

  function save(sync = true) {
    try {
      localStorage.setItem(key, JSON.stringify(state));
    } catch {
      storageNote = "Браузер не сохранил прогресс. Скачайте резервную копию перед закрытием.";
    }
    $("storage-note").textContent = storageNote;
    if (sync && !sampleMode) cloud.update();
  }

  function tick() {
    if (!playing) return;
    const now = performance.now();
    const elapsed = (now - stamp) / 1000;
    entry().seconds += elapsed;
    entry().unlogged += elapsed;
    stamp = now;
  }

  function pause(sync = true) {
    tick();
    playing = false;
    generation += 1;
    clearTimeout(callback);
    clearTimeout(watchdog);
    speaker.stop();
    if (previewing) $("preview-status").textContent = "";
    previewing = false;
    $("preview-voice").textContent = "Прослушать пример";
    fragment = null;
    save(sync);
  }

  function locate(cursor = entry().cursor) {
    return activeChapter().sentences.findIndex(sentence => sentence.end > cursor);
  }

  function nextFragment() {
    const start = entry().cursor;
    const index = locate(start);
    if (index < 0) return null;
    const sentence = activeChapter().sentences[index];
    const end = phraseEnd(activeChapter().words, start, sentence.end, settings().size);
    return {start, end, sentence};
  }

  function utterances(part) {
    const {sentence, start, end} = part;
    const words = activeChapter().words.slice(start, end);
    const stages = [];
    if (start === sentence.start) {
      const cue = sentence.kind === "title" ? "Заголовок главы." :
        sentence.kind === "subtitle" ? "Подзаголовок." : sentence.paragraphStart ? "Новый абзац. С красной строки." : null;
      if (cue) stages.push({ text: cue, label: cue });
      if (settings().sentenceFirst && sentence.kind === "body" && end < sentence.end && sentence.text.length <= 420) {
        stages.push(
          { text: "Сначала целое предложение.", label: "Послушайте предложение целиком" },
          { text: speakDates(sentence.text), label: "Послушайте предложение целиком" },
          { text: "Теперь запишите.", label: "Диктую для записи" }
        );
      }
    }
    if (settings().punct && /^[«„]/u.test(words[0])) {
      stages.push({ text: "Открываем кавычки.", label: "Знаки препинания" });
    }
    const letters = words.join(" ");
    const marks = settings().punct ? punctuationCue(words) : [];
    const text = settings().punct ? letters.replace(/[«»„“”]/gu, "").replace(/(?:\s[—–]|[,.!?;:])+$/u, "") : letters;
    if (text.trim()) stages.push({ text: speakDates(text), label: "Диктую для записи" });
    if (marks.length) stages.push({ text: marks.join(". ") + ".", label: "Знаки препинания" });
    return stages;
  }

  function status(message, error = false) {
    $("status").textContent = message;
    $("pause-seconds").textContent = "";
    $("status").classList.toggle("error", error);
  }

  function voicesChanged() {
    const browserVoices = (synth?.getVoices() || [])
      .filter(voice => /^ru(?:-|_|$)/i.test(voice.lang))
      .map(voice => ({
        id: voice.voiceURI,
        label: voice.name + (voice.localService ? " · системный" : " · онлайн"),
        browserVoice: voice,
      }));
    voices = [...neuralVoices.filter(voice => installed.includes(voice.id)), ...browserVoices];
    const select = $("voice");
    const previous = select.value;
    select.replaceChildren(...voices.map(({id, label}) => new Option(label, id)));
    if (!voices.length) {
      select.append(new Option(checkingVoices ? "Проверяем голоса…" : "Русские голоса недоступны", ""));
    }
    const current = playing || previewing ? previous : settings().voice;
    select.value = voices.find(voice => voice.id === current)?.id || voices[0]?.id || "";
    $("voice-note").textContent = installed.length ? "Голоса Piper работают локально." :
      checkingVoices ? "" : "Чтобы добавить голоса Piper, запустите в папке проекта npm run voices:setup.";
    $("preview-voice").disabled = playing || !voices.length;
  }

  async function loadNeuralVoices() {
    try {
      const response = await fetch('/api/voices', { signal, cache: 'no-store' });
      if (response.ok) installed = (await response.json()).voices;
    } catch {
      installed = [];
    }
    if (signal.aborted) return;
    checkingVoices = false;
    voicesChanged();
  }

  function voiceError(voice) {
    return voice?.browserVoice
      ? "Системный голос не воспроизвёл фрагмент. Выберите другой голос и повторите."
      : "Нейроголос не воспроизвёл фрагмент. Выберите другой голос или проверьте установку Piper.";
  }

  function playNext() {
    if (sampleMode && entry().cursor >= sample.end) {
      sampleMode = false;
      pause();
      render();
      status("Проба завершена. Отметьте написанное и введите число строк в настройках.");
      return;
    }
    const part = nextFragment();
    if (!part) {
      pause();
      render();
      status(pendingCount(entry()) ? "Глава продиктована. Зачтите фрагменты, когда запишете их." : "Диктовка дошла до конца главы.");
      return;
    }

    fragment = part;
    render();
    status("Диктую фрагмент");
    const cycle = generation;
    const voice = voices.find(item => item.id === $("voice").value);
    const units = activeChapter().units[part.end] - activeChapter().units[part.start];

    function fail() {
      if (!playing || generation !== cycle) return;
      pause();
      render();
      status(voiceError(voice), true);
    }
    function completeAudio() {
      if (!playing || generation !== cycle) return;
      clearTimeout(watchdog);
      if (count(merge([...entry().done, [part.start,part.end]])) > doneCount(entry())) {
        entry().spoken = merge([...entry().spoken, [part.start,part.end]]);
      }
      tick();
      save();
      render();
      const started = performance.now();
      let shownSeconds;
      function schedule() {
        const remaining = writingPause(units, settings().pace) - (performance.now() - started);
        if (remaining > 0) {
          const seconds = Math.ceil(remaining / 1000);
          if (seconds !== shownSeconds) {
            shownSeconds = seconds;
            $("pause-seconds").textContent = seconds + " с";
          }
          callback = setTimeout(schedule, Math.min(remaining, 200));
          return;
        }
        entry().cursor = part.end;
        save();
        playNext();
      }
      status("Пауза для записи");
      schedule();
    }
    if (!voice) {
      fail();
      return;
    }
    const stages = utterances(part);
    let stageIndex = 0;
    function speakNextStage() {
      if (!playing || generation !== cycle) return;
      clearTimeout(watchdog);
      const stage = stages[stageIndex++];
      if (!stage) {
        completeAudio();
        return;
      }
      status(stage.label);
      watchdog = setTimeout(fail, 25000);
      speaker.speak({ text: stage.text, voice, rate: settings().rate, onEnd: speakNextStage, onError: fail });
    }
    speakNextStage();
  }

  function remainingCursor() {
    const heard = merge([...entry().done, ...entry().spoken]);
    if (heard[0]?.[0] === 0 && heard[0][1] < activeChapter().words.length) return heard[0][1];
    return 0;
  }

  function toggle() {
    if (playing) {
      pause();
      render();
      status("Пауза. Продолжение начнётся с текущего фрагмента.");
      return;
    }
    if (!voices.length) {
      status(checkingVoices ? "Подождите, пока приложение проверит голоса." : "Выберите или установите русский голос в настройках.", !checkingVoices);
      return;
    }
    clearTimeout(watchdog);
    speaker.stop();
    if (previewing) $("preview-status").textContent = "";
    previewing = false;
    $("preview-voice").textContent = "Прослушать пример";
    if (entry().cursor === activeChapter().words.length) entry().cursor = remainingCursor();
    playing = true;
    stamp = performance.now();
    playNext();
  }

  function moveTo(cursor) {
    sampleMode = false;
    const wasPlaying = playing;
    pause();
    entry().cursor = clamp(cursor, 0, activeChapter().words.length - 1);
    save();
    if (wasPlaying) toggle();
    else {
      render();
      status("Позиция изменена. Нажмите «Продолжить», чтобы прослушать с этого места.");
    }
  }

  function move(direction) {
    const cursor = entry().cursor;
    if (direction === "word-back") return moveTo(cursor - 1);
    if (direction === "word-next") return moveTo(cursor + 1);
    const sentences = activeChapter().sentences;
    const current = locate();
    if (current < 0) return moveTo(sentences.at(-1).start);
    const delta = direction === "sentence-back" ? -1 : 1;
    return moveTo(sentences[clamp(current + delta, 0, sentences.length - 1)].start);
  }

  function markWritten() {
    if (!pendingCount(entry())) return;
    tick();
    const item = entry();
    const previous = doneCount(item);
    item.done = merge([...item.done, ...item.spoken]);
    item.spoken = [];
    const words = doneCount(item) - previous;
    state.journal.unshift({at:Date.now(), chapter:state.selected, words, seconds:item.unlogged});
    item.unlogged = 0;
    save();
    render();
    status("Зачтено слов: " + number(words) + ".");
  }

  function duration(seconds, approximate = false) {
    if (approximate) {
      if (seconds <= 0) return "Готово";
      if (seconds < 60) return "< 1 мин";
      const minutes = Math.ceil(seconds / 60);
      return minutes < 60 ? minutes + " мин" : Math.floor(minutes / 60) + " ч " + minutes % 60 + " мин";
    }
    const rounded = Math.floor(seconds);
    const hh = Math.floor(rounded / 3600);
    const mm = String(Math.floor(rounded / 60) % 60).padStart(2,"0");
    const ss = String(rounded % 60).padStart(2,"0");
    return hh + ":" + mm + ":" + ss;
  }

  function measuredPace() {
    const items = state.journal.slice(0,15);
    const words = items.reduce((sum, item) => sum + item.words, 0);
    const seconds = items.reduce((sum, item) => sum + item.seconds, 0);
    return words >= 25 && seconds >= 30 ? Math.round(words / seconds * 60) : null;
  }

  function renderStats() {
    const item = entry();
    const chapterSize = activeChapter().words.length;
    const done = doneCount(item);
    const allDone = state.chapters.reduce((sum, chapter) => sum + doneCount(chapter), 0);
    const totalSeconds = state.chapters.reduce((sum, chapter) => sum + chapter.seconds, 0);
    const measured = measuredPace();
    const measuredMode = settings().measured && measured > 0;
    const pace = measuredMode ? measured : settings().pace;
    function estimate(chapter, record, words) {
      if (measuredMode) return words * 60 / pace;
      const written = record.done.reduce((sum, [a,b]) => sum + chapter.units[b] - chapter.units[a], 0);
      return (chapter.units.at(-1) - written) * 60 / pace + words * (settings().sentenceFirst ? 0.85 : 0.45) / settings().rate;
    }
    $("elapsed").textContent = duration(item.seconds);
    $("chapter-eta").textContent = duration(estimate(activeChapter(), item, chapterSize - done), true);
    $("total-eta").textContent = duration(course.chapters.reduce((sum, chapter, index) => {
      const record = state.chapters[index];
      return sum + estimate(chapter, record, chapter.words.length - doneCount(record));
    }, 0), true);
    $("progress").max = chapterSize;
    $("progress").value = done;
    $("count").textContent = number(done) + " из " + number(chapterSize) + " слов в главе · " +
      number(allDone) + " из " + number(total) + " во всём конспекте";
    const pages = Math.round(total / settings().density);
    $("edition").textContent = course.chapters.length + " глав · " + number(total) + " слов · ≈ " +
      number(pages) + " стр. / " + number(Math.ceil(pages / 2)) + " листов " +
      (settings().calibrated ? "по вашему замеру" : "при " + settings().density + " словах/стр.");
    $("pace-label").textContent = settings().pace + " слов/мин";
    $("audit-summary").textContent = "За всё время " + duration(totalSeconds) + " · зачтено " + number(allDone) +
      " слов · ≈ " + new Intl.NumberFormat("ru", {maximumFractionDigits:1}).format(allDone / settings().density) + " стор.";
    $("calibration").textContent = (measured ? "По журналу " + measured + " слов/мин. " : "") +
      (measuredMode ? "Прогноз использует ваш темп из журнала." : "Прогноз учитывает длину слов и время озвучки.");
  }

  function renderJournal() {
    const items = state.journal.slice(0,journalLimit).map(row => {
      const li = document.createElement("li");
      const time = document.createElement("time");
      time.dateTime = new Date(row.at).toISOString();
      time.textContent = dates.format(row.at);
      li.append(time, " · " + course.chapters[row.chapter].title + " · +" +
        number(row.words) + " слов · " + duration(row.seconds));
      return li;
    });
    if (!items.length) {
      const li = document.createElement("li");
      li.textContent = "Записи появятся после первого нажатия «Зачесть».";
      items.push(li);
    }
    $("log").replaceChildren(...items);
    $("more-log").hidden = state.journal.length <= journalLimit;
  }

  function render() {
    const item = entry();
    const chapter = activeChapter();
    $("chapter-title").textContent = chapter.title;
    const draw = fragment || nextFragment();
    const display = $("sentence");
    if (draw) {
      const {start,end,sentence} = draw;
      const highlight = document.createElement("mark");
      highlight.textContent = chapter.words.slice(start,end).join(" ");
      display.replaceChildren(chapter.words.slice(sentence.start,start).join(" ") + " ", highlight,
        " " + chapter.words.slice(end,sentence.end).join(" "));
      const label = sentence.kind === "title" ? "Заголовок главы" :
        sentence.kind === "subtitle" ? "Подзаголовок" : chapter.parts[sentence.section].title + " · абзац " + sentence.paragraph;
      $("part").textContent = label + " · слово " + number(start + 1);
    } else {
      display.textContent = "Конец главы";
      $("part").textContent = "Все фрагменты пройдены до конца текста";
    }
    $("voice").disabled = playing;
    $("preview-voice").disabled = playing || !voices.length;
    $("play").firstElementChild.textContent = playing ? "Поставить на паузу" :
      item.cursor === chapter.words.length ? "Вернуться к тексту" : item.cursor > 0 ? "Продолжить" : "Начать диктовку";
    const pending = pendingCount(item);
    $("mark").disabled = pending === 0;
    $("pending-count").textContent = pending ? "· " + number(pending) + " сл." : "";
    for (const [index, button] of [...$("chapters").children].entries()) {
      const info = state.chapters[index];
      const measure = course.chapters[index].words.length;
      const completed = doneCount(info);
      const subtitle = number(completed) + " / " + number(measure) + " слов";
      if (button.lastElementChild.textContent !== subtitle) button.lastElementChild.textContent = subtitle;
      button.setAttribute("aria-current", index === state.selected ? "true" : "false");
      button.tabIndex = index === state.selected ? 0 : -1;
    }
    renderStats();
    renderJournal();
  }

  function renderReader() {
    const chapter = activeChapter();
    const root = $("reader-body");
    root.replaceChildren();
    for (const part of chapter.parts) {
      const heading = document.createElement("h3");
      heading.textContent = part.title;
      root.append(heading);
      for (const text of part.paragraphs) {
        const paragraph = document.createElement("p");
        paragraph.textContent = text;
        root.append(paragraph);
      }
      const jump = document.createElement("button");
      jump.textContent = "Перейти к разделу";
      jump.setAttribute("aria-label", jump.textContent + " «" + part.title + "»");
      jump.onclick = () => {
        moveTo(part.start);
        $("chapter-title").focus();
      };
      root.append(jump);
    }
    const sources = document.createElement("p");
    sources.textContent = "Программа занятия · " + chapter.file + ".";
    root.append(sources);
    for (const [label, url] of chapter.sources) {
      const link = document.createElement("a");
      link.textContent = label;
      link.href = url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      const paragraph = document.createElement("p");
      paragraph.append(link);
      root.append(paragraph);
    }
  }

  function selectChapter(index, focus = false) {
    if (index !== state.selected) {
      sampleMode = false;
      pause();
      state.selected = index;
      save();
      renderReader();
      render();
      status("Готово к диктовке");
    }
    if (focus) {
      root.dataset.view = "desk";
      $("chapter-title").focus();
    }
  }

  $("chapters").replaceChildren();
  course.chapters.forEach((chapter, index) => {
    const button = document.createElement("button");
    button.className = "chapter";
    const title = document.createElement("span");
    title.textContent = chapter.title;
    button.append(title, document.createElement("small"));
    button.onclick = () => selectChapter(index, true);
    button.onkeydown = event => {
      if (!["ArrowDown","ArrowUp"].includes(event.key)) return;
      event.preventDefault();
      event.stopPropagation();
      const next = clamp(index + (event.key === "ArrowDown" ? 1 : -1), 0, course.chapters.length - 1);
      selectChapter(next);
      $("chapters").children[next].focus();
    };
    $("chapters").append(button);
  });

  function setPace(delta) {
    settings().pace = clamp(settings().pace + delta, 4, 90);
    save();
    renderStats();
  }
  $("slower").onclick = () => setPace(-1);
  $("faster").onclick = () => setPace(1);
  $("play").onclick = toggle;
  $("preview-voice").onclick = () => {
    const voice = voices.find(item => item.id === $("voice").value);
    if (!voice || playing) return;
    if (previewing) {
      pause();
      $("preview-status").textContent = "Проба остановлена.";
      return;
    }
    previewing = true;
    $("preview-voice").textContent = "Остановить пример";
    $("preview-status").textContent = "Воспроизводится пример.";
    const finish = message => {
      pause();
      $("preview-status").textContent = message;
    };
    watchdog = setTimeout(() => finish(voiceError(voice)), 25000);
    speaker.speak({
      text: "Восемьсот шестьдесят второй год. Восточные славяне. Древнерусское государство.",
      voice, rate: settings().rate,
      onEnd: () => finish("Пример завершён."),
      onError: () => finish(voiceError(voice)),
    });
  };
  $("mark").onclick = markWritten;
  $("more-log").onclick = () => { journalLimit += 12; renderJournal(); };
  root.querySelectorAll("[data-nav]").forEach(button => button.onclick = () => move(button.dataset.nav));
  $("show-chapters").onclick = () => {
    root.dataset.view = "chapters";
    $("chapters").children[state.selected].focus();
  };
  $("skip").onclick = () => {
    root.dataset.view = "desk";
    $("chapter-title").focus();
  };

  $("density").addEventListener("input", renderStats, { signal });

  function fillSettings() {
    for (const id of ["rate","size","density"]) $(id).value = settings()[id];
    for (const id of ["punct","measured","sentenceFirst"]) $(id).checked = settings()[id];
    voicesChanged();
  }
  for (const id of ["rate","size","density","voice","punct","measured","sentenceFirst"]) {
    $(id).onchange = () => {
      const control = $(id);
      if (id === "density" && (!control.validity.valid || !control.value)) {
        $("calibration").textContent = "Введите число от 20 до 350. Сейчас используется " + settings().density + ".";
        return;
      }
      settings()[id] = control.type === "checkbox" ? control.checked :
        id === "voice" ? control.value : Number(control.value);
      if (id === "density") settings().calibrated = false;
      save();
      render();
    };
  }

  $("sample-help").textContent = "Проба состоит из " + sample.words + " слов из начала первой главы. Запишите её и укажите, сколько строк она заняла.";
  $("start-sample").onclick = () => {
    pause();
    selectChapter(0, true);
    moveTo(sample.start);
    sampleMode = true;
    toggle();
  };
  $("page-calibration").onsubmit = event => {
    event.preventDefault();
    const used = $("sample-lines").valueAsNumber;
    const onPage = $("page-lines").valueAsNumber;
    const density = Math.round(sample.words / used * onPage);
    if (!Number.isFinite(density) || density < 20 || density > 350) {
      $("sample-result").textContent = "Проверьте число строк. Оценка должна попасть в диапазон от 20 до 350 слов на страницу.";
      return;
    }
    settings().density = density;
    settings().calibrated = true;
    $("density").value = density;
    const pages = Math.round(total / density);
    $("sample-result").textContent = "По вашему замеру около " + number(density) +
      " слов на странице. Весь конспект займёт примерно " + number(pages) + " стр., или " +
      number(Math.ceil(pages / 2)) + " листов при записи с двух сторон.";
    save();
    renderStats();
  };

  $("export").onclick = () => {
    tick();
    save();
    const data = {
      ...state,
      chapters:state.chapters.map((item, index) => ({
        ...item, title:course.chapters[index].title, totalWords:course.chapters[index].words.length,
        confirmedWords:doneCount(item)
      })),
      journal:state.journal.map(row => ({...row, title:course.chapters[row.chapter].title, date:new Date(row.at).toISOString()}))
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(data,null,2)], {type:"application/json"}));
    const link = document.createElement("a");
    link.href = url;
    link.download = "История — журнал и прогресс.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 3000);
  };
  $("import").onclick = () => $("backup").click();
  $("backup").onchange = async () => {
    const file = $("backup").files[0];
    $("backup").value = "";
    if (!file) return;
    let imported;
    try {
      if (file.size > 20000000) throw new Error("size");
      imported = decode(JSON.parse(await file.text()));
    } catch {
      $("storage-note").textContent = "Копия не открылась. Выберите JSON из приложения «История под диктовку».";
      return;
    }
    if (signal.aborted) return;
    if (!confirm("Заменить текущий журнал, позицию и настройки данными из резервной копии?")) return;
    pause();
    state = imported;
    storageNote = "Резервная копия загружена.";
    fillSettings();
    renderReader();
    render();
    save();
  };

  document.addEventListener("keydown", event => {
    if (event.defaultPrevented || event.isComposing || event.altKey || event.metaKey) return;
    if (event.ctrlKey && event.code === "Enter") {
      event.preventDefault();
      if (!event.repeat) markWritten();
      return;
    }
    if (event.ctrlKey || event.target.closest("input,select,textarea,[contenteditable=true]")) return;
    if (narrow.matches && root.dataset.view === "chapters") return;
    if (event.code === "Space" && event.target.closest("button,summary,a")) return;
    const code = event.code === "NumpadAdd" ? "Equal" : event.code === "NumpadSubtract" ? "Minus" : event.code;
    const button = root.querySelector('[data-key="' + CSS.escape(code) + '"]');
    if (button) {
      event.preventDefault();
      if (!event.repeat || ["Equal","Minus"].includes(code)) button.click();
    }
  }, { signal });

  window.addEventListener("pagehide", () => { pause(); if (!sampleMode) cloud.update(true); }, { signal });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && !playing) void cloud.resume();
    else if (!sampleMode) cloud.update(true);
  }, { signal });
  synth?.addEventListener("voiceschanged", voicesChanged, { signal });
  const clock = setInterval(() => {
    if (playing) {
      tick();
      renderStats();
      save();
    }
  }, 1000);

  fillSettings();
  loadNeuralVoices();
  void cloud.load();
  renderReader();
  render();
  status("Готово к диктовке");
  $("storage-note").textContent = storageNote;

  return () => {
    listeners.abort();
    cloud.close();
    clearInterval(clock);
    if (playing || previewing) pause();
  };
}
