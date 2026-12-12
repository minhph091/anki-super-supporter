import { lookupHanzii, lookupMdbgFallback } from '../hanzii.js';
import type { DictionaryProvider } from './types.js';

export const zhDictionaryProvider: DictionaryProvider = {
  lang: 'zh',
  lookup: (word, options) => lookupHanzii(word, options),
  lookupFallback: (word) => lookupMdbgFallback(word),
};
