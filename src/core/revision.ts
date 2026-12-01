import { protectedSpans } from './revision-protection';
import type { TextSpan } from './revision-protection';
import type { BankEntry } from './types';

export const REVISION_LEVELS = ['Light', 'Moderate', 'Substantial'] as const;
export type RevisionLevel = (typeof REVISION_LEVELS)[number];
export type Confidence = 'High' | 'Medium';
type ChangeKind = 'Spelling' | 'Grammar' | 'Punctuation' | 'Repetition removal'
	| 'Sentence restructuring' | 'Transition improvement' | 'Clarity';

export interface RevisionEdit extends TextSpan {
	original: string;
	replacement: string;
	kind: ChangeKind;
	confidence: Confidence;
}

export interface RevisionOption {
	level: RevisionLevel;
	edits: RevisionEdit[];
	text: string;
	confidence: Confidence;
	fallback: boolean;
}

const SUBJECT = /(?:I\b|(?:we|they|he|she|it|you)\b)/;
const AFTER_DID = new Map([
	['went', 'go'], ['took', 'take'], ['wrote', 'write'], ['chose', 'choose'],
	['made', 'make'], ['gave', 'give'], ['bought', 'buy'], ['brought', 'bring'],
]);
const SPELLING = new Map([
	['teh', 'the'], ['recieve', 'receive'], ['recieved', 'received'],
	['seperate', 'separate'], ['occured', 'occurred'], ['becuase', 'because'],
]);
const SPLIT_TRANSITIONS = new Map([
	['however', 'However'], ['nevertheless', 'Nevertheless'],
	['therefore', 'Therefore'], ['consequently', 'Consequently'],
	['in contrast', 'In contrast'], ['in addition', 'In addition'],
]);

function isSentenceStart(line: string, index: number): boolean {
	let prior = index;
	while (prior > 0 && /[ \t]/.test(line.charAt(prior - 1))) prior--;
	return prior === 0 || (prior < index && /[.!?]/.test(line.charAt(prior - 1)));
}

function capitalize(word: string): string {
	return word.charAt(0).toUpperCase() + word.slice(1);
}

export function renderRevision(original: string, edits: readonly RevisionEdit[]): string {
	let cursor = 0;
	const segments: string[] = [];
	for (const edit of edits) {
		segments.push(original.slice(cursor, edit.start), edit.replacement);
		cursor = edit.end;
	}
	segments.push(original.slice(cursor));
	return segments.join('');
}

export function reviseText(
	text: string,
	bank: readonly BankEntry[],
	protectedPhrases = '',
	versions: Partial<Record<RevisionLevel, number>> = {},
): RevisionOption[] {
	const locked = protectedSpans(text, protectedPhrases);
	const edits: RevisionEdit[][] = [[], [], []];
	const byLevel = (rank: number) => edits[rank]!;
	let lockCursor = 0;
	let lineEditStart: number[] = [];

	function add(rank: number, start: number, original: string, replacement: string,
		kind: ChangeKind, confidence: Confidence = 'Medium'): boolean {
		const end = start + original.length;
		if (original === replacement || text.slice(start, end) !== original) return false;
		for (let i = lockCursor; i < locked.length; i++) {
			const span = locked[i]!;
			if (span.start >= end) break;
			if (span.end > start) return false;
		}
		const level = byLevel(rank);
		for (let i = lineEditStart[rank]!; i < level.length; i++) {
			const edit = level[i]!;
			if (start < edit.end && end > edit.start) return false;
		}
		level.push({ start, end, original, replacement, kind, confidence });
		return true;
	}

	const agreement = /\b(I|[Ww]e|[Tt]hey|[Yy]ou|[Tt]his|[Tt]hese|[Tt]hose) (has|is|are|was|were)(?= [a-z])/g;
	const did = /\b(?:did|didn['’]t|did not) (went|took|wrote|chose|made|gave|bought|brought)\b/g;
	const introductory = new RegExp(`(For example|For instance|In addition|As a result)( +)(?=${SUBJECT.source})`, 'g');
	const concessive = new RegExp(
		`Although (I|we|they|he|she|it|you) ([a-z]+(?: [a-z]+){1,8}), (I|we|they|he|she|it|you) ([a-z]+(?: [a-z]+){1,12})(?=\\.(?:[ \\t]|$))`,
		'g',
	);
	const passive = new RegExp(
		`The ([a-z]+(?: [a-z]+){0,5}) (?:was|were) (reviewed|completed|submitted|checked|prepared|approved|signed|recorded|measured) by (me|us|them)(?=[.!?](?:[ \t]|$))`,
		'g',
	);
	const agents = { me: 'I', us: 'We', them: 'They' } as const;
	const joins = /\.([ \t]+)(However|Nevertheless|Therefore|Consequently|In contrast|In addition)(?=, (?:I|we|they|he|she|it|you)\b)/g;
	const split = /;([ \t]+)(however|nevertheless|therefore|consequently|in contrast|in addition)(?=, (?:I|we|they|he|she|it|you)\b)/g;
	const purpose = /In order to(?= [a-z]+)/g;
	const transitionPool = bank.find((entry) => entry.headword === 'for example'
		&& entry.group === 'Linking phrases')?.alternatives ?? [];

	// Scan editable lines, then use sentence boundaries inside each line.
	// Keeping line endings out of edits preserves paragraphs and Markdown.
	for (const lineMatch of text.matchAll(/[^\r\n]+/g)) {
		const line = lineMatch[0];
		const offset = lineMatch.index;
		lineEditStart = edits.map((level) => level.length);
		while (locked[lockCursor] && locked[lockCursor]!.end <= offset) lockCursor++;
		const lineEnd = offset + line.length;
		let visible = '';
		let cursor = offset;
		for (let i = lockCursor; i < locked.length; i++) {
			const span = locked[i]!;
			if (span.start >= lineEnd) break;
			const start = Math.max(cursor, span.start);
			const end = Math.min(lineEnd, span.end);
			visible += text.slice(cursor, start) + '\0'.repeat(end - start);
			cursor = end;
		}
		visible += text.slice(cursor, lineEnd);
		if (!visible.trim()) continue;

		const edit = (rank: number, at: number, original: string, replacement: string,
			kind: ChangeKind, confidence?: Confidence) =>
			add(rank, offset + at, original, replacement, kind, confidence);

		for (const match of visible.matchAll(agreement)) {
			if (!isSentenceStart(visible, match.index)) continue;
			const subject = match[1]!;
			const verb = match[2]!;
			const singular = subject.toLowerCase() === 'this';
			let replacement: string | undefined;
			if (subject === 'I') {
				if (verb === 'has') replacement = 'have';
				else if (verb === 'is' || verb === 'are') replacement = 'am';
			} else if (singular && verb === 'are') {
				replacement = 'is';
			} else if (!singular) {
				if (verb === 'has') replacement = 'have';
				else if (verb === 'is') replacement = 'are';
				else if (verb === 'was') replacement = 'were';
			}
			if (replacement) edit(0, match.index + subject.length + 1, verb, replacement, 'Grammar', 'High');
		}
		for (const match of line.matchAll(did)) {
			const verb = match[1]!;
			edit(0, match.index + match[0].length - verb.length, verb, AFTER_DID.get(verb)!, 'Grammar', 'High');
		}
		for (const match of visible.matchAll(/(?:teh|recieved?|seperate|occured|becuase)/gi)) {
			const word = match[0];
			const end = match.index + word.length;
			if (/[\p{L}\p{N}\p{M}_'’-]$/u.test(line.slice(Math.max(0, match.index - 2), match.index))
				|| /^[\p{L}\p{N}\p{M}_'’-]/u.test(line.slice(end, end + 2))) continue;
			const correction = SPELLING.get(word.toLowerCase())!;
			if (word === word.toLowerCase() || (match.index === 0 && word === capitalize(word.toLowerCase()))) {
				edit(0, match.index, word, word === word.toLowerCase() ? correction : capitalize(correction), 'Spelling', 'High');
			}
		}
		for (const match of visible.matchAll(/\b([Tt]he|[Aa]|[Aa]n) \1\b|\b(The|A|An) (the|a|an)\b/g)) {
			const article = match[1] ?? match[2]!;
			if (article.toLowerCase() !== match[0].split(' ')[1]?.toLowerCase()) continue;
			edit(0, match.index + article.length, match[0].slice(article.length), '', 'Repetition removal', 'High');
		}
		for (const match of visible.matchAll(/[a-z]([ \t]+)(?=[,.!?](?:[ \t]|$))/g)) {
			edit(0, match.index + 1, match[1]!, '', 'Punctuation', 'High');
		}

		for (const match of visible.matchAll(introductory)) {
			if (!isSentenceStart(visible, match.index)) continue;
			const marker = match[1]!;
			edit(0, match.index + marker.length, match[2]!, ', ', 'Punctuation', 'High');
		}
		for (const match of visible.matchAll(purpose)) {
			if (!isSentenceStart(visible, match.index)) continue;
			edit(1, match.index, match[0], 'To', 'Clarity');
		}
		for (const match of visible.matchAll(split)) {
			const marker = match[2]!;
			// If the next line also ends in an unfinished dependent
			// clause, a period could change its scope.
			const before = visible.slice(0, match.index);
			if (!/[a-z]$/i.test(before) || /(?:^|[.!?] )\s*(?:If|Unless|Although|While|Because)\b/.test(before)) continue;
			edit(1, match.index, match[0], `. ${SPLIT_TRANSITIONS.get(marker)!}`, 'Sentence restructuring');
		}

		for (const match of visible.matchAll(concessive)) {
			if (!isSentenceStart(visible, match.index)) continue;
			const [, dependentSubject, dependent, mainSubject, main] = match;
			const clauses = `${dependent} ${main}`;
			if (/\b(?:and|or|but|if|unless|because|while|although|that|than|which|who|when|where)\b/.test(clauses)) continue;
			// Clause moves are declined when a pronoun changes its order
			// relative to a different pronoun or an explicit noun phrase.
			if (dependentSubject !== mainSubject || !/^(?:I|we|you)$/.test(dependentSubject ?? '')) continue;
			const replacement = (versions.Substantial ?? 0) % 2
				? `${capitalize(dependentSubject!)} ${dependent}. However, ${mainSubject} ${main}`
				: `${capitalize(mainSubject!)} ${main}, although ${dependentSubject} ${dependent}`;
			edit(2, match.index, match[0], replacement, 'Sentence restructuring');
		}
		for (const match of visible.matchAll(passive)) {
			if (!isSentenceStart(visible, match.index)) continue;
			const [, object, verb, agent] = match;
			if (!object || /\b(?:and|or|of|by|with|that|which)\b/.test(object)) continue;
			edit(2, match.index, match[0], `${agents[agent as keyof typeof agents]} ${verb} the ${object}`, 'Sentence restructuring');
		}
		for (const match of visible.matchAll(joins)) {
			if (!/[a-z]/.test(visible.charAt(match.index - 1))) continue;
			const previous = visible.slice(0, match.index).split(/[.!?]/).pop() ?? '';
			const terminal = visible.slice(match.index + match[0].length).match(/[.!?](?=[ \t]|$)/)?.[0];
			if (terminal !== '.') continue;
			if (/^\s*(?:If|Unless|Although|While|Because)\b/.test(previous)) continue;
			edit(2, match.index, match[0], `; ${match[2]!.toLowerCase()}`, 'Sentence restructuring');
		}

		// A syntax-matched connective may accompany structural edits in
		// an alternate version. No content-word synonym is auto-applied.
		const moderateStructural = byLevel(1).slice(lineEditStart[1]).some((change) => change.kind === 'Sentence restructuring');
		const substantialStructural = byLevel(2).length > lineEditStart[2]!;
		if (transitionPool.includes('for instance')) {
			for (const rank of [1, 2]) {
				const level = REVISION_LEVELS[rank]!;
				if (!(versions[level] ?? 0) || (versions[level] ?? 0) % 2 === 0) continue;
				if (rank === 1 ? !moderateStructural : !moderateStructural && !substantialStructural) continue;
				const example = /For example(?=, )/g;
				for (const match of visible.matchAll(example)) {
					if (!isSentenceStart(visible, match.index)) continue;
					edit(rank, match.index, match[0], 'For instance', 'Transition improvement');
				}
			}
		}
	}

	const light = byLevel(0).sort((a, b) => a.start - b.start);
	const merge = (base: RevisionEdit[], candidates: RevisionEdit[]) => {
		const sorted = [...base, ...candidates].sort((a, b) => a.start - b.start || a.end - b.end);
		// Earlier levels win on overlaps so a structural edit cannot
		// reintroduce an error already corrected by a lighter option.
		const rejected = new Set<RevisionEdit>();
		let baseIndex = 0;
		for (const candidate of sorted) {
			while (base[baseIndex] && base[baseIndex]!.end <= candidate.start) baseIndex++;
			const overlap = base[baseIndex];
			if (overlap && candidate !== overlap && candidate.start < overlap.end && candidate.end > overlap.start) rejected.add(candidate);
		}
		return sorted.filter((candidate) => !rejected.has(candidate));
	};
	const moderate = merge(light, byLevel(1));
	const substantial = merge(moderate, byLevel(2));
	const fallback = !substantial.some((edit) => edit.kind === 'Sentence restructuring' && !moderate.includes(edit));

	return REVISION_LEVELS.map((level, index) => {
		const changes = [light, moderate, fallback ? moderate : substantial][index]!;
		return {
			level,
			edits: changes,
			text: renderRevision(text, changes),
			confidence: changes.some((edit) => edit.confidence === 'Medium') ? 'Medium' : 'High',
			fallback: level === 'Substantial' && fallback,
		};
	});
}
