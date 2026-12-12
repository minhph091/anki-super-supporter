import { lookupDaum, lookupDaumFallback } from '../daum.js';
import type { DictionaryProvider } from './types.js';

export const koDictionaryProvider: DictionaryProvider = {
  lang: 'ko',
  lookup: (word) => lookupDaum(word),
  lookupFallback: (word) => lookupDaumFallback(word),
};
