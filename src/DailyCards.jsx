import { useEffect, useRef, useState } from 'react';
import { api } from './api.js';

function hourKeyNow() {
  return Math.floor(Date.now() / 3_600_000);
}

export default function DailyCards({ open, onClose, hourKey = null, hourLabel = 'This hour' }) {
  const [index, setIndex] = useState(0);
  const [cards, setCards] = useState(null);
  const [study, setStudy] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const touchX = useRef(null);
  const hourRef = useRef(null);
  const lastRef = useRef(0);

  useEffect(() => {
    if (!open) return undefined;
    let cancelled = false;
    const selectedHour = hourKey ?? hourKeyNow();
    hourRef.current = selectedHour;
    setIndex(0);
    setError('');
    setStudy(null);
    setLoading(true);
    api
      .dailyCards(selectedHour)
      .then((payload) => {
        if (cancelled || hourRef.current !== selectedHour) return;
        setCards(payload);
        setLoading(false);
        return api.dailyStudy(selectedHour).then((notes) => {
          if (!cancelled && hourRef.current === selectedHour) setStudy(notes);
        });
      })
      .catch((err) => {
        if (cancelled) return;
        setCards(null);
        setError(err.message || 'The daily cards could not be loaded.');
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, hourKey]);

  useEffect(() => {
    if (!open) return undefined;
    function onKey(event) {
      if (event.key === 'Escape') onClose();
      if (event.key === 'ArrowRight') setIndex((value) => Math.min(lastRef.current, value + 1));
      if (event.key === 'ArrowLeft') setIndex((value) => Math.max(0, value - 1));
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const list = cards?.cards || [];
  const card = list[index] || null;
  const last = Math.max(0, list.length - 1);
  lastRef.current = last;

  function go(next) {
    setIndex(Math.max(0, Math.min(last, next)));
  }

  return (
    <div className="daily-back" role="presentation" onClick={onClose}>
      <section
        className="daily-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="daily-title"
        onClick={(event) => event.stopPropagation()}
        onTouchStart={(event) => {
          touchX.current = event.changedTouches[0]?.clientX ?? null;
        }}
        onTouchEnd={(event) => {
          if (touchX.current == null) return;
          const delta = (event.changedTouches[0]?.clientX ?? touchX.current) - touchX.current;
          touchX.current = null;
          if (delta < -40) go(index + 1);
          if (delta > 40) go(index - 1);
        }}
      >
        <header className="daily-head">
          <div>
            <div className="tiny">{card?.id === 'hadith' ? 'Today' : (hourLabel || 'This hour')}</div>
            <h3 id="daily-title">{card?.title || 'Daily cards'}</h3>
          </div>
          <button className="btn btn-ghost" onClick={onClose}>Close</button>
        </header>

        {loading && <p className="daily-status">Loading this hour&apos;s cards…</p>}
        {error && (
          <div className="daily-status">
            <p>{error}</p>
            <button
              className="btn btn-primary"
              onClick={() => {
                const selectedHour = hourKey ?? hourKeyNow();
                setError('');
                setLoading(true);
                api
                  .dailyCards(selectedHour)
                  .then((payload) => {
                    setCards(payload);
                    setLoading(false);
                    return api.dailyStudy(selectedHour).then(setStudy);
                  })
                  .catch((err) => {
                    setError(err.message || 'The daily cards could not be loaded.');
                    setLoading(false);
                  });
              }}
            >
              Try again
            </button>
          </div>
        )}

        {card && (
          <div className="daily-viewport">
            <div className="daily-track" style={{ transform: `translateX(-${index * 100}%)` }}>
              {list.map((item) => (
                <article className="daily-card" key={item.id}>
                  <CardBody card={item} study={study} />
                </article>
              ))}
            </div>
          </div>
        )}

        <footer className="daily-foot">
          <button className="btn btn-ghost" onClick={() => go(index - 1)} disabled={index === 0 || !card}>
            Previous
          </button>
          <div className="daily-dots" aria-hidden="true">
            {(list.length ? list : [0, 1, 2, 3, 4]).map((item, dot) => (
              <button
                key={item.id || dot}
                className={dot === index ? 'on' : ''}
                aria-label={`Card ${dot + 1}`}
                onClick={() => go(dot)}
                disabled={!card}
              />
            ))}
          </div>
          <button className="btn btn-primary" onClick={() => (index === last ? onClose() : go(index + 1))} disabled={!card}>
            {index === last ? 'Done' : 'Next'}
          </button>
        </footer>
      </section>
    </div>
  );
}

function CardBody({ card, study }) {
  if (card.id === 'baqarah') {
    return (
      <div className="daily-body">
        <p className="daily-source">Sahih International</p>
        {card.ayahs.map((ayah) => (
          <AyahBlock key={ayah.ayah} ayah={ayah} />
        ))}
      </div>
    );
  }
  if (card.id === 'ayah') {
    return (
      <div className="daily-body">
        <p className="daily-source">
          {card.surahName} {card.surah}:{card.ayah} · {card.translationSource}
        </p>
        <AyahBlock ayah={card} />
        <section className="daily-tafsir">
          <h4>Tafsir</h4>
          <p className="daily-arabic" dir="rtl" lang="ar">{card.tafsir}</p>
          <p className="daily-source">{card.tafsirSource}</p>
        </section>
        <section className="daily-note">
          <h4>Study note</h4>
          <p>{study?.ayahStudy || (study ? 'The sourced tafsir is shown above.' : 'Preparing a short study note…')}</p>
        </section>
      </div>
    );
  }
  if (card.id === 'hifz') {
    return (
      <div className="daily-body">
        <p className="daily-source">
          Surah {card.name} · {card.ayahCount} ayahs · {card.translationSource}
        </p>
        <p className="daily-arabic daily-surah-name" dir="rtl" lang="ar">{card.arabicName}</p>
        {card.number !== 9 && <p className="daily-arabic" dir="rtl" lang="ar">بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ</p>}
        {card.ayahs.map((ayah) => (
          <AyahBlock key={ayah.ayah} ayah={ayah} />
        ))}
        <section className="daily-note">
          <h4>Memorization note</h4>
          <p>{study?.hifzNote || (study ? 'Read each ayah, then cover the translation and recite it.' : 'Preparing a short memorization note…')}</p>
        </section>
      </div>
    );
  }
  if (card.id === 'hadith') {
    return (
      <div className="daily-body">
        <p className="daily-source">
          {card.collection} · Hadith {card.number}
          {card.section ? ` · ${card.section}` : ''}
          {card.translationSource ? ` · ${card.translationSource}` : ''}
        </p>
        <section className="daily-ayah">
          {(card.parts?.length ? card.parts : [{ number: card.number, arabic: card.arabic, translation: card.translation }]).map((part, index, parts) => (
            <div className="daily-hadith-part" key={`${part.number}-${index}`}>
              {parts.length > 1 && <p className="daily-ayah-no">Part {index + 1} · Hadith {part.number}</p>}
              <p className="daily-arabic" dir="rtl" lang="ar">{part.arabic}</p>
              <p className="daily-translation">{part.translation}</p>
            </div>
          ))}
        </section>
        <section className="daily-note">
          <h4>Explanation</h4>
          <p>{study?.hadithStudy || (study ? 'The translation above is what this hadith states.' : 'Preparing a short explanation…')}</p>
        </section>
      </div>
    );
  }
  const duas = card.duas || [card];
  return (
    <div className="daily-body">
      {duas.map((dua) => (
        <section className="daily-dua" key={dua.id || dua.school}>
          <p className="daily-source">{dua.school}</p>
          <p className="daily-arabic" dir="rtl" lang="ar">{dua.arabic}</p>
          <p className="daily-translit">{dua.transliteration}</p>
          <p className="daily-translation">{dua.translation}</p>
          {dua.source && <p className="daily-source">{dua.source}</p>}
        </section>
      ))}
    </div>
  );
}

function AyahBlock({ ayah }) {
  return (
    <section className="daily-ayah">
      <p className="daily-ayah-no">{ayah.ayah}</p>
      <p className="daily-arabic" dir="rtl" lang="ar">{ayah.arabic}</p>
      <p className="daily-translation">{ayah.translation}</p>
    </section>
  );
}
