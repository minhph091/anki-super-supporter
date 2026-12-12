import { lookupHanzii, lookupMdbgFallback } from '../hanzii.js';
import type { DictionaryProvider } from './types.js';

export const zhDictionaryProvider: DictionaryProvider = {
  lang: 'zh',
  lookup: (word) => lookupHanzii(word),
  lookupFallback: (word) => lookupMdbgFallback(word),
};
