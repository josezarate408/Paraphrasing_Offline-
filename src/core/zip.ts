// A minimal read-only zip reader, enough to pull word/document.xml out of
// a .docx file. Supports stored (0) and deflated (8) entries. Uses the
// platform DecompressionStream, available in Obsidian's webview and in
// current Node, so there are no runtime dependencies.

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
	const stream = new DecompressionStream('deflate-raw');
	const writer = stream.writable.getWriter();
	void writer.write(data as BufferSource);
	void writer.close();
	const chunks: Uint8Array[] = [];
	const reader = stream.readable.getReader();
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		if (value) chunks.push(value);
	}
	const total = chunks.reduce((sum, c) => sum + c.length, 0);
	const out = new Uint8Array(total);
	let offset = 0;
	for (const chunk of chunks) {
		out.set(chunk, offset);
		offset += chunk.length;
	}
	return out;
}

/** Read every entry of a zip archive into a name to bytes map. */
export async function readZipEntries(
	buffer: ArrayBuffer,
): Promise<Map<string, Uint8Array>> {
	const view = new DataView(buffer);
	const bytes = new Uint8Array(buffer);

	// Find the End Of Central Directory record by scanning backwards.
	let eocd = -1;
	const minOffset = Math.max(0, view.byteLength - 65557);
	for (let i = view.byteLength - 22; i >= minOffset; i--) {
		if (view.getUint32(i, true) === EOCD_SIGNATURE) {
			eocd = i;
			break;
		}
	}
	if (eocd === -1) throw new Error('Not a zip file.');

	const count = view.getUint16(eocd + 10, true);
	let offset = view.getUint32(eocd + 16, true);
	const decoder = new TextDecoder('utf-8');
	const entries = new Map<string, Uint8Array>();

	for (let n = 0; n < count; n++) {
		if (view.getUint32(offset, true) !== CENTRAL_SIGNATURE) break;
		const method = view.getUint16(offset + 10, true);
		const compressedSize = view.getUint32(offset + 20, true);
		const nameLength = view.getUint16(offset + 28, true);
		const extraLength = view.getUint16(offset + 30, true);
		const commentLength = view.getUint16(offset + 32, true);
		const localOffset = view.getUint32(offset + 42, true);
		const name = decoder.decode(
			bytes.subarray(offset + 46, offset + 46 + nameLength),
		);

		if (view.getUint32(localOffset, true) === LOCAL_SIGNATURE) {
			const localNameLength = view.getUint16(localOffset + 26, true);
			const localExtraLength = view.getUint16(localOffset + 28, true);
			const dataStart =
				localOffset + 30 + localNameLength + localExtraLength;
			const compressed = bytes.subarray(
				dataStart,
				dataStart + compressedSize,
			);
			if (method === 0) {
				entries.set(name, new Uint8Array(compressed));
			} else if (method === 8) {
				entries.set(name, await inflateRaw(compressed));
			}
		}
		offset += 46 + nameLength + extraLength + commentLength;
	}
	return entries;
}
