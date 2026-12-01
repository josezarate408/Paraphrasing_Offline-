// Target resolution and apply safety for the panel.
//
// A captured selection goes stale in two ordinary ways: the writer
// clicks into the panel (so the editor is no longer the "active" view
// and a naive read finds nothing), or the writer changes the note after
// capturing. These pure helpers hold the decisions the view makes in
// both cases, so they can be tested without an editor.

/**
 * The outcome of reading the editors live at click time:
 * - found: some editor currently holds a selection;
 * - empty: editors exist but none holds a selection (the writer has
 *   deselected, so any cached target is stale);
 * - unavailable: no editor could be read at all (the cached target is
 *   the only evidence either way).
 */
export type LiveTarget<T> =
	| { kind: 'found'; target: T }
	| { kind: 'empty' }
	| { kind: 'unavailable' };

/**
 * Which target a lead action acts on. A live selection always wins over
 * the cache; a confirmed empty live read clears the cache; an
 * unavailable read falls back to the cache, whose writes are still
 * guarded by checkApplyTarget.
 */
export function resolveTarget<T>(
	live: LiveTarget<T>,
	cached: T | null,
): T | null {
	if (live.kind === 'found') return live.target;
	if (live.kind === 'empty') return null;
	return cached;
}

export interface ApplyTargetInput {
	/** File the captured editor showed at capture time, if known. */
	capturedFilePath: string | null;
	/** File that same editor shows now, or null when it is gone. */
	currentFilePath: string | null;
	/** The text captured at capture time. */
	capturedText: string;
	/** The text the captured range holds now. */
	currentRangeText: string;
}

export interface ApplyTargetCheck {
	ok: boolean;
	reason: 'file-changed' | 'range-changed' | null;
}

/**
 * Whether a captured target is still safe to write over: the editor
 * must still show the same file, and the captured range must still hold
 * exactly the captured text. Anything else means the note moved under
 * the capture and the write must not land.
 */
export function checkApplyTarget(
	input: ApplyTargetInput,
): ApplyTargetCheck {
	if (
		input.capturedFilePath !== null &&
		input.currentFilePath !== input.capturedFilePath
	) {
		return { ok: false, reason: 'file-changed' };
	}
	if (input.currentRangeText !== input.capturedText) {
		return { ok: false, reason: 'range-changed' };
	}
	return { ok: true, reason: null };
}
