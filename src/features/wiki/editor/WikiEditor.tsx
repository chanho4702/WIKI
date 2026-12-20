import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type DragEvent,
} from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import { posToDOMRect } from "@tiptap/core";
import Placeholder from "@tiptap/extension-placeholder";
import GlobalDragHandle from "tiptap-extension-global-drag-handle";
import type { Editor, Extensions } from "@tiptap/core";
import type { ReactNode } from "react";
import type { Attachment, User } from "../store/types";
import { useWikiLinkCache, type WikiLinkCache } from "../lib/useWikiLinkCache";
import type { WikiLinkTarget } from "../lib/wikiLinks";
import { listChildren, lookupPagesByTitle, searchPageTitles } from "../store/wikiStore";
import { buildBaseExtensions } from "./extensions/base";
import { WikiLinkSuggestion } from "./extensions/wikiLinkSuggestion";
import { UserMentionSuggestion } from "./extensions/userMentionSuggestion";
import { DateSuggestion } from "./extensions/dateSuggestion";
import { BlockShortcuts } from "./extensions/blockShortcuts";
import { SlashMenu, type SlashMenuState } from "./extensions/slashMenu";
import { LinkEditHost, LinkEditShortcut } from "./components/LinkEditPopover";
import { InlinePromptHost } from "./components/InlinePromptPopover";
import { AlertDecoration } from "./extensions/alertDecoration";
import { TocDecoration } from "./extensions/tocDecoration";
import { ColumnDrag } from "./extensions/columnDrag";
import { SuggestionPopup } from "./components/SuggestionPopup";
import { DatePickerPopup } from "./components/DatePickerPopup";
import { BubbleToolbar } from "./components/BubbleToolbar";
import { TopToolbar } from "./components/TopToolbar";
import { TableToolbar } from "./components/TableToolbar";
import { PanelToolbar } from "./components/PanelToolbar";
import { MacroEditorContext } from "./components/MacroBlockView";
import { setMacroInsertionBlocked } from "./extensions/macroBlock";
import { PasteLinkMenu } from "./components/PasteLinkMenu";
import { UrlPaste, type UrlPasteInfo } from "./extensions/urlPaste";
import {
  UploadRail,
  type ImageUploadTaskView,
} from "./components/UploadRail";
import {
  AttachmentChipDecoration,
  ATTACHMENT_META_REFRESH,
  type AttachmentChipMeta,
} from "./extensions/attachmentChipDecoration";
import { attachmentDownloadHref, collectAttachmentLinkIds } from "../lib/attachmentLink";
import { safeParse, serializeMarkdown } from "./markdown";
import { editorRegistry } from "./editorTestRegistry";
import { EditorEditableContext } from "./editableContext";
import {
  confirmAttachments,
  deleteAttachment,
  inlineAttachmentUrl,
  listAttachments,
  uploadAttachment,
} from "../store/wikiStore";

const INLINE_IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);

interface ImageUploadTask extends ImageUploadTaskView {
  file: File;
  /** image = 기존 이미지 노드(pending 업로드), file = 본문 파일 칩(N9, 확정 업로드 + 링크) */
  kind: "image" | "file";
}

export interface WikiEditorHandle {
  /** 현재 문서를 마크다운으로 직렬화 — 저장 시점에만 호출한다 */
  getMarkdown(): string;
  /** 본문이 한 번이라도 변경됐는지 — false면 호출부가 원문을 그대로 저장한다 */
  isDirty(): boolean;
  /**
   * 저장된 본문에서 제거된 신규 업로드를 삭제하고, 나머지를 저장 완료로 확정한다.
   * 확정 요청 실패는 던지지 않고 결과로 돌려준다 — 페이지 저장은 이미 끝났고, 알림은 호출부(토스트)가 한다.
   */
  finalizePendingUploads(): Promise<FinalizeUploadsResult>;
  /** 저장하지 않고 나갈 때 이 편집 세션에서 올린 객체를 정리한다. */
  discardPendingUploads(): Promise<void>;
}

export interface FinalizeUploadsResult {
  /** 첨부 확정 요청이 실패했는가 — 서버 reconciliation이 본문을 근거로 나중에 확정한다 */
  confirmFailed: boolean;
}

export interface WikiEditorProps {
  initialMarkdown: string;
  /**
   * `[[링크]]` 존재/부재 판별과 자동완성이 조회할 스페이스(2026-08-28).
   * 예전에는 스페이스의 전 페이지 배열을 받았다 — 문서 하나를 편집하려고 스페이스 전량을
   * 들고 있어야 했고, 그게 곧 규모 상한이었다.
   */
  spaceId: string;
  /**
   * `[[제목]]` 판별 캐시. 공동 편집 경로는 확장을 밖에서 만들기 때문에 같은 캐시를 넘겨받아야
   * 링크 칩 판별이 두 경로에서 일관된다. 없으면 이 컴포넌트가 자체 캐시를 쓴다.
   */
  linkCache?: WikiLinkCache;
  /** `@` 멘션 자동완성 후보 — org 사용자 디렉터리. 생략하면 멘션 팝업이 뜨지 않는다. */
  users?: User[];
  /** 첨부 업로드 대상. 신규 페이지처럼 아직 ID가 없으면 파일 업로드를 막는다. */
  pageId?: string;
  /**
   * 본문이 처음 수정될 때 한 번 호출된다 — 편집 크롬의 저장 상태 표시용.
   * dirtyRef는 ref라 렌더를 유발하지 않으므로, 상태 표시가 필요한 호출부는 이 콜백을 쓴다.
   * (매 키 입력마다 부모를 리렌더시키지 않기 위해 "false → true" 전이에서만 알린다.)
   */
  onDirty?: () => void;
  /**
   * 문서가 바뀔 때마다 호출된다(로컬 복구본 디바운스 저장용, WIKI-4). 내용은 넘기지 않는다 — 직렬화는 비싸므로
   * 호출부가 디바운스 뒤에 `getMarkdown()`으로 한 번만 읽는다.
   */
  onChange?: () => void;
  /** false면 읽기만 된다(편집 화면이 결정을 기다리는 동안 — 로컬 복구 여부 등). 기본 true. */
  editable?: boolean;
  onUploadStateChange?: (uploading: boolean) => void;
  /** 기능 플래그가 켜진 뒤 동적 로드한 Yjs/cursor 확장. 있으면 initialMarkdown을 재주입하지 않는다. */
  collaborationExtensions?: Extensions;
  /**
   * 툴바 아래·본문 위(콘텐츠 칼럼 안)에 그릴 헤더 — 컨플 편집 화면의 큰 제목 자리.
   * 툴바 줄은 전체 너비, 제목·본문은 가운데 칼럼이라 제목을 에디터 안쪽에 그려야 폭이 맞는다.
   */
  contentHeader?: ReactNode;
  /**
   * 새 매크로·상태 배지 삽입을 막는다 — 공동 편집 방에 이전 스키마 편집기 참여자가 있을 때(WIKI-1).
   * 그 편집기가 모르는 노드를 버리기 때문이다. 이미 있는 노드의 편집은 막지 않는다.
   */
  blockMacroInsertion?: boolean;
}

export { safeParse } from "./markdown";

export const WikiEditor = forwardRef<WikiEditorHandle, WikiEditorProps>(
  function WikiEditor({
    initialMarkdown,
    users,
    spaceId,
    linkCache,
    pageId,
    onDirty,
    onChange,
    editable = true,
    onUploadStateChange,
    collaborationExtensions,
    contentHeader,
    blockMacroInsertion = false,
  }, ref) {
    // onUpdate는 useEditor 설정 시점에 캡처되므로 콜백을 ref로 최신화한다(재구독 없이).
    const onDirtyRef = useRef(onDirty);
    onDirtyRef.current = onDirty;
    const onChangeRef = useRef(onChange);
    onChangeRef.current = onChange;
    const ownLinkCache = useWikiLinkCache();
    const { targetsRef: linkTargetsRef, merge: mergeLinkTargets } = linkCache ?? ownLinkCache;
    /**
     * 자동완성 검색 — 확장이 동기라 여기서 비동기로 채운다.
     * 같은 검색어를 두 번 조회하지 않고, 결과가 오면 열려 있는 팝업 목록을 그 자리에서 갱신한다.
     */
    const lastQueryRef = useRef<string | null>(null);
    const refreshLinkMenuRef = useRef<() => void>(() => {});
    const queryLinkCandidatesRef = useRef<(query: string) => void>(() => {});
    queryLinkCandidatesRef.current = (query: string) => {
      const q = query.trim();
      if (q === lastQueryRef.current) return;
      lastQueryRef.current = q;
      // 검색어가 없으면 최상위 문서를 후보로 준다 — 서버 검색은 빈 질의를 받지 않는다(전량 스캔 방지).
      const fetching = q.length === 0 ? listChildren(spaceId, null) : searchPageTitles(spaceId, q);
      void fetching
        .then((found) => {
          mergeLinkTargets(found);
          // 팝업이 열려 있으면 그 자리에서 채운다. 플러그인이 마지막 검색어로 다시 계산해야
          // Enter·화살표가 새 목록 위에서 동작한다(React 상태만 바꾸면 키보드가 빈 목록을 본다).
          refreshLinkMenuRef.current();
        })
        .catch(() => {
          // 후보를 못 받아도 편집은 계속돼야 한다 — 목록이 비어 보일 뿐이다
        });
    };

    /**
     * 문서에 등장한 `[[제목]]`만 조회해 존재/부재 칩 판별에 쓴다(2026-08-28).
     * 제목 집합이 그대로면 다시 묻지 않는다 — 타이핑마다 서버를 때리지 않기 위해서다.
     * 결과가 오면 빈 트랜잭션을 흘려 데코레이션을 다시 계산시킨다(플러그인은 state 변화에만 반응한다).
     */
    const lastDocTitlesRef = useRef<string>("");
    const syncDocLinkTargetsRef = useRef<(editor: Editor) => void>(() => {});
    syncDocLinkTargetsRef.current = (editor: Editor) => {
      const titles = new Set<string>();
      editor.state.doc.descendants((node) => {
        if (node.type.name === "wikiLink" && typeof node.attrs.title === "string") {
          titles.add(node.attrs.title);
        }
      });
      const key = [...titles].sort().join("\u0000");
      if (key === lastDocTitlesRef.current) return;
      lastDocTitlesRef.current = key;
      if (titles.size === 0) return;
      void lookupPagesByTitle(spaceId, [...titles])
        .then((found) => {
          if (found.length === 0) return;
          mergeLinkTargets(found);
          const current = selfEditorRef.current;
          if (current && !current.isDestroyed) {
            current.view.dispatch(current.state.tr.setMeta("wikiLinkTargets", true));
          }
        })
        .catch(() => {
          // 판별에 실패하면 부재 스타일로 남을 뿐 — 편집을 막지 않는다
        });
    };

    const dirtyRef = useRef(false);
    // 이 컴포넌트 인스턴스가 만든 에디터 식별용 — onDestroy가 다른(더 최신) 인스턴스의
    // 레지스트리 등록을 잘못 지우지 않도록 신원을 대조한다 (비동기 create/destroy 경합 방지)
    const selfEditorRef = useRef<Editor | null>(null);
    const imageInputRef = useRef<HTMLInputElement>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);
    // 본문 파일 칩의 메타(id → 파일명·크기·형식) — 칩 데코레이션이 크기를 붙이는 근거(N9).
    // 문서의 첨부 목록 + 이번 세션에서 올린 응답으로 채운다. 데코레이션 플러그인이 ref로 읽는다.
    const attachmentMetaRef = useRef(new Map<string, AttachmentChipMeta>());
    // 이번 편집 세션에서 업로드한 attachment id→본문 URL. 저장 성공/취소 시 정리 정책의 근거다.
    const pendingUploadsRef = useRef(new Map<string, string>());
    const activeUploadControllersRef = useRef(new Map<string, AbortController>());
    const uploadSequenceRef = useRef(0);
    const acceptingUploadsRef = useRef(true);
    const [uploadTasks, setUploadTasks] = useState<ImageUploadTask[]>([]);
    const uploadTasksRef = useRef(uploadTasks);
    uploadTasksRef.current = uploadTasks;
    const [uploadError, setUploadError] = useState<string | null>(null);
    // 멘션 후보 — pagesRef와 같은 이유(useEditor 클로저에 최신값 공급)로 ref 경유
    const usersRef = useRef<User[]>(users ?? []);
    usersRef.current = users ?? [];
    // [[ 자동완성 팝업 상태 — WikiLinkSuggestion이 onStateChange로 밀어넣는다
    const [linkMenu, setLinkMenu] = useState<{
      items: WikiLinkTarget[];
      highlight: number;
      clientRect: DOMRect | null;
      command: (item: WikiLinkTarget) => void;
    } | null>(null);
    // `@` 멘션 팝업 상태 — UserMentionSuggestion이 onStateChange로 밀어넣는다
    const [mentionMenu, setMentionMenu] = useState<{
      items: User[];
      highlight: number;
      clientRect: DOMRect | null;
      command: (item: User) => void;
    } | null>(null);
    // `//` 날짜 캘린더 팝업 상태 — DateSuggestion이 onStateChange로 밀어넣는다
    const [dateMenu, setDateMenu] = useState<{
      clientRect: DOMRect | null;
      command: (isoDate: string) => void;
    } | null>(null);
    // "/" 슬래시 메뉴 팝업 상태 — SlashMenu가 onStateChange로 밀어넣는다
    const [slashMenu, setSlashMenu] = useState<SlashMenuState | null>(null);
    // 이모지 피커(W6 T4) 열림 상태 — TopToolbar의 이모지 버튼과 슬래시 메뉴 "이모지" 항목이
    // 같은 팝오버를 공유하므로 여기(WikiEditor)로 끌어올린다. SlashMenu 확장은 useEditor 안에서
    // 구성되므로 TopToolbar가 마운트되기 전에 이미 이 상태의 setter를 필요로 한다.
    const [emojiPickerOpen, setEmojiPickerOpen] = useState(false);
    // URL 붙여넣기 형식 메뉴 — 삽입 직후 뜨고, 이후 문서가 또 바뀌면(다음 입력) 닫는다
    const [pasteMenu, setPasteMenu] = useState<UrlPasteInfo | null>(null);
    // 최신 pasteMenu를 transaction 리스너에서 참조 — 재구독 없이(ref 규약, pagesRef와 동일)
    const pasteMenuRef = useRef<UrlPasteInfo | null>(null);
    pasteMenuRef.current = pasteMenu;

    const editor = useEditor({
      immediatelyRender: true,
      extensions: [
        ...(collaborationExtensions
          ?? buildBaseExtensions({ getPages: () => linkTargetsRef.current })),
        Placeholder.configure({ placeholder: "내용을 입력하세요. '/'로 블록을 추가합니다." }),
        WikiLinkSuggestion.configure({
          getPages: () => linkTargetsRef.current,
          onStateChange: setLinkMenu,
          onQuery: (query) => queryLinkCandidatesRef.current(query),
          registerRefresh: (refresh) => {
            refreshLinkMenuRef.current = refresh;
          },
        }),
        UserMentionSuggestion.configure({
          getUsers: () => usersRef.current,
          onStateChange: setMentionMenu,
        }),
        DateSuggestion.configure({ onStateChange: setDateMenu }),
        SlashMenu.configure({
          onStateChange: setSlashMenu,
          onOpenEmoji: () => setEmojiPickerOpen(true),
          onUploadImage: () => imageInputRef.current?.click(),
          onUploadFile: () => fileInputRef.current?.click(),
        }),
        // Ctrl/⌘+K → 인라인 링크 팝오버(WIKI-1 B2). 화면 전용이라 base.ts가 아니라 여기다.
        LinkEditShortcut,
        UrlPaste.configure({ onPaste: setPasteMenu }),
        AlertDecoration,
        // 본문 파일 칩(N9) — 첨부 링크 마크를 칩으로 꾸미기만 한다(새 노드 없음 → 스키마 버전 불변)
        AttachmentChipDecoration.configure({ getMeta: () => attachmentMetaRef.current }),
        // `::toc` 텍스트 문단 폴백 — 배포 전부터 있던 공동 편집 방(Yjs 상태)은 목차가 노드가 아니다(WIKI-1 리뷰 I1)
        TocDecoration,
        BlockShortcuts,
        // 열 너비 조절·열 재배치·끌어서 분할. 스키마에 영향이 없는 뷰 전용이라 base.ts가 아니라
        // 여기에 둔다(마크다운 왕복 계약과 무관).
        ColumnDrag,
        GlobalDragHandle.configure({
          dragHandleWidth: 20,
          scrollTreshold: 100, // 패키지 옵션명 오탈자 그대로 (upstream API)
        }),
      ],
      // collaborative document는 bootstrap+server sync가 이미 채웠다. initial content를 다시 넣으면
      // 접속자 수만큼 본문이 중복되므로 content 옵션을 완전히 생략한다.
      content: collaborationExtensions ? undefined : safeParse(initialMarkdown),
      onCreate({ editor }) {
        selfEditorRef.current = editor;
        editorRegistry.current = editor;
        syncDocLinkTargetsRef.current(editor);
      },
      onUpdate({ editor }) {
        const wasClean = !dirtyRef.current;
        dirtyRef.current = true;
        if (wasClean) onDirtyRef.current?.();
        onChangeRef.current?.();
        syncDocLinkTargetsRef.current(editor);
      },
      onDestroy() {
        if (editorRegistry.current === selfEditorRef.current) {
          editorRegistry.current = null;
        }
      },
    });

    // 업로드 진입점(붙여넣기·드롭·파일 선택)은 비동기 콜백이 마지막 값을 보게 ref로 읽는다
    const editableRef = useRef(editable);
    editableRef.current = editable;

    useEffect(() => {
      // 렌더 중 setEditable은 트랜잭션을 일으키므로 커밋 뒤에 맞춘다. onUpdate(더티)는 부르지 않는다
      if (editor.isEditable !== editable) editor.setEditable(editable, false);
    }, [editor, editable]);

    useImperativeHandle(ref, () => ({
      getMarkdown: () => serializeMarkdown(editor.getJSON()),
      isDirty: () => dirtyRef.current,
      finalizePendingUploads: async () => {
        acceptingUploadsRef.current = false;
        const markdown = serializeMarkdown(editor.getJSON());
        const pending = [...pendingUploadsRef.current];
        const retained = pending
          .filter(([, url]) => markdown.includes(url))
          .map(([id]) => id);
        const unused = pending
          .filter(([, url]) => !markdown.includes(url))
          .map(([id]) => id);
        pendingUploadsRef.current.clear();
        const confirmation: Promise<boolean> = pageId && retained.length
          ? confirmAttachments(pageId, retained).then(
              () => false,
              (error: unknown) => {
                // 페이지 저장은 이미 성공했다. 여기서 저장 실패로 되돌리면 다음 저장이 version conflict가
                // 되므로, 서버 reconciliation이 본문을 근거로 확정하도록 넘기고 사용자에게는 알린다.
                console.warn("첨부 확정 요청 실패 — reconciliation에 위임합니다", error);
                return true;
              },
            )
          : Promise.resolve(false);
        const [confirmFailed] = await Promise.all([
          confirmation,
          Promise.allSettled(unused.map((id) => deleteAttachment(id))),
        ]);
        return { confirmFailed };
      },
      discardPendingUploads: async () => {
        acceptingUploadsRef.current = false;
        activeUploadControllersRef.current.forEach((controller) => controller.abort());
        activeUploadControllersRef.current.clear();
        const ids = [...pendingUploadsRef.current.keys()];
        pendingUploadsRef.current.clear();
        await Promise.allSettled(ids.map((id) => deleteAttachment(id)));
      },
    }));

    const updateUploadTask = (
      taskId: string,
      update: Partial<Pick<ImageUploadTask, "progress" | "status" | "error">>,
    ) => {
      setUploadTasks((current) => current.map((task) => {
        if (task.id !== taskId) return task;
        if (
          update.progress === task.progress
          && update.status === undefined
          && update.error === undefined
        ) return task;
        return { ...task, ...update };
      }));
    };

    const performUpload = async (task: ImageUploadTask): Promise<Attachment | null> => {
      if (!pageId || !editor || !acceptingUploadsRef.current) return null;
      const controller = new AbortController();
      activeUploadControllersRef.current.set(task.id, controller);
      updateUploadTask(task.id, { status: "uploading", progress: 0, error: undefined });
      try {
        const attachment = await uploadAttachment(pageId, task.file, {
          // 이미지만 pending(저장 시 확정·정리) — 파일 칩은 확정 첨부로 올린다(placeUploadedFile 주석)
          ...(task.kind === "image" ? { pending: true } : {}),
          signal: controller.signal,
          onProgress: (progress) => updateUploadTask(task.id, { progress }),
        });
        if (!acceptingUploadsRef.current || editor.isDestroyed) {
          if (task.kind === "image") await deleteAttachment(attachment.id).catch(() => undefined);
          return null;
        }
        updateUploadTask(task.id, { status: "placing", progress: 100 });
        return attachment;
      } catch (error) {
        if (!acceptingUploadsRef.current) return null;
        const cancelled = error instanceof DOMException && error.name === "AbortError";
        updateUploadTask(task.id, {
          status: cancelled ? "cancelled" : "failed",
          error: cancelled
            ? undefined
            : error instanceof Error ? error.message : `${task.kind === "image" ? "이미지" : "파일"} 업로드에 실패했습니다.`,
        });
        return null;
      } finally {
        if (activeUploadControllersRef.current.get(task.id) === controller) {
          activeUploadControllersRef.current.delete(task.id);
        }
      }
    };

    const placeUploadedImage = async (
      task: ImageUploadTask,
      attachment: Attachment,
      position?: number,
    ): Promise<boolean> => {
      // 확장자·브라우저 MIME이 아니라 서버 탐지 결과로 최종 판정한다.
      if (!INLINE_IMAGE_TYPES.has(attachment.contentType)) {
        await deleteAttachment(attachment.id).catch(() => undefined);
        updateUploadTask(task.id, {
          status: "failed",
          error: "서버가 안전한 이미지 형식으로 확인하지 못했습니다.",
        });
        return false;
      }

      const src = inlineAttachmentUrl(attachment.id);
      if (collaborationExtensions && pageId) {
        // 공유 문서에 update를 broadcast하기 전에 객체를 durable 상태로 확정한다. 로컬 세션 종료가
        // 다른 사용자가 보고 있는 이미지를 pending 정리로 삭제하는 경쟁을 막는다.
        try {
          await confirmAttachments(pageId, [attachment.id]);
        } catch (error) {
          await deleteAttachment(attachment.id).catch(() => undefined);
          updateUploadTask(task.id, {
            status: "failed",
            error: error instanceof Error ? error.message : "이미지를 확정하지 못했습니다.",
          });
          return false;
        }
      } else {
        pendingUploadsRef.current.set(attachment.id, src);
      }
      if (!acceptingUploadsRef.current || editor.isDestroyed) {
        pendingUploadsRef.current.delete(attachment.id);
        await deleteAttachment(attachment.id).catch(() => undefined);
        return false;
      }

      const inserted = position === undefined
        ? editor.chain().focus().setImage({ src, alt: task.file.name }).run()
        : editor.chain().focus().insertContentAt(position, {
            type: "image",
            attrs: { src, alt: task.file.name },
          }).run();
      if (!inserted) {
        pendingUploadsRef.current.delete(attachment.id);
        await deleteAttachment(attachment.id).catch(() => undefined);
        updateUploadTask(task.id, {
          status: "failed",
          error: "이미지를 문서에 넣지 못했습니다.",
        });
        return false;
      }

      setUploadTasks((current) => current.filter((candidate) => candidate.id !== task.id));
      return true;
    };

    const refreshAttachmentChips = () => {
      if (editor && !editor.isDestroyed) {
        editor.view.dispatch(editor.state.tr.setMeta(ATTACHMENT_META_REFRESH, true));
      }
    };

    /**
     * 비이미지 첨부를 본문에 칩으로 넣는다(N9). 저장형은 일반 링크 `[파일명](/api/wiki/attachments/{id})`이고
     * 뒤에 마크 없는 공백을 하나 붙여 이어 치는 글자가 링크에 빨려 들지 않게 한다.
     *
     * 업로드는 pending이 아니라 **확정 첨부**다 — 서버의 pending 확정은 본문에 인라인 경로가 있어야 하는데
     * 파일 칩은 내려받기 경로를 쓴다. 컨플처럼 편집 중 올린 파일은 곧바로 페이지 첨부가 되고, 칩을 지워도
     * 첨부 목록에 남는다(거기서 지운다). 같은 이름을 다시 올리면 서버가 같은 id의 새 버전으로 쌓는다.
     */
    const placeUploadedFile = (
      task: ImageUploadTask,
      attachment: Attachment,
      position?: number,
    ): boolean => {
      if (!acceptingUploadsRef.current || editor.isDestroyed) return false;
      attachmentMetaRef.current.set(attachment.id, {
        filename: attachment.filename,
        sizeBytes: attachment.sizeBytes,
        contentType: attachment.contentType,
      });
      const content = [
        {
          type: "text",
          text: attachment.filename || task.file.name,
          marks: [{ type: "link", attrs: { href: attachmentDownloadHref(attachment.id) } }],
        },
        { type: "text", text: " " },
      ];
      const inserted = position === undefined
        ? editor.chain().focus().insertContent(content).run()
        : editor.chain().focus().insertContentAt(position, content).run();
      if (!inserted) {
        // 확정 첨부는 지우지 않는다 — 같은 이름의 기존 첨부 새 버전일 수 있다(지우면 그 첨부가 통째로 사라진다)
        updateUploadTask(task.id, { status: "failed", error: "파일을 문서에 넣지 못했습니다. 첨부 목록에는 올라가 있습니다." });
        return false;
      }
      refreshAttachmentChips();
      setUploadTasks((current) => current.filter((candidate) => candidate.id !== task.id));
      return true;
    };

    const runUploadTasks = async (tasks: ImageUploadTask[], position?: number) => {
      // 전송은 독립적이므로 동시에 시작하고, 문서 삽입만 선택 순서대로 처리한다.
      const uploads = tasks.map((task) => performUpload(task));
      let insertAt = position;
      for (let index = 0; index < uploads.length; index += 1) {
        const attachment = await uploads[index];
        if (!attachment) continue;
        const task = tasks[index];
        if (task.kind === "file") {
          const before = editor.state.doc.content.size;
          const inserted = placeUploadedFile(task, attachment, insertAt);
          if (inserted && insertAt !== undefined) insertAt += editor.state.doc.content.size - before;
          continue;
        }
        const inserted = await placeUploadedImage(task, attachment, insertAt);
        if (inserted && insertAt !== undefined) insertAt += 1;
      }
    };

    /**
     * 파일 업로드 진입점 — 이미지(PNG·JPEG·GIF·WebP)는 이미지 노드로, 그 밖은 본문 파일 칩으로 나눈다(N9).
     * 예전에는 이미지가 아니면 거부했다. 동영상·오디오도 칩으로 들어가고, 서버가 재생 가능 형식으로
     * 판정했으면 보기 화면이 재생기로 그린다.
     */
    const uploadFiles = async (files: File[], position?: number) => {
      // 고칠 수 없는 동안에는 올리지 않는다 — 본문 밖 첨부는 올리는 순간 영구 첨부가 된다(editor/CLAUDE.md)
      if (!editor || !editableRef.current) return;
      if (!pageId) {
        setUploadError(files.every((file) => INLINE_IMAGE_TYPES.has(file.type))
          ? "이미지를 올리려면 페이지를 먼저 저장해야 합니다."
          : "파일을 올리려면 페이지를 먼저 저장해야 합니다.");
        return;
      }
      setUploadError(null);
      const tasks = files.map((file): ImageUploadTask => {
        const kind = INLINE_IMAGE_TYPES.has(file.type) ? "image" : "file";
        return {
          id: `${kind}-upload-${uploadSequenceRef.current += 1}`,
          file,
          kind,
          filename: file.name,
          progress: 0,
          status: "uploading",
        };
      });
      setUploadTasks((current) => [...current, ...tasks]);
      await runUploadTasks(tasks, position);
    };

    const cancelUpload = (taskId: string) => {
      activeUploadControllersRef.current.get(taskId)?.abort();
    };
    const retryUpload = (taskId: string) => {
      const task = uploadTasksRef.current.find((candidate) => candidate.id === taskId);
      if (!task || (task.status !== "failed" && task.status !== "cancelled")) return;
      void runUploadTasks([task]);
    };
    const dismissUpload = (taskId: string) => {
      setUploadTasks((current) => current.filter((task) => task.id !== taskId));
    };

    const filesFrom = (list: FileList): File[] => Array.from(list);
    const handleFileInput = (event: ChangeEvent<HTMLInputElement>) => {
      const files = event.currentTarget.files ? filesFrom(event.currentTarget.files) : [];
      event.currentTarget.value = "";
      if (files.length) void uploadFiles(files);
    };
    const handlePaste = (event: ClipboardEvent<HTMLDivElement>) => {
      const files = filesFrom(event.clipboardData.files);
      if (!files.length) return;
      event.preventDefault();
      void uploadFiles(files);
    };
    const handleDrop = (event: DragEvent<HTMLDivElement>) => {
      const files = filesFrom(event.dataTransfer.files);
      if (!files.length) return;
      event.preventDefault();
      event.stopPropagation();
      if (!editableRef.current) return; // 브라우저가 파일을 여는 기본 동작만 막고 올리지 않는다
      const position = editor?.view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos;
      void uploadFiles(files, position);
    };

    // @tiptap/suggestion은 트랜잭션(state.apply) 기반이라 blur만으로는 onExit이 발화하지 않는다 —
    // 팝업이 열린 채 에디터 밖을 클릭하면 무한히 남으므로 blur 이벤트로 직접 닫는다.
    // 팝업 내부 클릭(SuggestionPopup의 onMouseDown preventDefault)은 애초에 blur를 일으키지 않으므로
    // 클릭 선택 경로와 충돌하지 않는다.
    useEffect(() => {
      if (!editor) return;
      const handleBlur = () => {
        setLinkMenu(null);
        setSlashMenu(null);
      };
      editor.on("blur", handleBlur);
      // URL 붙여넣기 형식 메뉴 — 삽입 "이후"의 추가 문서 변경(다음 타이핑 등)에서 닫는다.
      // 메뉴 액션 자체의 변경은 onClose가 먼저 null로 만들므로 여기 걸리지 않는다.
      const handleTransaction = ({ transaction }: { transaction: { docChanged: boolean } }) => {
        if (pasteMenuRef.current && transaction.docChanged) setPasteMenu(null);
      };
      editor.on("transaction", handleTransaction);
      return () => {
        editor.off("blur", handleBlur);
        editor.off("transaction", handleTransaction);
      };
    }, [editor]);

    useEffect(() => {
      return () => {
        acceptingUploadsRef.current = false;
        activeUploadControllersRef.current.forEach((controller) => controller.abort());
        activeUploadControllersRef.current.clear();
      };
    }, []);

    // 저장된 본문의 파일 칩 크기 — 문서에 첨부 링크가 있을 때만 그 문서의 첨부 목록을 한 번 읽는다.
    // 실패는 조용히 둔다(칩은 아이콘·파일명만으로도 동작한다).
    useEffect(() => {
      if (!editor || editor.isDestroyed || !pageId) return;
      if (collectAttachmentLinkIds(serializeMarkdown(editor.getJSON())).length === 0) return;
      let cancelled = false;
      void listAttachments(pageId)
        .then((list) => {
          if (cancelled) return;
          for (const a of list) {
            attachmentMetaRef.current.set(a.id, { filename: a.filename, sizeBytes: a.sizeBytes, contentType: a.contentType });
          }
          if (!editor.isDestroyed) editor.view.dispatch(editor.state.tr.setMeta(ATTACHMENT_META_REFRESH, true));
        })
        .catch(() => {});
      return () => {
        cancelled = true;
      };
    }, [editor, pageId]);

    const macroContext = useMemo(() => ({ spaceId }), [spaceId]);
    useEffect(() => {
      if (editor && !editor.isDestroyed) setMacroInsertionBlocked(editor, blockMacroInsertion);
    }, [editor, blockMacroInsertion]);

    const activeUploadCount = uploadTasks.filter(
      (task) => task.status === "uploading" || task.status === "placing",
    ).length;
    const uploading = activeUploadCount > 0;

    useEffect(() => {
      onUploadStateChange?.(uploading);
    }, [onUploadStateChange, uploading]);

    return (
      <div
        className={`wiki-editor${uploading ? " wiki-editor--uploading" : ""}`}
        onPaste={handlePaste}
        onDragOver={(event) => {
          if (event.dataTransfer.types.includes("Files")) event.preventDefault();
        }}
        onDrop={handleDrop}
      >
        <input
          ref={imageInputRef}
          className="wiki-editor-image-input"
          type="file"
          accept="image/png,image/jpeg,image/gif,image/webp"
          multiple
          tabIndex={-1}
          aria-label="이미지 파일 선택"
          onChange={handleFileInput}
        />
        {/* 형식 제한 없는 첨부(N9) — 이미지가 아닌 파일은 본문 파일 칩이 된다 */}
        <input
          ref={fileInputRef}
          className="wiki-editor-image-input"
          type="file"
          multiple
          tabIndex={-1}
          aria-label="첨부할 파일 선택"
          onChange={handleFileInput}
        />
        {editor && (
          <TopToolbar
            editor={editor}
            emojiPickerOpen={emojiPickerOpen}
            onEmojiPickerOpenChange={setEmojiPickerOpen}
            onUploadImage={() => imageInputRef.current?.click()}
            onUploadFile={() => fileInputRef.current?.click()}
            disabled={!editable}
          />
        )}
        {editor && editable && <TableToolbar editor={editor} />}
        {editor && editable && <PanelToolbar editor={editor} />}
        <div className="wiki-editor-content">
          {contentHeader}
          <UploadRail
            tasks={uploadTasks}
            onCancel={cancelUpload}
            onRetry={retryUpload}
            onDismiss={dismissUpload}
          />
          {/* 매크로 블록 NodeView(포털)가 스페이스를 알아야 미리보기를 조회한다(WIKI-1 A2) */}
          <MacroEditorContext.Provider value={macroContext}>
            <EditorEditableContext.Provider value={editable}>
              <EditorContent editor={editor} />
            </EditorEditableContext.Provider>
          </MacroEditorContext.Provider>
          {uploadError && <div className="wiki-editor-upload-error" role="alert">{uploadError}</div>}
        </div>
        {editor && <BubbleToolbar editor={editor} />}
        {/* 위치 보정(아래 공간 부족 시 캐럿 위로 뒤집기·가로 clamp)은 SuggestionPopup이 한다 —
            캐럿 rect만 넘기고 어디에 그릴지는 팝업이 스스로 정한다. */}
        {editor && pasteMenu && (() => {
          const rect = posToDOMRect(editor.view, pasteMenu.to, pasteMenu.to);
          return (
            <PasteLinkMenu
              editor={editor}
              info={pasteMenu}
              anchor={{ left: rect.left, bottom: rect.bottom }}
              onClose={() => setPasteMenu(null)}
            />
          );
        })()}
        {linkMenu && linkMenu.clientRect && (
          <SuggestionPopup
            ariaLabel="페이지 링크 자동완성"
            items={linkMenu.items.map((p) => ({ id: p.id, label: p.title }))}
            highlight={linkMenu.highlight}
            anchor={{
              top: linkMenu.clientRect.top,
              bottom: linkMenu.clientRect.bottom,
              left: linkMenu.clientRect.left,
            }}
            onPick={(i) => linkMenu.command(linkMenu.items[i])}
          />
        )}
        {dateMenu && dateMenu.clientRect && (
          <DatePickerPopup
            anchor={{
              top: dateMenu.clientRect.top,
              bottom: dateMenu.clientRect.bottom,
              left: dateMenu.clientRect.left,
            }}
            onPick={(iso) => dateMenu.command(iso)}
          />
        )}
        {mentionMenu && mentionMenu.clientRect && (
          <SuggestionPopup
            ariaLabel="사용자 멘션 자동완성"
            items={mentionMenu.items.map((u) => ({ id: u.id, label: u.name }))}
            highlight={mentionMenu.highlight}
            anchor={{
              top: mentionMenu.clientRect.top,
              bottom: mentionMenu.clientRect.bottom,
              left: mentionMenu.clientRect.left,
            }}
            onPick={(i) => mentionMenu.command(mentionMenu.items[i])}
          />
        )}
        {slashMenu && slashMenu.clientRect && (
          <SuggestionPopup
            ariaLabel="블록 삽입 메뉴"
            items={slashMenu.items}
            groups={slashMenu.groups}
            highlight={slashMenu.highlight}
            anchor={{
              top: slashMenu.clientRect.top,
              bottom: slashMenu.clientRect.bottom,
              left: slashMenu.clientRect.left,
            }}
            onPick={(i) => slashMenu.command(slashMenu.items[i])}
            onHover={slashMenu.setHighlight}
            emptyText="결과 없음"
          />
        )}
        {/* 링크 팝오버·링크 툴바와 작은 입력 팝오버(이미지 URL·ALM 이슈) — prompt 대체(WIKI-1 B2) */}
        {editor && <LinkEditHost editor={editor} spaceId={spaceId} />}
        {editor && <InlinePromptHost editor={editor} />}
      </div>
    );
  },
);
