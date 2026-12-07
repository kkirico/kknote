import {
	EditorContent,
	useEditor,
	type Editor as TiptapEditor,
	type UseEditorOptions,
} from "@tiptap/react";
import { useLayoutEffect, useRef, useState } from "react";
import type { JSONContent } from "../shared/types";
import { extensions } from "./extensions";
import { isComposingKey } from "./ime";

interface Props {
	content: JSONContent;
	onChange: (content: JSONContent) => void;
	onReady: (editor: TiptapEditor | null) => void;
	onLink: () => void;
}
export function Editor({ content, onChange, onReady, onLink }: Props) {
	const callbacks = useRef({ onChange, onLink });
	callbacks.current = { onChange, onLink };
	const [options] = useState<UseEditorOptions>(() => ({
		extensions,
		content,
		autofocus: false,
		enableContentCheck: true,
		onUpdate: ({ editor }) => callbacks.current.onChange(editor.getJSON()),
		editorProps: {
			attributes: {
				"aria-label": "메모 본문",
				role: "textbox",
				"aria-multiline": "true",
			},
			handleDOMEvents: {
				keydown: (view, event) => isComposingKey(event, view.composing),
			},
			handleKeyDown: (_view, event) => {
				if (
					(event.metaKey || event.ctrlKey) &&
					event.key.toLowerCase() === "k"
				) {
					event.preventDefault();
					callbacks.current.onLink();
					return true;
				}
				return false;
			},
			handleClick: (_view, _pos, event) => {
				const link = (event.target as Element).closest("a");
				if (link && (event.metaKey || event.ctrlKey)) {
					event.preventDefault();
					void window.kknote.openExternal(link.href);
					return true;
				}
				return false;
			},
		},
	}));
	const editor = useEditor(options);
	useLayoutEffect(() => {
		if (!editor) return;
		onReady(editor);
		editor.commands.setTextSelection(editor.state.doc.content.size);
		editor.view.focus();
		return () => onReady(null);
	}, [editor]);
	return <EditorContent editor={editor} className="editor-container" />;
}
