export function isComposingKey(
	event: Pick<KeyboardEvent, "isComposing" | "keyCode">,
	viewComposing = false,
): boolean {
	return event.isComposing || event.keyCode === 229 || viewComposing;
}
