/**
 * Zero-dependency Unicode-normalized, punctuation/apostrophe-insensitive,
 * Damerau-Levenshtein typo-tolerant search engine ported from lolskin.info (skindb).
 *
 * Folding layers:
 * 1. `foldJapaneseAndFullwidth`: Hiragana -> Katakana, full-width alnum -> ASCII, ideographic space -> space.
 * 2. `normalizeSearchText`: NFD -> strip combining diacritics (\u0300-\u036f) -> NFC -> lowercase -> collapse whitespace.
 *    (Preserves composed Hangul while stripping Latin diacritics.)
 * 3. `stripSearchPunctuation` (`punctFree`): removes apostrophes/punctuation without inserting spaces.
 * 4. `splitSeparatorSearchText` (`splitNorm`): splits `/`, `-`, `_`, `:` into spaces and strips other punctuation.
 * 5. `compactSearchText` (`compact`): strips all non-letter, non-number characters across all Unicode scripts.
 *
 * Pass 1 (0.00–0.385): exact > prefix > word-boundary > substring > same-field multi-token AND > cross-field AND.
 * Pass 2a (0.40–0.585): word-level bounded Damerau-Levenshtein fallback (only when Pass 1 has 0 hits,
 * or 0 primary hits when `runFuzzyIfNoPrimaryHit: true`).
 */

const DIACRITIC_RE = /[\u0300-\u036f]/g;
const STRIP_PUNCT_RE = /['’`"/.:\-_,!?()&＝·]+/g;
const SEPARATOR_SPLIT_RE = /[/\-_:]+/g;
const SPLIT_STRIP_PUNCT_RE = /['’`".!?()&,＝·]+/g;
const NON_ALNUM_UNICODE_RE = /[^\p{L}\p{N}]+/gu;
const WORD_BOUNDARY_CHAR_RE = /[\s\-:'"(/.,_&·]/;
const CJK_SCRIPT_RE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;
const NEEDS_SCRIPT_FOLD_RE =
  /[\u3000\u3041-\u3096\u309d\u309e\uff10-\uff19\uff21-\uff3a\uff41-\uff5a]/;
const WORD_SPLIT_RE = /\s+/;
const SCORE_EPSILON = 1e-6;

/** PostgreSQL POSIX regex matching punctuation stripped in `punctFree` (single-quote escaped). */
export const SQL_PUNCT_STRIP_REGEX = "['’`\"/.:\\-_,!?()&]+";

export function foldJapaneseAndFullwidth(raw: string): string {
  if (!NEEDS_SCRIPT_FOLD_RE.test(raw)) return raw;
  let out = "";
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i);
    if (
      (code >= 0x3041 && code <= 0x3096) ||
      code === 0x309d ||
      code === 0x309e
    ) {
      out += String.fromCharCode(code + 0x60);
    } else if (
      (code >= 0xff10 && code <= 0xff19) ||
      (code >= 0xff21 && code <= 0xff3a) ||
      (code >= 0xff41 && code <= 0xff5a)
    ) {
      out += String.fromCharCode(code - 0xfee0);
    } else if (code === 0x3000) {
      out += " ";
    } else {
      out += raw[i];
    }
  }
  return out;
}

export interface FoldedSearchValue {
  norm: string;
  punctFree: string;
  splitNorm: string;
  compact: string;
}

export interface PreparedSearchQuery extends FoldedSearchValue {
  tokens: string[];
  splitTokens: string[];
  compactTokens: string[];
}

export interface SearchFieldConfig<T> {
  name: string;
  get: (item: T) => string | readonly (string | null | undefined)[] | null | undefined;
  weight?: number;
  fuzzy?: boolean;
}

export interface SearchIndexOptions<T> {
  fields: readonly SearchFieldConfig<T>[];
  minFuzzyLength?: number;
  runFuzzyIfNoPrimaryHit?: boolean;
}

export type SearchMatchKind =
  | "exact"
  | "prefix"
  | "boundary"
  | "substring"
  | "tokens"
  | "cross-tokens"
  | "fuzzy";

export function classifyDirectMatchScore(
  baseScore: number,
): Exclude<SearchMatchKind, "cross-tokens" | "fuzzy"> {
  if (baseScore < 0.05 - SCORE_EPSILON) return "exact";
  if (baseScore < 0.15 - SCORE_EPSILON) return "prefix";
  if (baseScore < 0.2 - SCORE_EPSILON) return "boundary";
  if (baseScore < 0.25 - SCORE_EPSILON) return "substring";
  return "tokens";
}

export interface SearchHit<T> {
  item: T;
  score: number;
  index: number;
  matchedField?: string;
  matchedValueIndex?: number;
  matchKind?: SearchMatchKind;
  weakestMatchedField?: string;
}

export interface SearchQueryOptions {
  limit?: number;
}

export interface SearchIndex<T> {
  search: (query: string, opts?: SearchQueryOptions) => SearchHit<T>[];
  searchItems: (query: string, opts?: SearchQueryOptions) => T[];
  matchSet: (query: string) => Set<T>;
}

/**
 * Strips combining diacritics (keeping Hangul composed via NFD -> NFC),
 * folds Japanese Hiragana/fullwidth, lowercases, and collapses whitespace.
 */
export function normalizeSearchText(raw: string): string {
  if (!raw) return "";
  return foldJapaneseAndFullwidth(raw)
    .normalize("NFD")
    .replace(DIACRITIC_RE, "")
    .normalize("NFC")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Normalizes text and removes punctuation without inserting spaces
 * (e.g. "Kai'Sa" -> "kaisa", "O'Reilly" -> "oreilly", "F-150" -> "f150").
 */
export function stripSearchPunctuation(rawOrNorm: string): string {
  if (!rawOrNorm) return "";
  return normalizeSearchText(rawOrNorm)
    .replace(STRIP_PUNCT_RE, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Splits slash/hyphen/underscore/colon separators into spaces while stripping
 * apostrophes/quotes/other punctuation (e.g. "Stratford-upon-Avon" -> "stratford upon avon").
 */
export function splitSeparatorSearchText(rawOrNorm: string): string {
  if (!rawOrNorm) return "";
  return normalizeSearchText(rawOrNorm)
    .replace(SEPARATOR_SPLIT_RE, " ")
    .replace(SPLIT_STRIP_PUNCT_RE, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Strips all non-letter, non-number characters across all Unicode scripts
 * (e.g. "Dr. Mundo" -> "drmundo", "BRK.B" -> "brkb", "RAV 4" -> "rav4").
 */
export function compactSearchText(rawOrNorm: string): string {
  if (!rawOrNorm) return "";
  return normalizeSearchText(rawOrNorm).replace(NON_ALNUM_UNICODE_RE, "");
}

function foldNormalized(norm: string): FoldedSearchValue {
  if (!norm) {
    return { norm: "", punctFree: "", splitNorm: "", compact: "" };
  }
  const punctFree = norm.replace(STRIP_PUNCT_RE, "").replace(/\s+/g, " ").trim();
  const splitNorm = norm
    .replace(SEPARATOR_SPLIT_RE, " ")
    .replace(SPLIT_STRIP_PUNCT_RE, "")
    .replace(/\s+/g, " ")
    .trim();
  const compact = norm.replace(NON_ALNUM_UNICODE_RE, "");
  return { norm, punctFree, splitNorm, compact };
}

export function foldSearchValue(raw: string): FoldedSearchValue {
  if (!raw) {
    return { norm: "", punctFree: "", splitNorm: "", compact: "" };
  }
  return foldNormalized(normalizeSearchText(raw));
}

export function prepareSearchQuery(rawQuery: string): PreparedSearchQuery | null {
  const folded = foldSearchValue(rawQuery);
  if (!folded.norm && !folded.compact) return null;

  const tokenSource = folded.punctFree || folded.norm;
  const tokens = tokenSource.split(" ").filter(Boolean);
  const splitTokens = folded.splitNorm
    ? folded.splitNorm.split(" ").filter(Boolean)
    : [];
  const compactTokens = tokens.map(compactSearchText).filter(Boolean);

  return {
    ...folded,
    tokens,
    splitTokens,
    compactTokens,
  };
}

function compactIncludesAtWordStart(
  field: FoldedSearchValue,
  needle: string,
): boolean {
  if (!field.compact || !needle) return false;
  if (!field.punctFree.includes(" ") || CJK_SCRIPT_RE.test(needle)) {
    return field.compact.includes(needle);
  }
  const firstIdx = field.compact.indexOf(needle);
  if (firstIdx === -1) return false;

  const words = field.punctFree.split(" ");
  let compactOffset = 0;
  for (let i = 0; i < words.length; i++) {
    const wCompact = words[i].replace(NON_ALNUM_UNICODE_RE, "");
    if (!wCompact) continue;
    if (
      compactOffset >= firstIdx &&
      field.compact.startsWith(needle, compactOffset)
    ) {
      return true;
    }
    compactOffset += wCompact.length;
  }
  return false;
}

function tokenMatchesFolded(
  field: FoldedSearchValue,
  tok: string,
  tokCompact: string,
): boolean {
  if (field.punctFree && field.punctFree.includes(tok)) return true;
  if (field.splitNorm && field.splitNorm.includes(tok)) return true;
  if (field.norm && field.norm.includes(tok)) return true;
  if (tokCompact.length >= 3 && compactIncludesAtWordStart(field, tokCompact)) {
    return true;
  }
  return false;
}

function findWordBoundaryScore(
  haystack: string,
  needle: string,
  base: number,
  spread: number,
): number | null {
  if (!haystack || !needle) return null;
  let idx = haystack.indexOf(needle);
  if (idx === -1) return null;

  const lenRatio = Math.min(1, needle.length / haystack.length);
  let bestPrefixScore: number | null = null;

  while (idx !== -1) {
    const leftOk = idx === 0 || WORD_BOUNDARY_CHAR_RE.test(haystack[idx - 1]);
    if (leftOk) {
      const end = idx + needle.length;
      const rightOk =
        end === haystack.length || WORD_BOUNDARY_CHAR_RE.test(haystack[end]);
      if (rightOk) {
        return base + spread * 0.45 * (1 - lenRatio);
      }
      if (bestPrefixScore === null) {
        bestPrefixScore = base + spread * 0.55 + spread * 0.45 * (1 - lenRatio);
      }
    }
    idx = haystack.indexOf(needle, idx + 1);
  }
  return bestPrefixScore;
}

/**
 * Optimal String Alignment (Damerau-Levenshtein) distance bounded by `maxDist`.
 * Treats adjacent transpositions as cost 1.
 */
export function damerauDistanceAtMost(
  a: string,
  b: string,
  maxDist: number,
): number {
  if (a === b) return 0;
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > maxDist) return maxDist + 1;
  if (la === 0) return lb <= maxDist ? lb : maxDist + 1;
  if (lb === 0) return la <= maxDist ? la : maxDist + 1;

  let prev2 = new Int32Array(lb + 1);
  let prev = new Int32Array(lb + 1);
  let curr = new Int32Array(lb + 1);
  for (let j = 0; j <= lb; j++) prev[j] = j;

  for (let i = 1; i <= la; i++) {
    curr[0] = i;
    let rowMin = curr[0];
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= lb; j++) {
      const cb = b.charCodeAt(j - 1);
      const cost = ca === cb ? 0 : 1;
      let val = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
      if (
        i > 1 &&
        j > 1 &&
        ca === b.charCodeAt(j - 2) &&
        a.charCodeAt(i - 2) === cb
      ) {
        const trans = prev2[j - 2] + 1;
        if (trans < val) val = trans;
      }
      curr[j] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxDist) return maxDist + 1;
    const tmp = prev2;
    prev2 = prev;
    prev = curr;
    curr = tmp;
  }
  return prev[lb] <= maxDist ? prev[lb] : maxDist + 1;
}

function sameThreeCharMultiset(a: string, b: string): boolean {
  const sa = [a.charCodeAt(0), a.charCodeAt(1), a.charCodeAt(2)].sort(
    (x, y) => x - y,
  );
  const sb = [b.charCodeAt(0), b.charCodeAt(1), b.charCodeAt(2)].sort(
    (x, y) => x - y,
  );
  return sa[0] === sb[0] && sa[1] === sb[1] && sa[2] === sb[2];
}

function scoreDamerauWord(word: string, q: string): number | null {
  if (!word) return null;
  if (q.length === 3) {
    if (
      word.length === 3 &&
      word !== q &&
      sameThreeCharMultiset(q, word) &&
      damerauDistanceAtMost(q, word, 1) === 1
    ) {
      return 0.42;
    }
    return null;
  }

  if (damerauDistanceAtMost(q, word, 1) <= 1) {
    return 0.4;
  }
  if (
    word.length > q.length &&
    (word[0] === q[0] || (word[0] === q[1] && word[1] === q[0]))
  ) {
    const prefix = word.slice(0, q.length);
    if (damerauDistanceAtMost(q, prefix, 1) <= 1) {
      return 0.48;
    }
  }
  if (q.length >= 6 && damerauDistanceAtMost(q, word, 2) === 2) {
    return 0.54;
  }
  return null;
}

/**
 * Word-level Damerau-Levenshtein fuzzy scorer for a single normalized token.
 * Lower is better (`[0.40, 0.54]`); returns `null` when there is no close match.
 */
export function scoreDamerauFuzzyValue(
  field: FoldedSearchValue,
  rawToken: string,
): number | null {
  const q = rawToken.trim();
  if (q.length < 3 || /^\d+$/.test(q)) return null;

  let best: number | null = null;
  const checkWord = (word: string) => {
    const s = scoreDamerauWord(word, q);
    if (s !== null && (best === null || s < best)) {
      best = s;
    }
  };

  if (field.punctFree) {
    const words = field.punctFree.split(WORD_SPLIT_RE);
    for (let i = 0; i < words.length; i++) checkWord(words[i]);
  }
  if (field.splitNorm && field.splitNorm !== field.punctFree) {
    const words = field.splitNorm.split(WORD_SPLIT_RE);
    for (let i = 0; i < words.length; i++) checkWord(words[i]);
  }
  if (field.compact && field.compact !== field.punctFree) {
    checkWord(field.compact);
  }
  return best;
}

/**
 * Deterministic direct-match scorer in `[0.00, 0.34]`.
 * Lower is better; returns `null` when there is no direct match.
 */
export function scoreFoldedValue(
  field: FoldedSearchValue,
  pq: PreparedSearchQuery,
): number | null {
  if (!field.norm && !field.compact) return null;

  if (
    (pq.norm && field.norm === pq.norm) ||
    (pq.punctFree && field.punctFree === pq.punctFree) ||
    (pq.compact && field.compact === pq.compact)
  ) {
    return 0.0;
  }

  let bestPrefix: number | null = null;
  const considerPrefix = (hay: string, needle: string) => {
    if (!hay || !needle || !hay.startsWith(needle)) return;
    const s = 0.05 + 0.09 * (1 - Math.min(1, needle.length / hay.length));
    if (bestPrefix === null || s < bestPrefix) bestPrefix = s;
  };
  considerPrefix(field.norm, pq.norm);
  considerPrefix(field.punctFree, pq.punctFree);
  considerPrefix(field.splitNorm, pq.splitNorm);
  if (pq.compact.length >= 2) {
    considerPrefix(field.compact, pq.compact);
  }
  if (bestPrefix !== null) return bestPrefix;

  let bestBoundary: number | null = null;
  const considerBoundary = (hay: string, needle: string) => {
    const s = findWordBoundaryScore(hay, needle, 0.15, 0.04);
    if (s !== null && (bestBoundary === null || s < bestBoundary)) {
      bestBoundary = s;
    }
  };
  considerBoundary(field.norm, pq.norm);
  considerBoundary(field.punctFree, pq.punctFree);
  considerBoundary(field.splitNorm, pq.splitNorm);
  if (bestBoundary !== null) return bestBoundary;

  let bestSub: number | null = null;
  const considerSub = (hay: string, needle: string) => {
    if (!hay || !needle || !hay.includes(needle)) return;
    const s = 0.2 + 0.04 * (1 - Math.min(1, needle.length / hay.length));
    if (bestSub === null || s < bestSub) bestSub = s;
  };
  considerSub(field.norm, pq.norm);
  considerSub(field.punctFree, pq.punctFree);
  considerSub(field.splitNorm, pq.splitNorm);
  if (pq.compact.length >= 3 && compactIncludesAtWordStart(field, pq.compact)) {
    considerSub(field.compact, pq.compact);
  }
  if (bestSub !== null) return bestSub;

  if (pq.tokens.length > 1) {
    const allMatch = pq.tokens.every((tok, idx) =>
      tokenMatchesFolded(field, tok, pq.compactTokens[idx] ?? ""),
    );
    if (allMatch) {
      const matchedLen = pq.tokens.reduce((sum, tok) => sum + tok.length, 0);
      const refLen = field.punctFree.length || field.norm.length || 1;
      return 0.25 + 0.09 * (1 - Math.min(1, matchedLen / refLen));
    }
    if (
      pq.splitTokens.length > 1 &&
      pq.splitTokens.every((tok) => field.splitNorm.includes(tok))
    ) {
      const matchedLen = pq.splitTokens.reduce(
        (sum, tok) => sum + tok.length,
        0,
      );
      const refLen = field.splitNorm.length || 1;
      return 0.25 + 0.09 * (1 - Math.min(1, matchedLen / refLen));
    }
  } else if (
    pq.compact.length >= 4 &&
    CJK_SCRIPT_RE.test(pq.compact) &&
    field.compact.length > pq.compact.length
  ) {
    for (let split = 2; split <= pq.compact.length - 2; split++) {
      const left = pq.compact.slice(0, split);
      const leftIdx = field.compact.indexOf(left);
      if (leftIdx === -1) continue;
      const right = pq.compact.slice(split);
      if (field.compact.indexOf(right, leftIdx + left.length) !== -1) {
        return (
          0.3 +
          0.04 * (1 - Math.min(1, pq.compact.length / field.compact.length))
        );
      }
    }
  }

  return null;
}

/**
 * Convenience matcher for lightweight inline checks against a list of field values.
 * Returns true if any value matches directly (or via Damerau-Levenshtein fuzzy when `allowFuzzy` is true).
 */
export function matchesSearchFields(
  rawQuery: string,
  values: readonly (string | null | undefined)[],
  options?: { allowFuzzy?: boolean; minFuzzyLength?: number },
): boolean {
  const pq = prepareSearchQuery(rawQuery);
  if (!pq) return true;
  const foldedValues = values
    .filter((v): v is string => Boolean(v))
    .map(foldSearchValue)
    .filter((f) => f.norm || f.compact);
  if (foldedValues.length === 0) return false;

  for (const fv of foldedValues) {
    if (scoreFoldedValue(fv, pq) !== null) return true;
  }

  if (pq.tokens.length > 1) {
    const allCross = pq.tokens.every((tok, idx) =>
      foldedValues.some((fv) =>
        tokenMatchesFolded(fv, tok, pq.compactTokens[idx] ?? ""),
      ),
    );
    if (allCross) return true;
  }

  if (options?.allowFuzzy) {
    const minLen = options.minFuzzyLength ?? 3;
    const primary = pq.punctFree || pq.compact;
    if (primary.length >= minLen) {
      if (pq.tokens.length === 1) {
        const tok = pq.compact || primary;
        if (foldedValues.some((fv) => scoreDamerauFuzzyValue(fv, tok) !== null)) {
          return true;
        }
      } else {
        const allFuzzy = pq.tokens.every((tok, idx) => {
          const tokC = pq.compactTokens[idx] ?? "";
          return foldedValues.some(
            (fv) =>
              tokenMatchesFolded(fv, tok, tokC) ||
              scoreDamerauFuzzyValue(fv, tokC || tok) !== null,
          );
        });
        if (allFuzzy) return true;
      }
    }
  }

  return false;
}

interface InternalRecord<T> {
  item: T;
  origIndex: number;
  fields: FoldedSearchValue[][];
}

export function createSearchIndex<T>(
  items: readonly T[],
  options: SearchIndexOptions<T>,
): SearchIndex<T> {
  const fields = options.fields;
  const minFuzzyLength = options.minFuzzyLength ?? 3;
  const runFuzzyIfNoPrimaryHit = options.runFuzzyIfNoPrimaryHit ?? false;
  const fieldFuzzyAllowed = fields.map((f) => f.fuzzy !== false);

  let maxWeight = 0;
  const fieldWeights = fields.map((f) => {
    const w = f.weight ?? 1;
    if (w > maxWeight) maxWeight = w;
    return w;
  });
  if (maxWeight <= 0) maxWeight = 1;

  const weightPenalties = fieldWeights.map(
    (w) => (1 - Math.min(1, w / maxWeight)) * 0.14,
  );

  let records: InternalRecord<T>[] | null = null;
  const getRecords = (): InternalRecord<T>[] => {
    if (records !== null) return records;
    const built: InternalRecord<T>[] = new Array(items.length);
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const foldedFields: FoldedSearchValue[][] = new Array(fields.length);
      for (let fIdx = 0; fIdx < fields.length; fIdx++) {
        const raw = fields[fIdx].get(item);
        if (!raw) {
          foldedFields[fIdx] = [];
        } else if (typeof raw === "string") {
          const f = foldSearchValue(raw);
          foldedFields[fIdx] = f.norm || f.compact ? [f] : [];
        } else {
          const arr: FoldedSearchValue[] = [];
          for (let vIdx = 0; vIdx < raw.length; vIdx++) {
            const val = raw[vIdx];
            if (!val) continue;
            const f = foldSearchValue(val);
            if (f.norm || f.compact) arr.push(f);
          }
          foldedFields[fIdx] = arr;
        }
      }
      built[i] = { item, origIndex: i, fields: foldedFields };
    }
    records = built;
    return built;
  };

  const search = (
    rawQuery: string,
    opts?: SearchQueryOptions,
  ): SearchHit<T>[] => {
    const pq = prepareSearchQuery(rawQuery);
    if (!pq || items.length === 0) return [];

    const recs = getRecords();
    const scoreMap = new Map<number, number>();
    const bestFieldMap = new Map<
      number,
      {
        fieldName?: string;
        valueIndex?: number;
        matchKind: SearchMatchKind;
        weakestFieldName?: string;
      }
    >();

    const recordScore = (
      origIdx: number,
      score: number,
      fieldName?: string,
      valueIndex?: number,
      matchKind: SearchMatchKind = "fuzzy",
      weakestFieldName?: string,
    ) => {
      const prev = scoreMap.get(origIdx);
      if (prev === undefined || score < prev - SCORE_EPSILON) {
        scoreMap.set(origIdx, score);
        bestFieldMap.set(origIdx, {
          ...(fieldName !== undefined
            ? { fieldName, valueIndex: valueIndex ?? 0 }
            : {}),
          matchKind,
          ...(weakestFieldName !== undefined ? { weakestFieldName } : {}),
        });
      }
    };

    const hasMultiTokens = pq.tokens.length > 1;
    let hasDirectFuzzyEligibleHit = false;

    for (let rIdx = 0; rIdx < recs.length; rIdx++) {
      const rec = recs[rIdx];
      let bestDirect: number | null = null;
      let bestFieldIdx = -1;
      let bestFieldName: string | undefined;
      let bestValueIndex = 0;
      let bestMatchKind: SearchMatchKind | undefined;

      for (let fIdx = 0; fIdx < fields.length; fIdx++) {
        const vals = rec.fields[fIdx];
        if (vals.length === 0) continue;
        const penalty = weightPenalties[fIdx];

        for (let vIdx = 0; vIdx < vals.length; vIdx++) {
          const baseScore = scoreFoldedValue(vals[vIdx], pq);
          if (baseScore === null) continue;
          const weighted = Math.min(0.385, baseScore + penalty);
          if (bestDirect === null || weighted < bestDirect - SCORE_EPSILON) {
            bestDirect = weighted;
            bestFieldIdx = fIdx;
            bestFieldName = fields[fIdx].name;
            bestValueIndex = vIdx;
            bestMatchKind = classifyDirectMatchScore(baseScore);
          }
        }
      }

      if (bestDirect !== null) {
        if (bestFieldIdx >= 0 && fieldFuzzyAllowed[bestFieldIdx]) {
          hasDirectFuzzyEligibleHit = true;
        }
        recordScore(
          rec.origIndex,
          bestDirect,
          bestFieldName,
          bestValueIndex,
          bestMatchKind,
          bestFieldName,
        );
        continue;
      }

      if (hasMultiTokens) {
        let penaltySum = 0;
        let matchedAll = true;
        let primaryFieldName: string | undefined;
        let primaryFieldPenalty = Infinity;
        let primaryValueIndex = 0;
        let weakestFieldName: string | undefined;
        let weakestFieldPenalty = -1;
        let weakestFuzzyAllowed = true;

        for (let tIdx = 0; tIdx < pq.tokens.length; tIdx++) {
          const tok = pq.tokens[tIdx];
          const tokCompact = pq.compactTokens[tIdx] ?? "";
          let bestTokPenalty: number | null = null;
          let tokFieldName: string | undefined;
          let tokFieldIdx = -1;
          let tokValIdx = 0;

          for (let fIdx = 0; fIdx < fields.length; fIdx++) {
            const vals = rec.fields[fIdx];
            const penalty = weightPenalties[fIdx];
            if (bestTokPenalty !== null && penalty >= bestTokPenalty) continue;

            for (let vIdx = 0; vIdx < vals.length; vIdx++) {
              if (tokenMatchesFolded(vals[vIdx], tok, tokCompact)) {
                bestTokPenalty = penalty;
                tokFieldName = fields[fIdx].name;
                tokFieldIdx = fIdx;
                tokValIdx = vIdx;
                break;
              }
            }
          }

          if (bestTokPenalty === null) {
            matchedAll = false;
            break;
          }
          penaltySum += bestTokPenalty;
          if (bestTokPenalty < primaryFieldPenalty) {
            primaryFieldPenalty = bestTokPenalty;
            primaryFieldName = tokFieldName;
            primaryValueIndex = tokValIdx;
          }
          if (bestTokPenalty > weakestFieldPenalty) {
            weakestFieldPenalty = bestTokPenalty;
            weakestFieldName = tokFieldName;
            weakestFuzzyAllowed =
              tokFieldIdx >= 0 ? fieldFuzzyAllowed[tokFieldIdx] : false;
          }
        }

        if (matchedAll) {
          if (weakestFuzzyAllowed) {
            hasDirectFuzzyEligibleHit = true;
          }
          const avgPenalty = penaltySum / pq.tokens.length;
          recordScore(
            rec.origIndex,
            Math.min(0.385, 0.28 + avgPenalty),
            primaryFieldName,
            primaryValueIndex,
            "cross-tokens",
            weakestFieldName,
          );
        }
      }
    }

    const primaryQuery = pq.punctFree || pq.compact;
    const shouldRunPass2a =
      primaryQuery.length >= minFuzzyLength &&
      (scoreMap.size === 0 ||
        (runFuzzyIfNoPrimaryHit && !hasDirectFuzzyEligibleHit));

    if (shouldRunPass2a) {
      const fuzzyFieldIndices: number[] = [];
      for (let fIdx = 0; fIdx < fields.length; fIdx++) {
        if (fields[fIdx].fuzzy !== false) fuzzyFieldIndices.push(fIdx);
      }

      if (fuzzyFieldIndices.length > 0 && primaryQuery.length >= 3) {
        if (!hasMultiTokens) {
          const singleTok = pq.compact || pq.punctFree || primaryQuery;
          for (let rIdx = 0; rIdx < recs.length; rIdx++) {
            const rec = recs[rIdx];
            let bestFuzzy: number | null = null;
            let bestFieldName: string | undefined;
            let bestValueIndex = 0;
            for (let fi = 0; fi < fuzzyFieldIndices.length; fi++) {
              const fIdx = fuzzyFieldIndices[fi];
              const vals = rec.fields[fIdx];
              const penalty = weightPenalties[fIdx];
              for (let vIdx = 0; vIdx < vals.length; vIdx++) {
                const s = scoreDamerauFuzzyValue(vals[vIdx], singleTok);
                if (s === null) continue;
                const weighted = Math.min(0.585, s + penalty * 0.4);
                if (
                  bestFuzzy === null ||
                  weighted < bestFuzzy - SCORE_EPSILON
                ) {
                  bestFuzzy = weighted;
                  bestFieldName = fields[fIdx].name;
                  bestValueIndex = vIdx;
                }
              }
            }
            if (bestFuzzy !== null) {
              recordScore(
                rec.origIndex,
                bestFuzzy,
                bestFieldName,
                bestValueIndex,
                "fuzzy",
                bestFieldName,
              );
            }
          }
        } else {
          for (let rIdx = 0; rIdx < recs.length; rIdx++) {
            const rec = recs[rIdx];
            let scoreSum = 0;
            let matchedAll = true;
            let primaryFieldName: string | undefined;
            let primaryScore = Infinity;
            let primaryValueIndex = 0;
            let weakestFieldName: string | undefined;
            let weakestFieldPenalty = -1;
            for (let tIdx = 0; tIdx < pq.tokens.length; tIdx++) {
              const tok = pq.tokens[tIdx];
              const tokCompact = pq.compactTokens[tIdx] ?? "";
              let bestTokScore: number | null = null;
              let tokFieldName: string | undefined;
              let tokFieldPenalty = 0;
              let tokValIdx = 0;
              for (let fIdx = 0; fIdx < fields.length; fIdx++) {
                const vals = rec.fields[fIdx];
                const penalty = weightPenalties[fIdx];
                const allowFuzzy = fields[fIdx].fuzzy !== false;
                for (let vIdx = 0; vIdx < vals.length; vIdx++) {
                  if (tokenMatchesFolded(vals[vIdx], tok, tokCompact)) {
                    const sc = penalty * 0.4;
                    if (bestTokScore === null || sc < bestTokScore) {
                      bestTokScore = sc;
                      tokFieldName = fields[fIdx].name;
                      tokFieldPenalty = penalty;
                      tokValIdx = vIdx;
                    }
                    continue;
                  }
                  if (allowFuzzy) {
                    const fs = scoreDamerauFuzzyValue(
                      vals[vIdx],
                      tokCompact || tok,
                    );
                    if (fs !== null) {
                      const sc = fs + penalty * 0.4;
                      if (bestTokScore === null || sc < bestTokScore) {
                        bestTokScore = sc;
                        tokFieldName = fields[fIdx].name;
                        tokFieldPenalty = penalty;
                        tokValIdx = vIdx;
                      }
                    }
                  }
                }
              }
              if (bestTokScore === null) {
                matchedAll = false;
                break;
              }
              scoreSum += bestTokScore;
              if (bestTokScore < primaryScore) {
                primaryScore = bestTokScore;
                primaryFieldName = tokFieldName;
                primaryValueIndex = tokValIdx;
              }
              if (tokFieldPenalty > weakestFieldPenalty) {
                weakestFieldPenalty = tokFieldPenalty;
                weakestFieldName = tokFieldName;
              }
            }
            if (matchedAll) {
              recordScore(
                rec.origIndex,
                Math.min(0.585, 0.42 + (scoreSum / pq.tokens.length) * 0.3),
                primaryFieldName,
                primaryValueIndex,
                "fuzzy",
                weakestFieldName,
              );
            }
          }
        }
      }
    }

    if (scoreMap.size === 0) return [];

    const results: SearchHit<T>[] = [];
    for (const [origIdx, score] of scoreMap.entries()) {
      const meta = bestFieldMap.get(origIdx);
      results.push({
        item: recs[origIdx].item,
        score,
        index: origIdx,
        ...(meta?.fieldName !== undefined
          ? {
              matchedField: meta.fieldName,
              matchedValueIndex: meta.valueIndex ?? 0,
            }
          : {}),
        ...(meta ? { matchKind: meta.matchKind } : {}),
        ...(meta?.weakestFieldName !== undefined
          ? { weakestMatchedField: meta.weakestFieldName }
          : {}),
      });
    }

    results.sort((a, b) => {
      if (Math.abs(a.score - b.score) > SCORE_EPSILON) {
        return a.score - b.score;
      }
      return a.index - b.index;
    });

    const limit = opts?.limit;
    if (limit !== undefined && limit >= 0 && results.length > limit) {
      return results.slice(0, limit);
    }
    return results;
  };

  const searchItems = (rawQuery: string, opts?: SearchQueryOptions): T[] =>
    search(rawQuery, opts).map((h) => h.item);

  const matchSet = (rawQuery: string): Set<T> => {
    const hits = search(rawQuery);
    const set = new Set<T>();
    for (let i = 0; i < hits.length; i++) {
      set.add(hits[i].item);
    }
    return set;
  };

  return { search, searchItems, matchSet };
}
