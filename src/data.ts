// Typed access to the two bundled data files: our own paraphrase library
// and our own word bank. Both were written for the Argument Library project
// and are reused here as the owner's own content.

import paraphraseJson from './data/paraphrases.json';
import bankJson from './data/bank.json';
import type { BankEntry, ParaphraseEntry } from './core/types';

interface ParaphraseShape {
	entries: ParaphraseEntry[];
}

interface BankShape {
	entries: BankEntry[];
}

const paraphraseData = paraphraseJson as ParaphraseShape;
const bankData = bankJson as BankShape;

export const PARAPHRASES: ParaphraseEntry[] = paraphraseData.entries;
export const BANK: BankEntry[] = bankData.entries;
