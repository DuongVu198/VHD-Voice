// Ported from price_matching.py of the Windows app so both apps answer a query the same way.
// 1. residential houses by structure, 2. initials and aliases, 3. plain keywords.

const plain = value => value.toLowerCase().replaceAll("đ", "d").replaceAll("²", "2").replaceAll("³", "3")
  .normalize("NFD").replace(/\p{M}/gu, "").replaceAll("ø", " phi ");

const literalWords = value => plain(value).match(/[\p{L}\p{N}]+/gu) ?? [];

const abbreviations = [
  [/\b(?:dt|dtxd)\b/g, " "], [/\bop\s+tg\b/g, "op tuong"],
  [/\bkx\b/g, "khoi xay"], [/\bgcd\b/g, "gach chi do"],
  [/\bvxm\b/g, "vua xi mang"], [/\bbtct\b/g, "be tong cot thep"],
  [/\bnk\b/g, "nhom kinh"], [/\bnen\s+go\b/g, "san go"],
  [/\bmat\s+san\b/g, "san"], [/\btran\s+go\s+sao\s+moc\b/g, "tran go sao"],
  [/\bm\s*(\d{2,3})\b/g, "mac $1"],
];

function normalized(value) {
  let text = plain(value);
  for (const [pattern, replacement] of abbreviations) text = text.replace(pattern, replacement);
  text = text.replace(/(?<=\d)\s*[x×*]\s*(?=\d)/g, "x");
  return (text.match(/[a-z0-9]+/g) ?? []).join(" ");
}

const stopWords = new Set(("lam bang cac cua mot loai va hoac vat lieu tuong duong ve chat luong "
  + "dac tinh ky thuat tham my").split(" "));

function searchTokens(text) {
  return new Set(text.replace(/(?<=\d)x(?=\d)/g, " ").replace(/\b(\d+)(mm|cm|m)\b/g, "$1 $2")
    .split(" ").filter(word => word && !stopWords.has(word)));
}

const houseName = /^nha (?:o )?\d+ tang\b/;
const houseShortcuts = {
  mx: "mong xay", me: "mong ep", md: "mong don",
  mn: "mai ngoi", mb: "mai bang", mt: "mai ton", mf: "mai fibro",
  vskk: "ve sinh khep kin", kvskk: "khong ve sinh khep kin", cvskk: "co ve sinh khep kin",
};
const spokenFloors = { mot: 1, hai: 2, ba: 3, bon: 4, nam: 5 };
const houseRequired = ["floor", "foundation", "roof", "wall", "sanitation"];
const noSanitation = "khong|ko|khg|kg|k";
const sanitation = new RegExp("\\b(?:(" + noSanitation + ")(?: co)? |co )?"
  + "(?:(?:cong trinh )?(?:ve sinh|vs|wc) )?(?:(" + noSanitation + ") )?khep kin\\b", "g");

function houseParts(text) {
  const captures = pattern => [...text.matchAll(pattern)].map(match => match[1]);
  const parts = {
    floor: captures(/\b(\d{1,3})\s*(?:tang|t)\b/g).map(Number),
    foundation: captures(/\bmong (\w+)/g),
    roof: captures(/\bmai (?:lop )?(\w+)/g).map(value => value === "fipro" ? "fibro" : value),
    brick: captures(/\bgach (?:chi )?(do|[sx]ili\s*cat|xi)\b/g)
      .map(value => ["do", "xi"].includes(value) ? value : "silicat"),
    structure: captures(/\b(khung be tong cot thep|tuong chiu luc)\b/g),
    sanitation: [...text.matchAll(sanitation)].map(match => !(match[1] || match[2])),
  };
  // A 220 mm pilaster is distinct from a 110 mm load-bearing wall.
  const walls = text.replace(/\bbo tru \d+(?:\s*(?:mm|cm))?\b/g, "");
  parts.wall = [...walls.matchAll(/\b(?:day|tuong)\s+(\d{1,4})\s*(mm|cm)?\b(?!\s*m\b)/g)]
    .map(([, size, unit]) => size * (unit === "cm" ? 10 : 1));
  if (!parts.wall.length) {
    parts.wall = [...walls.replace(/\bcao \d+(?: \d+)?\s*(?:mm|cm|m)\b/g, "")
      .matchAll(/\b(110|180|220)\s*(?:mm)?\b(?!\s*(?:cm|m)\b)|\b(11|18|22)\s*cm\b/g)]
      .map(([, millimeters, centimeters]) => millimeters ? Number(millimeters) : centimeters * 10);
  }
  return Object.fromEntries(Object.entries(parts).filter(([, values]) => values.length)
    .map(([field, values]) => [field, new Set(values)]));
}

const sameValues = (left, right) => right?.size === left.size && [...left].every(value => right.has(value));

function houseQuery(query) {
  const expanded = query.replace(/\b(mot|hai|ba|bon|nam)(?= tang\b)/g, word => spokenFloors[word])
    .split(" ").map(word => houseShortcuts[word] ?? word).join(" ");
  const parts = houseParts(expanded);
  const residential = /^nha(?: o\b| chinh\b| \d+\s*(?:tang|t)\b| (?:mong|mai|tuong)\b|$)/.test(expanded);
  const structural = ["floor", "foundation", "roof"].filter(field => parts[field]).length;
  return houseRequired.some(field => parts[field])
    && (residential || /^\d{1,3}\s*(?:tang|t)\b/.test(expanded) || structural >= 2) ? parts : null;
}

const initialAliases = { xt: "xay tuong", btn: "be tong nen" };

// "B.T.N." is the same query as "btn".
const joinInitials = value => plain(value)
  .replace(/\b(?:[a-z]\.)+[a-z]\b\.?/g, match => match.replaceAll(".", ""));

const joinSizes = text => text.replace(/\b(\d+) (mm|cm)\b/g, "$1$2");

const nameKey = value => value.trim().normalize("NFC").toLocaleLowerCase("vi").replace(/\s+/gu, " ");

function indexEntry(name, unit = "") {
  const text = normalized(name);
  const parts = houseName.test(text) ? houseParts(text) : {};
  const keywords = joinSizes(text + " " + normalized(unit));
  return {
    name, unit, text, keywords: " " + keywords + " ", words: keywords.split(" "),
    literal: literalWords(name + " " + unit).join(" "),
    tokens: searchTokens(text),
    unitKey: plain(unit).replace(/\s+/g, ""),
    house: houseRequired.every(field => parts[field]) ? parts : null,
    runs: (text.match(/\b[a-z]+(?: [a-z]+)*\b/g) ?? [])
      .map(phrase => phrase.split(" ").map(word => word[0]).join("")),
    millimeters: new Set([...text.matchAll(/\b(\d{1,4})\s*cm\b/g)].map(match => String(match[1] * 10))),
  };
}

function matchInitials(entries, query, vocabulary, partialLast) {
  const tokens = searchTokens(query);
  // While the last word is still being typed, accept it as the start of a word in the name.
  const partial = partialLast ? [...tokens].at(-1) : null;
  if (partial) tokens.delete(partial);
  const startsKnownWord = word => vocabulary.some(term => term.startsWith(word));
  const aliases = [...tokens].filter(word => Object.hasOwn(initialAliases, word));
  const initials = [...tokens].filter(word => !aliases.includes(word) && /^[a-z]{2,}$/.test(word)
    && !vocabulary.includes(word) && !(word.length >= 3 && startsKnownWord(word)));
  if (!aliases.length && !initials.length) return null;

  const centimeters = [...query.matchAll(/\b(\d{1,4})\s*cm\b/g)].map(match => match[1]);
  const required = [...tokens].filter(word => !aliases.includes(word) && !initials.includes(word));
  const matches = entries.filter(entry => {
    if (entry.text.startsWith("tru ") && !query.startsWith("tru ")) return false;
    if (aliases.length && houseName.test(entry.text)) return false;
    const inMillimeters = centimeters.length > 0
      && centimeters.every(size => entry.tokens.has("mm") && entry.tokens.has(String(size * 10)));
    return aliases.every(alias => (" " + entry.text + " ").includes(" " + initialAliases[alias] + " ")
        || entry.text.split(" ").includes(alias))
      && required.every(word => entry.tokens.has(word) || entry.unitKey === word || entry.millimeters.has(word)
        || (inMillimeters && (word === "cm" || centimeters.includes(word))))
      && initials.every(word => entry.runs.some(run => run.includes(word)))
      && (!partial || [...entry.tokens].some(token => token.startsWith(partial)));
  });
  if (!matches.length && !aliases.length) return null;
  // Two letters can be initials or the start of an ordinary word, so the caller also offers keywords.
  return { matches, ambiguous: initials.some(startsKnownWord) };
}

function nearWord(term, word) {
  if (!/^[a-z]{4,}$/.test(term) || !/^[a-z]+$/.test(word) || Math.abs(term.length - word.length) > 1) return false;
  let index = 0;
  while (index < term.length && term[index] === word[index]) index++;
  const typed = term.slice(index);
  const candidate = word.slice(index);
  if (term.length !== word.length) return typed.slice(1) === candidate || typed === candidate.slice(1);
  return typed.slice(1) === candidate.slice(1)
    || (typed[0] === candidate[1] && typed[1] === candidate[0] && typed.slice(2) === candidate.slice(2));
}

// A size may be written in centimeters on one side and millimeters on the other.
function otherUnit(word) {
  const [, digits, unit] = word.match(/^(\d{1,4})(mm|cm)?$/) ?? [];
  if (!digits) return null;
  if (unit === "cm") return digits * 10 + "mm";
  return digits >= (unit ? 10 : 100) && digits % 10 === 0 ? digits / 10 + "cm" : null;
}

function keywordTest(source, allowTypo = false) {
  const query = normalized(source);
  const literal = literalWords(source);
  // "mác 50" must not match "mác 75" in a name that also mentions 500mm.
  const grades = [...query.matchAll(/\bmac \d{2,3}\b/g)].map(match => " " + match[0] + " ");
  const words = joinSizes(query.replace(/\bmac \d{2,3}\b/g, " ")).split(" ").filter(Boolean);
  if (!words.length && !grades.length) return () => false;
  const floors = [...query.matchAll(/\b(\d+)\s*tang\b/g)].map(match => match[1]);
  return entry => {
    const { keywords } = entry;
    if (!grades.every(grade => keywords.includes(grade))) return false;
    if (floors.length && !floors.some(floor => new RegExp("\\b" + floor + "\\s*tang\\b").test(entry.text))) return false;
    if (literal.every(word => entry.literal.includes(word))) return true;
    let typos = 0;
    return words.every(word => {
      if (keywords.includes(word) || keywords.includes(" " + otherUnit(word) + " ")) return true;
      if (/\dx\d/.test(word)) return word.split("x").every(size => keywords.includes(size));
      return allowTypo && ++typos === 1 && entry.words.some(candidate => nearWord(word, candidate));
    });
  };
}

function relevance(entry, query) {
  if (entry.text === query) return 0;
  if (entry.text.startsWith(query + " ")) return 1;
  return (" " + entry.text + " ").includes(" " + query + " ") ? 2 : 3;
}

export function createCatalogSearch(rows, { structured = false } = {}) {
  const catalog = rows.map(row => Array.isArray(row) ? indexEntry(...row) : indexEntry(row));
  const byName = new Map(catalog.map(entry => [nameKey(entry.name), entry]));
  const custom = new Map();
  const catalogVocabulary = catalog.flatMap(entry => [...entry.tokens]);

  // Names already used in the household come first, then the price list.
  return function search(text, savedNames = [], includeCatalog = true) {
    const saved = new Map();
    for (const name of savedNames) {
      const key = nameKey(name);
      if (!key || saved.has(key)) continue;
      if (!byName.has(key) && !custom.has(key)) custom.set(key, indexEntry(name.trim()));
      saved.set(key, byName.get(key) ?? custom.get(key));
    }
    const used = new Set(saved.values());
    const entries = [...used, ...(includeCatalog ? catalog.filter(entry => !used.has(entry)) : [])];
    const keywords = normalized(text);
    const byKeywords = allowTypo => {
      const matches = entries.filter(keywordTest(text, allowTypo));
      return matches.map(entry => [relevance(entry, keywords), entry])
        .sort((left, right) => left[0] - right[0]).map(([, entry]) => entry);
    };

    let matches = null;
    if (structured) {
      const query = normalized(joinInitials(text));
      const parts = houseQuery(query);
      if (parts) {
        matches = entries.filter(entry => entry.house
          && Object.entries(parts).every(([field, values]) => sameValues(values, entry.house[field])));
      } else {
        const vocabulary = [...new Set([...catalogVocabulary, ...[...used].flatMap(entry => [...entry.tokens])])];
        const strict = matchInitials(entries, query, vocabulary, false);
        const found = strict?.matches.length ? strict : matchInitials(entries, query, vocabulary, true) ?? strict;
        if (found) matches = found.ambiguous ? [...found.matches, ...byKeywords()] : found.matches;
      }
      const exact = matches?.filter(entry => entry.text === query);
      if (exact?.length) matches = exact;
      // A name typed by hand has no catalog structure, so it also matches by plain keywords.
      if (matches) matches = [...matches, ...[...used].filter(keywordTest(text))];
    }
    if (!matches) {
      matches = byKeywords();
      if (!matches.length) matches = byKeywords(true);
    }
    const unique = [...new Set(matches)];
    return [...unique.filter(entry => used.has(entry)), ...unique.filter(entry => !used.has(entry))]
      .map(({ name, unit }) => ({ name, unit }));
  };
}
