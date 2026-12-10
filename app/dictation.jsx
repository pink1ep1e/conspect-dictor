'use client';

import { useEffect, useRef } from 'react';
import { mountDictation } from './dictation-engine';

export default function Dictation() {
  const root = useRef(null);

  useEffect(() => mountDictation(root.current), []);

  return (
    <div ref={root} id="dictation" data-view="desk">
      <a className="skip" href="#chapter-title" id="skip">Перейти к диктовке</a>
      <header className="top">
        <p className="masthead" id="edition">13 глав · 209 разделов</p>
      </header>
      <main>
      <aside className="panel" aria-labelledby="toc-title">
      <h2 id="toc-title" tabIndex="-1">Главы</h2>
      <nav id="chapters" aria-label="Главы конспекта"></nav>
      </aside>
      <section id="desk" aria-labelledby="chapter-title">
        <article className="panel player">
          <button className="mobile" id="show-chapters">‹ Выбрать главу</button>
          <h1 tabIndex="-1" id="chapter-title">II. Восточные славяне до призвания Рюрика</h1>
          <progress id="progress" aria-label="Прогресс записи главы"></progress>
          <p id="count"></p>
          <div className="stats">
            <div className="stat"><span>Время письма</span><strong id="elapsed"></strong></div>
            <div className="stat"><span>До конца главы</span><strong id="chapter-eta"></strong></div>
            <div className="stat"><span>До конца конспекта</span><strong id="total-eta"></strong></div>
          </div>
          <div className="reading">
            <p id="part"></p>
            <p id="sentence">Восточные славяне до призвания Рюрика</p>
            <div className="dictation-status">
              <p id="status" role="status"></p> <span id="pause-seconds" aria-hidden="true"></span>
            </div>
          </div>
          <div className="controls primary-controls">
            <button id="play" className="primary" data-key="Space"><span>Начать диктовку</span><kbd>Пробел</kbd></button>
            <button id="mark" disabled data-key="Ctrl+Enter">Зачесть <span id="pending-count"></span><kbd>Ctrl ↵</kbd></button>
          </div>
          <div className="controls navigation" aria-label="Перемещение по тексту">
            <button data-nav="word-back" data-key="ArrowLeft">Слово назад <kbd>←</kbd></button>
            <button data-nav="word-next" data-key="ArrowRight">Слово вперёд <kbd>→</kbd></button>
            <button data-nav="sentence-back" data-key="ArrowUp">Предложение назад <kbd>↑</kbd></button>
            <button data-nav="sentence-next" data-key="ArrowDown">Предложение вперёд <kbd>↓</kbd></button>
          </div>
          <div className="controls tempo" aria-label="Темп диктовки">
            <button id="slower" data-key="Minus">Медленнее <kbd>−</kbd></button>
            <output id="pace-label" aria-live="polite"></output>
            <button id="faster" data-key="Equal">Быстрее <kbd>+</kbd></button>

          </div>
        </article>
        <details className="panel">
          <summary>Настроить диктовку и прогноз</summary>
          <div className="detail-body">
            <div className="form">
              <label className="field">Русский голос <select id="voice"></select></label>
              <label className="field">Скорость голоса <select id="rate"><option value="0.8">0,8×</option><option value="0.9">0,9×</option><option value="1">1×</option><option value="1.1">1,1×</option></select></label>
              <label className="field">До скольких слов во фрагменте <select id="size"><option>1</option><option>2</option><option>3</option><option>4</option><option>5</option><option>6</option></select></label>
              <label className="field">Слов на стороне тетради <input id="density" type="number" min="20" max="350" step="1" inputMode="numeric" /></label>
              <label className="choice"><input id="punct" type="checkbox" /> Произносить знаки препинания</label>
              <label className="choice"><input id="sentenceFirst" type="checkbox" /> Сначала читать предложение целиком</label>
              <label className="choice"><input id="measured" type="checkbox" /> Прогноз по журналу</label>
            </div>
            <div className="controls">
              <button id="preview-voice" type="button">Прослушать пример</button>
              <p className="help" id="preview-status" role="status"></p>
            </div>
            <p className="help" id="voice-note"></p>
            <p className="help" id="calibration"></p>
            <p className="help">Темп определяет паузу после озвучки. Длинные слова и числа получают больше времени. Приложение старается держать даты и связанные слова вместе. Скорость голоса меняет только произношение.</p>
          </div>
        </details>
        <details className="panel">
          <summary>Оценить объём по своему почерку</summary>
          <div className="detail-body">
            <p id="sample-help" className="help"></p>
            <button id="start-sample" type="button">Продиктовать пробный фрагмент</button>
            <form className="calibration-form" id="page-calibration">
              <div className="form">
                <label className="field">Сколько строк заняла проба <input id="sample-lines" type="number" min="1" max="200" inputMode="numeric" required /></label>
                <label className="field">Сколько строк на одной стороне <input id="page-lines" type="number" min="1" max="100" inputMode="numeric" required /></label>
              </div>
              <button type="submit">Рассчитать число страниц</button>
              <p id="sample-result" className="help" role="status"></p>
            </form>
            <p className="help">Одна исписанная сторона считается одной страницей. В одном листе две стороны.</p>
          </div>
        </details>
        <details className="panel">
          <summary>Посмотреть журнал записи</summary>
          <div className="detail-body">
            <p id="audit-summary"></p>
            <p className="help">«Зачесть» добавляет озвученные фрагменты текущей главы. Повторы не увеличивают число записанных слов. Таймер идёт во время диктовки и пауз для письма между фрагментами.</p>
            <div className="controls">
              <button id="export">Скачать журнал и прогресс</button>
              <button id="import">Загрузить резервную копию</button>
              <input id="backup" type="file" accept=".json,application/json" hidden />
            </div>
            <p className="help" id="storage-note" role="status"></p>
            <p className="help" id="sync-note" role="status">Загружаем прогресс…</p>
            <ol className="log" id="log"></ol>
            <button id="more-log" hidden>Показать ещё записи</button>
          </div>
        </details>
        <details className="panel" id="reader">
          <summary>Открыть текст главы и источники</summary>
          <div className="detail-body reader" id="reader-body"></div>
        </details>
      </section>
      </main>
    </div>
  );
}
