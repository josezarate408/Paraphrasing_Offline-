export interface TextSpan {
	start: number;
	end: number;
}

const PROTECTED_PATTERNS = [
	// Layout, Markdown, and references. Preserve the whole line for syntax
	// whose interpretation depends on spacing or punctuation.
	/^---[ \t]*\r?\n(?:[\s\S]*?\r?\n)?---[ \t]*(?=\r?\n|$)/g,
	/^[ \t]*(`{3,}|~{3,})[^\r\n]*(?:\r?\n[\s\S]*?(?:^[ \t]*\1[`~]*[ \t]*(?=\r?$)|(?![\s\S]))|(?![\s\S]))/gm,
	/^[ \t]*(?:#{1,6}(?:[ \t]|$)|>|\||[-*+] |\d+[.)] |\S.*\|.*\|).*/gm,
	/^\S[^\r\n]*\r?\n[ \t]*(?:={2,}|-{2,})[ \t]*(?=\r?$)/gm,
	/^[ \t]*(?:#{1,6}[ \t]+)?(?:references|bibliography|works cited)\b[ \t]*:?[ \t]*(?=\r?$)[\s\S]*/gim,
	/^[ \t]*(?:(?:[A-Z][\p{L}\p{M}&/-]*|and|or|of|the|at|for|in|to|with)[ \t]+){0,8}[A-Z][\p{L}\p{M}&/-]*[ \t]*:?[ \t]*(?=\r?$)/gmu,
	/^\s*<(?:!--|\/?[A-Za-z][^>]*>).*$/gm,
	/\[\[[^\r\n]*?\]\]|!?\[[^\r\n\]]*\](?:\([^\r\n)]*\)|\[[^\r\n\]]*\])?|\([^()\r\n]*\)/g,
	/\b(?:https?:\/\/|www\.|doi:\s*|10\.\d{4,9}\/)[^\s<>"“”]+|\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/gi,
	/`+`?[^`]*`+|\$\$[\s\S]*?\$\$|\$[^\r\n$]+\$|\*\*[^\r\n*]+\*\*|__[^\r\n_]+__|\*[^\r\n*]+\*|_[^\r\n_]+_/g,
	/“[\s\S]*?”|"(?:\\.|[^"\\])*"|«[\s\S]*?»/g,
	/(?:^|[^\p{L}\p{N}])[‘'][^\r\n]*?[^\s][’'](?![\p{L}\p{N}])/gu,
	/\b(?:e\.g\.|i\.e\.|et al\.|(?:Dr|Mr|Mrs|Ms|Prof|Fig|Eq|vs|etc)\.)|\b(?:[A-Z]\.){2,}|\b[A-Z]\.\s+(?=[A-Z])/g,
	/\b(?:January|February|March|April|May|June|July|August|September|October|November|December|Jan\.|Feb\.|Mar\.|Apr\.|Jun\.|Jul\.|Aug\.|Sep\.|Sept\.|Oct\.|Nov\.|Dec\.)\s+\d{1,2}\b/gi,
	/[\p{L}\p{N}]+(?:[-‑–_/.][\p{L}\p{N}]+)+|[\p{L}\p{N}_]*\p{N}[\p{L}\p{N}_.]*|\b[A-Z]{2,}\b|\b[A-Z][a-z]+(?:[ \t]+[A-Z][a-z]+)+\b/gu,
	/\b(?:may|might|could|suggests?|suggested|appears?|appeared|likely|unlikely|possibly|possible|uncertain(?:ty)?|seems?|seemed|tends?\s+to|tended\s+to|indicates?|indicated|discuss(?:es|ed)?|not|never|no|only)\b/giu,
	/\bwork permits?\b/gi,
];

export function protectedSpans(text: string, protectedPhrases: string): TextSpan[] {
	const spans: TextSpan[] = [];
	const add = (pattern: RegExp, wholeTerm = false) => {
		for (const match of text.matchAll(pattern)) {
			const start = match.index;
			const end = start + match[0].length;
			if (wholeTerm && (/[\p{L}\p{N}_]$/u.test(text.slice(Math.max(0, start - 2), start))
				|| /^[\p{L}\p{N}_]/u.test(text.slice(end, end + 2)))) continue;
			spans.push({ start, end });
		}
	};
	PROTECTED_PATTERNS.forEach((pattern) => add(pattern));
	for (const phrase of protectedPhrases.split(/[,\r\n]/).map((value) => value.trim())) {
		if (!phrase) continue;
		const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
		add(new RegExp(escaped, 'giu'), true);
	}
	const merged: TextSpan[] = [];
	for (const span of spans.sort((a, b) => a.start - b.start || a.end - b.end)) {
		const last = merged[merged.length - 1];
		if (last && last.end >= span.start) last.end = Math.max(last.end, span.end);
		else merged.push(span);
	}
	return merged;
}
