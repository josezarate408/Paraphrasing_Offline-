// Extract plain text from an imported file. Supported: TXT, MD, DOCX.
// PDF is not supported in this version; the caller states that plainly in
// the import UI rather than pretending.

import { readZipEntries } from './zip';

export const SUPPORTED_EXTENSIONS = ['txt', 'md', 'markdown', 'docx'];

export function fileExtension(fileName: string): string {
	const dot = fileName.lastIndexOf('.');
	return dot === -1 ? '' : fileName.slice(dot + 1).toLowerCase();
}

export function isSupportedFile(fileName: string): boolean {
	return SUPPORTED_EXTENSIONS.includes(fileExtension(fileName));
}

function decodeEntities(xml: string): string {
	return xml
		.replace(/&lt;/g, '<')
		.replace(/&gt;/g, '>')
		.replace(/&quot;/g, '"')
		.replace(/&apos;/g, "'")
		.replace(/&#(\d+);/g, (_m, code: string) =>
			String.fromCodePoint(Number(code)),
		)
		.replace(/&amp;/g, '&');
}

/** Convert WordprocessingML to plain text, one line per paragraph. */
export function docxXmlToText(xml: string): string {
	const withBreaks = xml
		.replace(/<w:tab[^>]*\/>/g, '\t')
		.replace(/<w:br[^>]*\/>/g, '\n')
		.replace(/<\/w:p>/g, '\n\n')
		.replace(/<[^>]+>/g, '');
	return decodeEntities(withBreaks)
		.replace(/[ \t]+\n/g, '\n')
		.replace(/\n{3,}/g, '\n\n')
		.trim();
}

export async function extractText(
	fileName: string,
	buffer: ArrayBuffer,
): Promise<string> {
	const ext = fileExtension(fileName);
	if (ext === 'txt' || ext === 'md' || ext === 'markdown') {
		return new TextDecoder('utf-8').decode(buffer).trim();
	}
	if (ext === 'docx') {
		const entries = await readZipEntries(buffer);
		const documentXml = entries.get('word/document.xml');
		if (!documentXml) {
			throw new Error('That .docx file has no readable document body.');
		}
		return docxXmlToText(new TextDecoder('utf-8').decode(documentXml));
	}
	throw new Error(`.${ext || '?'} files are not supported.`);
}
