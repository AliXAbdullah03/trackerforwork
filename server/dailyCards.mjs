import crypto from 'node:crypto';

const QURAN_BASE = 'https://api.alquran.cloud/v1';
const ARABIC = 'quran-uthmani';
const TRANSLATION = 'en.sahih';
const TAFSIR = 'ar.muyassar';
const TOTAL_AYAHS = 6236;
const BAQARAH_CLOSE = new Set(['2:285', '2:286']);
const HIFZ_SURAHS = [87, 93, 94, 95, 97, 99, 102, 103, 105, 106, 107, 108, 109, 110, 111, 112, 113, 114];
const BISMILLAH = /^بِسْمِ\s+ٱللَّهِ\s+ٱلرَّحْمَٰنِ\s+ٱلرَّحِيمِ\s*/;

const QUNOOT = {
  title: 'Dua-e-Qunoot',
  duas: [
    {
      id: 'hanafi',
      school: 'Hanafi wording, recited standing in Witr',
      arabic:
        'اللَّهُمَّ إِنَّا نَسْتَعِينُكَ وَنَسْتَغْفِرُكَ، وَنُؤْمِنُ بِكَ وَنَتَوَكَّلُ عَلَيْكَ، وَنُثْنِي عَلَيْكَ الْخَيْرَ، وَنَشْكُرُكَ وَلَا نَكْفُرُكَ، وَنَخْلَعُ وَنَتْرُكُ مَنْ يَفْجُرُكَ، اللَّهُمَّ إِيَّاكَ نَعْبُدُ، وَلَكَ نُصَلِّي وَنَسْجُدُ، وَإِلَيْكَ نَسْعَى وَنَحْفِدُ، وَنَرْجُو رَحْمَتَكَ وَنَخْشَى عَذَابَكَ، إِنَّ عَذَابَكَ بِالْكُفَّارِ مُلْحِقٌ',
      transliteration:
        "Allahumma inna nasta'inuka wa nastaghfiruka, wa nu'minu bika wa natawakkalu 'alayka, wa nuthni 'alaykal-khayr, wa nashkuruka wa la nakfuruka, wa nakhla'u wa natruku man yafjuruka. Allahumma iyyaka na'budu, wa laka nusalli wa nasjudu, wa ilayka nas'a wa nahfidu, wa narju rahmataka wa nakhsha 'adhabaka, inna 'adhabaka bil-kuffari mulhiq.",
      translation:
        'O Allah, we seek Your help and ask for Your forgiveness. We believe in You and rely on You. We praise You for all good. We thank You and do not deny You. We cast off and leave whoever disobeys You. O Allah, You alone we worship. To You we pray and prostrate. To You we hasten and strive. We hope for Your mercy and fear Your punishment. Indeed, Your punishment reaches the disbelievers.'
    },
    {
      id: 'hasan',
      school: 'The wording the Prophet taught al-Hasan ibn Ali for Witr',
      source: 'Sunan Abi Dawud 1425 and Jami at-Tirmidhi 464. The phrase “and none is honored whom You oppose” is reported in some narrations of this dua.',
      arabic:
        'اللَّهُمَّ اهْدِنِي فِيمَنْ هَدَيْتَ، وَعَافِنِي فِيمَنْ عَافَيْتَ، وَتَوَلَّنِي فِيمَنْ تَوَلَّيْتَ، وَبَارِكْ لِي فِيمَا أَعْطَيْتَ، وَقِنِي شَرَّ مَا قَضَيْتَ، فَإِنَّكَ تَقْضِي وَلَا يُقْضَى عَلَيْكَ، إِنَّهُ لَا يَذِلُّ مَنْ وَالَيْتَ، وَلَا يَعِزُّ مَنْ عَادَيْتَ، تَبَارَكْتَ رَبَّنَا وَتَعَالَيْتَ',
      transliteration:
        "Allahumma ihdini fiman hadayt, wa 'afini fiman 'afayt, wa tawallani fiman tawallayt, wa barik li fima a'tayt, wa qini sharra ma qadayt, fa innaka taqdi wa la yuqda 'alayk, innahu la yadhillu man walayt, wa la ya'izzu man 'adayt, tabarakta rabbana wa ta'alayt.",
      translation:
        'O Allah, guide me among those You have guided, grant me well-being among those You have granted well-being, take me into Your care among those You have taken into Your care, bless me in what You have given, and protect me from the evil of what You have decreed. You decree, and none can decree against You. Whoever You befriend is never humiliated, and whoever You oppose is never honored. Blessed are You, our Lord, and exalted.'
    }
  ]
};

const HADITH_CDN = 'https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1';
const HADITH_FALLBACK = 'https://raw.githubusercontent.com/fawazahmed0/hadith-api/1';
const HADITH_COLLECTIONS = [
  {
    id: 'bukhari',
    name: 'Sahih al-Bukhari',
    arabic: 'ara-bukhari',
    english: 'eng-bukhari',
    translationSource: 'Muhsin Khan'
  },
  {
    id: 'muslim',
    name: 'Sahih Muslim',
    arabic: 'ara-muslim',
    english: 'eng-muslim',
    translationSource: 'Abdul Hamid Siddiqui'
  }
];

const cardCache = new Map();
const studyCache = new Map();
const cardInflight = new Map();
const studyInflight = new Map();
const hadithEditionCache = new Map();

export function currentHourKey(now = Date.now()) {
  return Math.floor(now / 3_600_000);
}

function seededIndex(hourKey, label, max) {
  const hash = crypto.createHash('sha256').update(`${hourKey}:${label}`).digest();
  return hash.readUInt32BE(0) % max;
}

function remember(cache, key, value) {
  cache.set(key, value);
  if (cache.size > 6) {
    const oldest = cache.keys().next().value;
    cache.delete(oldest);
  }
  return value;
}

async function fetchJson(url, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`Quran source returned ${res.status}`);
    const body = await res.json();
    if (body?.status !== 'OK' || !body.data) throw new Error('Quran source returned an unexpected response');
    return body.data;
  } finally {
    clearTimeout(timer);
  }
}

function editionMap(rows) {
  const map = {};
  for (const row of rows || []) {
    if (row?.edition?.identifier) map[row.edition.identifier] = row;
  }
  return map;
}

function cleanArabic(text, stripBismillah) {
  const value = String(text || '').trim();
  if (!stripBismillah) return value;
  return value.replace(BISMILLAH, '').trim() || value;
}

async function fetchAyah(reference, editions) {
  const data = await fetchJson(`${QURAN_BASE}/ayah/${reference}/editions/${editions}`, 12000);
  return editionMap(Array.isArray(data) ? data : [data]);
}

async function fetchSurah(number) {
  const data = await fetchJson(`${QURAN_BASE}/surah/${number}/editions/${ARABIC},${TRANSLATION}`, 12000);
  return editionMap(Array.isArray(data) ? data : [data]);
}

function ayahView(arabicRow, translationRow, stripBismillah = false) {
  return {
    surah: arabicRow.surah?.number,
    surahName: arabicRow.surah?.englishName || '',
    surahArabic: arabicRow.surah?.name || '',
    ayah: arabicRow.numberInSurah,
    arabic: cleanArabic(arabicRow.text, stripBismillah),
    translation: String(translationRow?.text || '').trim()
  };
}

async function pickRandomAyah(hourKey) {
  let number = 1 + seededIndex(hourKey, 'ayah', TOTAL_AYAHS);
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const editions = await fetchAyah(number, `${ARABIC},${TRANSLATION},${TAFSIR}`);
    const arabic = editions[ARABIC];
    if (!arabic) throw new Error('The random ayah could not be loaded.');
    const ref = `${arabic.surah?.number}:${arabic.numberInSurah}`;
    if (!BAQARAH_CLOSE.has(ref)) {
      return {
        ...ayahView(arabic, editions[TRANSLATION], arabic.numberInSurah === 1 && arabic.surah?.number !== 1 && arabic.surah?.number !== 9),
        tafsir: String(editions[TAFSIR]?.text || '').trim(),
        tafsirSource: 'Tafsir al-Muyassar',
        translationSource: 'Sahih International'
      };
    }
    number = number === TOTAL_AYAHS ? 1 : number + 1;
  }
  throw new Error('The random ayah could not be loaded.');
}

async function pickHifzSurah(hourKey) {
  const number = HIFZ_SURAHS[seededIndex(hourKey, 'hifz', HIFZ_SURAHS.length)];
  const editions = await fetchSurah(number);
  const arabic = editions[ARABIC];
  const translation = editions[TRANSLATION];
  if (!arabic?.ayahs?.length) throw new Error('The hifz surah could not be loaded.');
  const strip = number !== 1 && number !== 9;
  return {
    number,
    name: arabic.englishName,
    arabicName: arabic.name,
    ayahCount: arabic.ayahs.length,
    translationSource: 'Sahih International',
    ayahs: arabic.ayahs.map((ayah, index) => ({
      ayah: ayah.numberInSurah,
      arabic: cleanArabic(ayah.text, strip && index === 0),
      translation: String(translation?.ayahs?.[index]?.text || '').trim()
    }))
  };
}

function dubaiDay(hourKey) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dubai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date(hourKey * 3_600_000));
}

function seededDayIndex(day, label, max) {
  const hash = crypto.createHash('sha256').update(`${day}:${label}`).digest();
  return hash.readUInt32BE(0) % max;
}

async function fetchHadithJson(path, timeoutMs = 15000) {
  const urls = [
    `${HADITH_CDN}/${path}.min.json`,
    `${HADITH_CDN}/${path}.json`,
    `${HADITH_FALLBACK}/${path}.min.json`,
    `${HADITH_FALLBACK}/${path}.json`
  ];
  let lastError = null;
  for (const url of urls) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, { signal: controller.signal });
      if (!res.ok) throw new Error(`Hadith source returned ${res.status}`);
      return await res.json();
    } catch (err) {
      lastError = err;
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError || new Error('The daily hadith could not be loaded.');
}

async function hadithEdition(edition) {
  if (hadithEditionCache.has(edition)) return hadithEditionCache.get(edition);
  const payload = await fetchHadithJson(`editions/${edition}`, 25000);
  const rows = [];
  const byNumber = new Map();
  for (const item of payload.hadiths || []) {
    if (item?.hadithnumber == null) continue;
    const row = {
      number: item.hadithnumber,
      text: String(item.text || '').trim(),
      book: item.reference?.book ?? null
    };
    rows.push(row);
    byNumber.set(String(row.number), row);
  }
  if (!rows.length) throw new Error('The daily hadith list could not be loaded.');
  const editionData = {
    rows,
    byNumber,
    sections: payload.metadata?.sections || payload.metadata?.section || {}
  };
  hadithEditionCache.set(edition, editionData);
  return editionData;
}

function translationMissing(english) {
  const text = String(english || '').trim();
  if (!text) return true;
  const lower = text.toLowerCase();
  if (lower.includes('not translated')) return true;
  return /^(see (previous|hadith|translation)|as above\b|narration about the chain)/.test(lower);
}

function pointsForward(english) {
  return /see (the )?(next|following) hadith/i.test(english || '');
}

function hadithDependsOnAnother(english, arabic) {
  const text = String(english || '').trim();
  const arabicText = String(arabic || '').trim();
  if (!text || !arabicText) return true;
  const lower = text.toLowerCase();
  if (translationMissing(text)) return true;
  if (pointsForward(text) || /continued from above|see (the )?previous hadith/i.test(text)) return true;
  if (text.length < 180 && /see hadith/i.test(text) && !/^narrated\b/i.test(text)) return true;
  if (/\bas above\b|\babove mentioned\b|\bthe same as no\.?\b|\bsimilarly--as\b|\(as above/i.test(text)) return true;
  if (text.length < 280 && /\blike this\b|\bmentioned above\b|\bsame authorit/i.test(text)) return true;
  if (/^(the same hadith|the same narrator|the same narration|the above hadith|a similar hadith|a hadith like|this hadith has been|this hadith has also|this hadith is|another hadith similar)\b/i.test(text)) {
    return true;
  }
  if (
    text.length < 420 &&
    /(same hadith|above hadith|similar hadith|hadith like this|this hadith has been|purport of the hadith|narrated the hadith|different chain|another chain|same chain|like the one narrated|with this addition|with the addition|narrated it on the same)/i.test(text)
  ) {
    return true;
  }
  if (text.length < 220 && /\badded:/i.test(text) && !/^narrated\b/i.test(text)) return true;
  if (/(وساق الحديث|وساقوا الحديث|فاقتص الحديث|كنحو حديث)/.test(arabicText)) return true;
  if (/^(وبإسناده|وبهذا الإسناد)/.test(arabicText)) return true;
  if (arabicText.length < 280 && text.length < 200 && /(نحوه|مثله|بهذا|بذلك)/.test(arabicText)) return true;
  return false;
}

function neighborIndex(rows, arabic, index, direction) {
  for (let cursor = index + direction; cursor >= 0 && cursor < rows.length; cursor += direction) {
    const english = rows[cursor].text;
    const arabicText = arabic.byNumber.get(String(rows[cursor].number))?.text || '';
    if (english || arabicText) return cursor;
  }
  return -1;
}

function hadithNumberLabel(parts) {
  if (parts.length === 1) return parts[0].number;
  return `${parts[0].number}–${parts[parts.length - 1].number}`;
}

async function assembleHadith(collection, number, day) {
  const [english, arabic] = await Promise.all([
    hadithEdition(collection.english),
    hadithEdition(collection.arabic)
  ]);
  const index = english.rows.findIndex((row) => String(row.number) === String(number));
  if (index < 0) return null;
  const arabicOf = (rowIndex) => arabic.byNumber.get(String(english.rows[rowIndex].number))?.text || '';
  const dependsAt = (rowIndex) => hadithDependsOnAnother(english.rows[rowIndex].text, arabicOf(rowIndex));
  const usableAnchor = (rowIndex) =>
    Boolean(english.rows[rowIndex].text) &&
    Boolean(arabicOf(rowIndex)) &&
    !translationMissing(english.rows[rowIndex].text) &&
    !hadithDependsOnAnother(english.rows[rowIndex].text, arabicOf(rowIndex));

  if (!english.rows[index].text || !arabicOf(index) || /not translated/i.test(english.rows[index].text)) return null;

  let start = index;
  const leansForward = pointsForward(english.rows[index].text);
  if (!usableAnchor(index) && !leansForward) {
    let cursor = index;
    let found = false;
    while (cursor > 0) {
      const previous = neighborIndex(english.rows, arabic, cursor, -1);
      if (previous < 0) break;
      cursor = previous;
      if (usableAnchor(cursor)) {
        start = cursor;
        found = true;
        break;
      }
    }
    if (!found) return null;
  }

  while (start > 0) {
    const previous = neighborIndex(english.rows, arabic, start, -1);
    if (previous < 0 || !pointsForward(english.rows[previous].text)) break;
    start = previous;
  }

  let end = index;
  while (end < english.rows.length - 1) {
    const next = neighborIndex(english.rows, arabic, end, 1);
    if (next < 0) break;
    const currentEnglish = english.rows[end].text;
    const includeNext = dependsAt(next) || pointsForward(currentEnglish);
    if (!includeNext) break;
    end = next;
  }

  const parts = [];
  for (let cursor = start; cursor <= end; cursor += 1) {
    const row = english.rows[cursor];
    const arabicText = arabicOf(cursor);
    if (!row.text && !arabicText) continue;
    if (!arabicText) return null;
    if (/not translated/i.test(row.text)) return null;
    parts.push({
      number: row.number,
      arabic: arabicText,
      translation: row.text || 'The source translation for this part is missing.'
    });
  }
  if (!parts.length || parts.length > 12 || translationMissing(parts[0].translation)) return null;

  const book = english.rows[start].book;
  const translation = parts
    .map((part) => (parts.length === 1 ? part.translation : `Hadith ${part.number}: ${part.translation}`))
    .join('\n\n');
  return {
    id: 'hadith',
    title: 'Hadith for today',
    day,
    collection: collection.name,
    number: hadithNumberLabel(parts),
    book,
    section: english.sections?.[String(book)] || '',
    arabic: parts.map((part) => part.arabic).join('\n\n'),
    translation,
    translationSource: collection.translationSource,
    parts,
    complete: true
  };
}

async function pickDailyHadith(hourKey) {
  const day = dubaiDay(hourKey);
  const collection = HADITH_COLLECTIONS[seededDayIndex(day, 'collection', HADITH_COLLECTIONS.length)];
  const english = await hadithEdition(collection.english);
  const numbers = english.rows.filter((row) => row.text).map((row) => row.number);
  if (!numbers.length) throw new Error('The daily hadith list could not be loaded.');
  const start = seededDayIndex(day, 'hadith', numbers.length);
  for (let attempt = 0; attempt < 16; attempt += 1) {
    const number = numbers[(start + attempt) % numbers.length];
    const hadith = await assembleHadith(collection, number, day);
    if (hadith) return hadith;
  }
  throw new Error('The daily hadith could not be loaded.');
}

export function sameHadithText(before, after) {
  return Boolean(before && after && before.arabic === after.arabic && before.translation === after.translation);
}

export function hadithCardReady(card) {
  return Boolean(card?.complete && Array.isArray(card.parts) && card.parts.length);
}

export async function withDailyHadith(payload, hourKey = payload?.hourKey) {
  if (!payload || !Array.isArray(payload.cards)) return payload;
  const existing = payload.cards.find((card) => card.id === 'hadith');
  if (hadithCardReady(existing)) return payload;
  const hadith = await pickDailyHadith(hourKey);
  const cards = existing
    ? payload.cards.map((card) => (card.id === 'hadith' ? hadith : card))
    : [...payload.cards, hadith];
  if (!sameHadithText(existing, hadith)) studyCache.delete(hourKey);
  return { ...payload, cards };
}

async function buildCards(hourKey) {
  const [ayah285, ayah286, randomAyah, hifz, hadith] = await Promise.all([
    fetchAyah('2:285', `${ARABIC},${TRANSLATION}`),
    fetchAyah('2:286', `${ARABIC},${TRANSLATION}`),
    pickRandomAyah(hourKey),
    pickHifzSurah(hourKey),
    pickDailyHadith(hourKey)
  ]);
  if (!ayah285[ARABIC] || !ayah286[ARABIC]) throw new Error('The closing ayahs of Surah Al-Baqarah could not be loaded.');
  return {
    hourKey,
    nextHourAt: (hourKey + 1) * 3_600_000,
    cards: [
      {
        id: 'baqarah',
        title: 'Last two ayahs of Surah Al-Baqarah',
        translationSource: 'Sahih International',
        ayahs: [
          ayahView(ayah285[ARABIC], ayah285[TRANSLATION]),
          ayahView(ayah286[ARABIC], ayah286[TRANSLATION])
        ]
      },
      {
        id: 'ayah',
        title: 'Ayah for this hour',
        ...randomAyah
      },
      {
        id: 'hifz',
        title: 'Small surah to memorize',
        ...hifz
      },
      {
        id: 'qunoot',
        ...QUNOOT
      },
      hadith
    ]
  };
}

export async function getDailyCards(hourKey = currentHourKey()) {
  if (cardCache.has(hourKey)) {
    const cached = cardCache.get(hourKey);
    const hadith = cached?.cards?.find((card) => card.id === 'hadith');
    if (hadithCardReady(hadith)) return cached;
    const upgraded = await withDailyHadith(cached, hourKey);
    return remember(cardCache, hourKey, upgraded);
  }
  if (cardInflight.has(hourKey)) return cardInflight.get(hourKey);
  const pending = buildCards(hourKey)
    .then((payload) => remember(cardCache, hourKey, payload))
    .finally(() => cardInflight.delete(hourKey));
  cardInflight.set(hourKey, pending);
  return pending;
}

function nvidiaConfig() {
  const key = String(process.env.NVIDIA_API_KEY || '').trim();
  if (!key) return null;
  return {
    key,
    url: String(process.env.NVIDIA_API_URL || 'https://integrate.api.nvidia.com/v1/chat/completions').trim(),
    model: String(process.env.NVIDIA_MODEL || 'thinkingmachines/inkling-2-mini').trim(),
    maxTokens: Number(process.env.NVIDIA_MAX_TOKENS || 1024) || 1024,
    temperature: Number(process.env.NVIDIA_TEMPERATURE ?? 1),
    topP: Number(process.env.NVIDIA_TOP_P ?? 1),
    reasoningEffort: String(process.env.NVIDIA_REASONING_EFFORT || 'high').trim()
  };
}

function readMessageText(message) {
  const content = message?.content;
  if (typeof content === 'string' && content.trim()) return content.trim();
  if (Array.isArray(content)) {
    const joined = content.map((part) => (typeof part === 'string' ? part : part?.text || '')).join('').trim();
    if (joined) return joined;
  }
  return '';
}

function parseStudy(text) {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  try {
    const parsed = JSON.parse(text.slice(start, end + 1));
    const ayahStudy = String(parsed.ayahStudy || '').trim();
    const hifzNote = String(parsed.hifzNote || '').trim();
    const hadithStudy = String(parsed.hadithStudy || '').trim();
    if (!ayahStudy && !hifzNote && !hadithStudy) return null;
    return { ayahStudy, hifzNote, hadithStudy };
  } catch {
    return null;
  }
}

async function requestNvidia(config, cards, maxTokens) {
  const ayah = cards.cards.find((card) => card.id === 'ayah');
  const hifz = cards.cards.find((card) => card.id === 'hifz');
  const hadith = cards.cards.find((card) => card.id === 'hadith');
  const payload = {
    model: config.model,
    stream: false,
    max_tokens: maxTokens,
    temperature: config.temperature,
    top_p: config.topP,
    reasoning_effort: config.reasoningEffort,
    messages: [
      {
        role: 'system',
        content:
          'You write short English study notes for a Muslim reader. Use only the Arabic, translation, and tafsir supplied in the user message. Do not invent Quran wording, hadith, legal rulings, or tafsir that is not supported by the supplied text. Reply with one JSON object and no other keys.'
      },
      {
        role: 'user',
        content: JSON.stringify({
          task: 'Reply with exactly {"ayahStudy":"...","hifzNote":"...","hadithStudy":"..."}. ayahStudy: 2 or 3 sentences explaining the ayah from the supplied translation and Tafsir al-Muyassar. hifzNote: 2 sentences on the meaning of the surah and one memorization cue taken from the supplied ayahs. hadithStudy: 3 or 4 sentences stating only what the supplied hadith says, including who narrated it if the translation says so. If more than one part is supplied, state what those parts say together. Do not add other hadiths, legal rulings, or details missing from the supplied hadith. Do not comment on the translation. If a supplied text is missing, say that the note is limited to the translation.',
          ayah: {
            reference: `${ayah.surahName} ${ayah.surah}:${ayah.ayah}`,
            arabic: ayah.arabic,
            translation: ayah.translation,
            tafsirArabic: ayah.tafsir
          },
          surah: {
            name: hifz.name,
            ayahs: hifz.ayahs.map((item) => ({ ayah: item.ayah, arabic: item.arabic, translation: item.translation }))
          },
          hadith: hadith ? {
            reference: `${hadith.collection} ${hadith.number}`,
            arabic: hadith.arabic,
            translation: hadith.translation
          } : null
        })
      }
    ]
  };

  let lastError = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 60000);
    try {
      const res = await fetch(config.url, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${config.key}`,
          'Content-Type': 'application/json',
          Accept: 'application/json'
        },
        body: JSON.stringify(payload)
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        const detail = JSON.stringify(body).replace(/nvapi-[A-Za-z0-9_-]+/g, '[redacted]').slice(0, 300);
        console.error('NVIDIA request failed:', res.status, detail);
        const err = new Error(`NVIDIA returned ${res.status}`);
        err.status = res.status;
        throw err;
      }
      const choice = body?.choices?.[0] || {};
      return {
        text: readMessageText(choice.message),
        finishReason: choice.finish_reason || ''
      };
    } catch (err) {
      lastError = err;
      if (err.status !== 503 || attempt === 2) throw err;
      await new Promise((resolve) => setTimeout(resolve, 1500 * (attempt + 1)));
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError;
}

async function buildStudy(hourKey) {
  const config = nvidiaConfig();
  if (!config) return { hourKey, used: false, ayahStudy: '', hifzNote: '' };
  const cards = await getDailyCards(hourKey);
  let result = await requestNvidia(config, cards, config.maxTokens);
  let parsed = parseStudy(result.text);
  if (!parsed && (result.finishReason === 'length' || !result.text)) {
    result = await requestNvidia(config, cards, Math.max(config.maxTokens * 2, 2048));
    parsed = parseStudy(result.text);
  }
  if (!parsed) return { hourKey, used: false, ayahStudy: '', hifzNote: '', hadithStudy: '' };
  return { hourKey, used: true, ayahStudy: parsed.ayahStudy || '', hifzNote: parsed.hifzNote || '', hadithStudy: parsed.hadithStudy || '' };
}

async function buildHadithStudy(hourKey) {
  const config = nvidiaConfig();
  if (!config) return '';
  const cards = await getDailyCards(hourKey);
  const hadith = cards.cards.find((card) => card.id === 'hadith');
  if (!hadith) return '';
  const payload = {
    model: config.model,
    stream: false,
    max_tokens: Math.max(config.maxTokens, 1024),
    temperature: config.temperature,
    top_p: config.topP,
    reasoning_effort: config.reasoningEffort,
    messages: [
      {
        role: 'system',
        content:
          'You explain a hadith in short English. Use only the Arabic and English supplied in the user message. Do not invent wording, other hadiths, legal rulings, or details that are not in the supplied text. Reply with one JSON object and no other keys.'
      },
      {
        role: 'user',
        content: JSON.stringify({
          task: 'Reply with exactly {"hadithStudy":"..."}. hadithStudy: 3 or 4 sentences stating only what this hadith says, including who narrated it if the translation says so. If more than one part is supplied, state what those parts say together. Do not comment on the translation, and do not add an ending that is not in the supplied text.',
          hadith: {
            reference: `${hadith.collection} ${hadith.number}`,
            arabic: hadith.arabic,
            translation: hadith.translation
          }
        })
      }
    ]
  };
  let result = await requestHadithNvidia(config, payload);
  let parsed = parseStudy(result.text);
  if (!parsed?.hadithStudy && (result.finishReason === 'length' || !result.text)) {
    result = await requestHadithNvidia(config, { ...payload, max_tokens: Math.max(config.maxTokens * 2, 2048) });
    parsed = parseStudy(result.text);
  }
  return parsed?.hadithStudy || '';
}

async function requestHadithNvidia(config, payload) {
  let lastError = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 60000);
    try {
      const res = await fetch(config.url, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${config.key}`,
          'Content-Type': 'application/json',
          Accept: 'application/json'
        },
        body: JSON.stringify(payload)
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        const detail = JSON.stringify(body).replace(/nvapi-[A-Za-z0-9_-]+/g, '[redacted]').slice(0, 300);
        console.error('NVIDIA request failed:', res.status, detail);
        const err = new Error(`NVIDIA returned ${res.status}`);
        err.status = res.status;
        throw err;
      }
      const choice = body?.choices?.[0] || {};
      return {
        text: readMessageText(choice.message),
        finishReason: choice.finish_reason || ''
      };
    } catch (err) {
      lastError = err;
      if (err.status !== 503 || attempt === 2) throw err;
      await new Promise((resolve) => setTimeout(resolve, 1500 * (attempt + 1)));
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError;
}

export async function withHadithStudy(study, hourKey = study?.hourKey) {
  if (study?.hadithStudy) return study;
  try {
    const hadithStudy = await buildHadithStudy(hourKey);
    if (!hadithStudy) return { ...study, hadithStudy: '' };
    return { ...study, hourKey, used: true, hadithStudy };
  } catch (err) {
    console.error('Daily hadith explanation unavailable:', err.message);
    return { ...study, hadithStudy: '' };
  }
}

export async function getDailyStudy(hourKey = currentHourKey()) {
  if (studyCache.has(hourKey)) {
    const cached = studyCache.get(hourKey);
    if (cached?.hadithStudy) return cached;
    const upgraded = await withHadithStudy(cached, hourKey);
    if (upgraded.hadithStudy) remember(studyCache, hourKey, upgraded);
    return upgraded;
  }
  if (studyInflight.has(hourKey)) return studyInflight.get(hourKey);
  const pending = buildStudy(hourKey)
    .then((payload) => (payload.used ? remember(studyCache, hourKey, payload) : payload))
    .catch((err) => {
      console.error('Daily study note unavailable:', err.message);
      return { hourKey, used: false, ayahStudy: '', hifzNote: '', hadithStudy: '' };
    })
    .finally(() => studyInflight.delete(hourKey));
  studyInflight.set(hourKey, pending);
  return pending;
}
