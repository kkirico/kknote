import { expect, test } from "@playwright/test";
import type { Editor as TiptapEditor } from "@tiptap/react";
import { createServer, type Server } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, resolve, sep } from "node:path";
import type { Notebook } from "../src/shared/types";

let server: Server;
let url: string;
test.beforeAll(async () => {
	const root = resolve("out/renderer");
	server = createServer(async (request, response) => {
		const pathname = new URL(request.url!, "http://localhost").pathname;
		const file = join(root, pathname === "/" ? "index.html" : pathname);
		if (!file.startsWith(root + sep)) {
			response.writeHead(403).end();
			return;
		}
		try {
			const body = await readFile(file);
			const types: Record<string, string> = {
				".html": "text/html",
				".js": "text/javascript",
				".css": "text/css",
			};
			response.setHeader(
				"Content-Type",
				types[extname(file)] || "application/octet-stream",
			);
			response.end(body);
		} catch {
			response.writeHead(404).end();
		}
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	const address = server.address();
	if (!address || typeof address === "string")
		throw new Error("테스트 서버 주소 없음");
	url = `http://127.0.0.1:${address.port}`;
});
test.afterAll(async () => {
	await new Promise<void>((resolve, reject) =>
		server.close((error) => (error ? reject(error) : resolve())),
	);
});
test.beforeEach(async ({ page }) => {
	await page.addInitScript(() => {
		let book: Notebook = {
			version: 1,
			activeId: "existing",
			notes: [
				{
					id: "existing",
					createdAt: "2026-12-07T00:00:00Z",
					updatedAt: "2026-12-07T00:00:00Z",
					content: {
						type: "doc",
						content: [
							{
								type: "paragraph",
								content: [{ type: "text", text: "기존 메모 한" }],
							},
						],
					},
				},
			],
		};
		window.kknote = {
			load: async () => structuredClone(book),
			save: async (next) => {
				book = structuredClone(next);
				localStorage.setItem("notebook", JSON.stringify(book));
			},
			hide: () => {
				document.body.dataset.hidden = "true";
			},
			openExternal: async () => {},
			openDataFolder: async () => {},
			onFlush: () => () => {},
			onCommand: () => () => {},
		};
		const saved = localStorage.getItem("notebook");
		if (saved) book = JSON.parse(saved);
	});
	await page.goto(url);
	await expect(page.locator(".tiptap")).toHaveText("기존 메모 한");
	await expect(page.getByRole("status")).toHaveText("저장됨");
	await page.locator(".tiptap").evaluate((element) => {
		const ed = (element as HTMLElement & { editor: TiptapEditor }).editor;
		ed.commands.setTextSelection(ed.state.doc.content.size - 1);
		ed.view.focus();
	});
});

for (const flags of [
	{ isComposing: true, keyCode: 8 },
	{ isComposing: false, keyCode: 229 },
]) {
	test(`조합 키를 Backspace 명령으로 처리하지 않는다 ${JSON.stringify(flags)}`, async ({
		page,
	}) => {
		const editor = page.locator(".tiptap");
		await editor.evaluate((element) => {
			const ed = (element as HTMLElement & { editor: TiptapEditor }).editor;
			ed.commands.setTextSelection({ from: 7, to: 8 });
		});
		const prevented = await editor.evaluate((element, flags) => {
			const event = new KeyboardEvent("keydown", {
				key: "Backspace",
				code: "Backspace",
				bubbles: true,
				cancelable: true,
				...flags,
			});
			element.dispatchEvent(event);
			return event.defaultPrevented;
		}, flags);
		await expect(editor).toHaveText("기존 메모 한");
		expect(prevented).toBe(false);
		await page.keyboard.press("Backspace");
		await expect(editor).toHaveText("기존 메모 ");
	});
}

test("229 조합 키로 창을 숨기거나 메모를 만들지 않는다", async ({ page }) => {
	const editor = page.locator(".tiptap");
	await editor.dispatchEvent("keydown", {
		key: "Escape",
		keyCode: 229,
		isComposing: false,
	});
	expect(await page.locator("body").getAttribute("data-hidden")).toBeNull();
	await editor.dispatchEvent("keydown", {
		key: "n",
		code: "KeyN",
		metaKey: true,
		keyCode: 229,
		isComposing: false,
	});
	await expect(page.locator(".page-count")).toHaveText("1/1");
	await expect(editor).toHaveText("기존 메모 한");
});

test("편집기가 조합 중이면 isComposing이 빠진 단축키도 무시한다", async ({
	page,
}) => {
	const editor = page.locator(".tiptap");
	await editor.dispatchEvent("compositionstart", { data: "" });
	await editor.dispatchEvent("keydown", {
		key: "n",
		code: "KeyN",
		metaKey: true,
		keyCode: 78,
		isComposing: false,
	});
	await expect(page.locator(".page-count")).toHaveText("1/1");
	await expect(editor).toHaveText("기존 메모 한");
});

test("조합 경계의 Enter를 줄바꿈 명령으로 처리하지 않는다", async ({
	page,
}) => {
	const editor = page.locator(".tiptap");
	await editor.dispatchEvent("keydown", {
		key: "Enter",
		code: "Enter",
		keyCode: 13,
		isComposing: true,
	});
	await expect(editor.locator("p")).toHaveCount(1);
	await page.keyboard.press("Enter");
	await expect(editor.locator("p")).toHaveCount(2);
});

test("감속 상태의 연속 한글 조합과 저장 중에도 편집기를 다시 설정하지 않는다", async ({
	page,
}) => {
	const editor = page.locator(".tiptap");
	await editor.evaluate((element) => {
		const ed = (element as HTMLElement & { editor: TiptapEditor }).editor;
		ed.commands.setTextSelection(4);
		const updates: boolean[] = [];
		Object.assign(window, { optionUpdatesDuringComposition: updates });
		const setOptions = ed.setOptions.bind(ed);
		ed.setOptions = (options) => {
			if (ed.view.composing) updates.push(true);
			setOptions(options);
		};
	});
	const session = await page.context().newCDPSession(page);
	await session.send("Emulation.setCPUThrottlingRate", { rate: 12 });
	try {
		for (const text of ["ㅎ", "하", "한"]) {
			await session.send("Input.imeSetComposition", {
				text,
				selectionStart: 1,
				selectionEnd: 1,
			});
			await expect(editor).toHaveText(`기존 ${text}메모 한`);
		}
		await session.send("Input.insertText", { text: "한" });
		for (const text of ["ㄱ", "그", "글"]) {
			await session.send("Input.imeSetComposition", {
				text,
				selectionStart: 1,
				selectionEnd: 1,
			});
			await expect(editor).toHaveText(`기존 한${text}메모 한`);
		}
		await session.send("Input.insertText", { text: "글" });
		await expect(editor).toHaveText("기존 한글메모 한");
		await expect(page.getByRole("status")).toHaveText("저장됨");
		expect(
			await page.evaluate(
				() =>
					(window as unknown as { optionUpdatesDuringComposition: boolean[] })
						.optionUpdatesDuringComposition.length,
			),
		).toBe(0);
	} finally {
		await session.send("Emulation.setCPUThrottlingRate", { rate: 1 });
		await session.detach();
	}
	await page.reload();
	await expect(page.locator(".tiptap")).toHaveText("기존 한글메모 한");
});

test("조합이 아닐 때 메모 생성과 링크 편집은 계속 동작한다", async ({
	page,
}) => {
	await page.keyboard.press("Meta+n");
	await expect(page.locator(".page-count")).toHaveText("2/2");
	await page.keyboard.insertText("새 메모");
	await page.keyboard.press("Meta+a");
	await page.keyboard.press("Meta+k");
	await page.getByLabel("링크 주소").fill("javascript:alert(1)");
	await page.getByRole("button", { name: "적용", exact: true }).click();
	await expect(page.getByRole("alert")).toContainText("http");
	await page.getByLabel("링크 주소").fill("https://example.com/reference");
	await page.getByRole("button", { name: "적용", exact: true }).click();
	await expect(page.locator(".tiptap a")).toHaveAttribute(
		"href",
		"https://example.com/reference",
	);
	await expect(page.locator(".tiptap a")).toHaveText("새 메모");
	await page.getByRole("button", { name: "이전 메모", exact: true }).click();
	await expect(page.locator(".tiptap")).toHaveText("기존 메모 한");
});
