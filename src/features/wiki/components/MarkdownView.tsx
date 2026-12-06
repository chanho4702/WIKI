import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { AnchorHTMLAttributes, HTMLAttributes, ImgHTMLAttributes, InputHTMLAttributes, ReactNode, TableHTMLAttributes } from "react";
import ReactMarkdown, { defaultUrlTransform } from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkDirective from "remark-directive";
import remarkMath from "remark-math";
import rehypeSlug from "rehype-slug";
import rehypeKatex from "rehype-katex";
import rehypeHighlight from "rehype-highlight";
import { Link } from "react-router";
import { Lozenge } from "@chanho/react";
import {
  Check,
  CircleCheck,
  Copy,
  Info,
  OctagonAlert,
  StickyNote,
  TriangleAlert,
  Link2,
} from "lucide-react";
import { resolveWikiLinks } from "../lib/wikiLinks";
import { useWikiLinkTargets } from "../lib/useWikiLinkTargets";
import { useResolvedWikiImage } from "../lib/useResolvedWikiImage";
import { remarkAlerts } from "../lib/remarkAlerts";
import { remarkColumns } from "../lib/remarkColumns";
import { remarkDetails } from "../lib/remarkDetails";
import { remarkExcerpt } from "../lib/remarkExcerpt";
import { remarkStatus, statusAppearance } from "../lib/remarkStatus";
import { normalizeDirectiveEscapes } from "../lib/excerpt";
import { ExcerptInclude } from "./ExcerptInclude";
import { PropertiesReport } from "./PropertiesReport";
import { remarkTextColors } from "../lib/remarkTextColors";
import { rehypeTableSpans } from "../lib/rehypeTableSpans";
import { remarkBookmark } from "../lib/remarkBookmark";
import { parseImageWidth } from "../lib/imageAttrs";
import { mentionUserIdFromHref } from "../lib/userMention";
import { dateFromHref, formatDateLabel } from "../lib/dateMention";
import { remarkToc } from "../lib/remarkToc";
import { remarkDisplayMath } from "../lib/remarkDisplayMath";
import { remarkContentMacros, parseRecentlyUpdatedLimit } from "../lib/remarkContentMacros";
import { rehypeMermaid } from "../lib/rehypeMermaid";
import { MermaidDiagram } from "./MermaidDiagram";
import { PagesByLabel, RecentlyUpdated } from "./ContentMacros";
import { showsLineNumbers, useCodeBlockPrefs } from "../lib/codeBlockPrefs";
import { CodeLineNumbers } from "./CodeLineNumbers";
import { TableOfContents } from "./TableOfContents";
import { useReadOnly } from "../lib/readOnly";
import { PersonLink } from "./PersonLink";
import { almIssueLink, collectAlmIssueKeys } from "../lib/almIssueLink";
import { useAlmIssueCards } from "../lib/useAlmIssueCards";
import { almTypeIcon } from "../lib/almTypeIcons";
import { clearHighlights } from "../lib/inlineAnchors";
import type { AlmIssueCard } from "../store/types";
import { attachmentLinkFromHref, collectAttachmentLinkIds } from "../lib/attachmentLink";
import { useAttachmentMeta } from "../lib/useAttachmentMeta";
import { AttachmentLink, AttachmentMetaContext } from "./AttachmentChip";

export interface MarkdownViewProps {
  /** 마크다운 원문 (Page.body 또는 편집 중인 입력값) */
  markdown: string;
  /**
   * 주어지면 `[[제목]]`을 같은 스페이스의 페이지 링크로 렌더한다.
   * 대상 조회는 본문에 등장한 제목만 서버에 묻는다(2026-08-28) — 화면이 스페이스 전량을
   * 들고 있을 필요가 없다.
   */
  spaceId?: string;
  /**
   * 체크박스 토글(W23). 주어지면 본문의 체크박스가 눌리고, 그 줄 번호(1부터)와 새 상태를 돌려준다.
   * 없으면 이전처럼 읽기 전용이다(미리보기·발췌·내보내기).
   */
  onTaskToggle?: (lineNo: number, done: boolean) => void;
  /**
   * 발췌 포함 깊이(W23). 0이 본문, 1이 발췌 안이다. 1에서는 `::excerpt-include`를 더 따라가지
   * 않는다 — 서로를 포함하는 두 문서가 무한히 펼쳐지는 것을 막는다.
   */
  depth?: number;
  /**
   * 링크 대상을 이미 알고 있을 때 넘긴다(제목 → 페이지 id). 내보내기처럼 렌더가 동기여야 하는
   * 경로가 쓴다 — 넘기면 서버 조회를 하지 않는다.
   */
  linkTargets?: ReadonlyMap<string, string>;
  /**
   * 본문이 그려진 **뒤에** 비동기로 붙는 장식(ALM 스마트 링크 카드, W3)이 반영된 직후 부른다.
   * 렌더된 텍스트에 기대는 쪽(인라인 댓글 하이라이트)이 다시 칠할 시점이다.
   */
  onDecorationsChange?: () => void;
  /**
   * 본문이 속한 문서(N9). 주면 본문의 첨부 링크 메타데이터(파일명·크기·형식)를 그 문서의 첨부 목록에서
   * 한 번 읽어 칩 크기·동영상/오디오 재생기를 그린다. 없으면(내보내기·발췌·미리보기) 링크 글자로 칩만 그린다.
   */
  pageId?: string;
}

/**
 * 사용자 멘션 칩 — `[@이름](user:id)` 저장 문법(editor/extensions/userMention.ts)의 보기 렌더.
 * 사람 프로필(`/people/:id`, F-07)로 가는 링크이고 호버·포커스에 프로필 카드를 연다. 라우터 밖(내보내기)·
 * 읽기 전용 인스턴스에서는 PersonLink가 칩(span)으로 남긴다.
 */
function MentionChip({ userId, children }: { userId: string; children?: unknown }) {
  const text = Array.isArray(children) && children.length === 1 ? children[0] : children;
  const label = typeof text === "string" ? text.replace(/^@/, "") : null;
  return (
    <PersonLink userId={userId} name={label} className="user-mention" data-user-id={userId}>
      {children as never}
    </PersonLink>
  );
}

/** 날짜 칩 — `[ISO](date:ISO)` 저장 문법의 보기 렌더. 표시 포맷은 에디터 칩과 동일하다. */
function DateChip({ iso }: { iso: string }) {
  return (
    <span className="date-mention" data-date={iso}>
      {formatDateLabel(iso)}
    </span>
  );
}

/**
 * 본문의 ALM 이슈 카드(키 → 카드) — MarkdownView가 본문 단위로 한 번 조회해 내려준다.
 * 링크 렌더러가 각자 조회하면 링크 수만큼 요청이 나간다(요청 폭포).
 */
const AlmCardsContext = createContext<ReadonlyMap<string, AlmIssueCard>>(new Map());

/**
 * 위키↔ALM 스마트 링크(W3, 설계 2026-11-08 §5) — `[타입 아이콘] KEY 제목 [상태 배지]`.
 * Confluence의 Jira 인라인 스마트 링크와 같은 모양이고 완료 이슈는 키에 취소선이다.
 * 스크린리더는 `aria-label`로 "KEY 제목, 상태"를 한 번에 읽는다(내용 조각을 따로 읽히지 않게).
 */
function AlmSmartLink({ card, href }: { card: AlmIssueCard; href: string }) {
  const Icon = almTypeIcon(card.type.icon);
  const summary = [
    card.assignee?.displayName ? `담당자: ${card.assignee.displayName}` : null,
    card.dueDate ? `기한: ${card.dueDate}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  // 서버가 준 주소는 같은 오리진의 ALM 경로일 때만 쓴다 — 아니면 작성자가 넣은 원래 주소로 간다.
  const target = card.url.startsWith("/alm/") ? card.url : href;
  return (
    <a
      className="alm-smart-link"
      href={target}
      data-kind={card.status.kind ?? undefined}
      aria-label={`${card.key} ${card.title}, ${card.status.name}`}
      title={summary || undefined}
    >
      {Icon ? (
        <span className="alm-smart-link__icon" aria-hidden="true">
          <Icon size={16} />
        </span>
      ) : null}
      <span className={card.resolved ? "alm-smart-link__key is-resolved" : "alm-smart-link__key"}>{card.key}</span>
      {/* 제목·상태는 조회가 끝나야 생기는 글자다 — 인라인 댓글 앵커 텍스트에서 뺀다(`lib/inlineAnchors` ANCHOR_IGNORE_ATTR, 앵커는 카드 전후로
        * 똑같이 "KEY"). 사이 공백은 진짜 텍스트라 복사·찾기 결과가 붙어 나오지 않는다. */}
      <span className="alm-smart-link__extra" data-anchor-ignore="">
        {" "}
        <span className="alm-smart-link__title">{card.title}</span>{" "}
        <Lozenge appearance={statusAppearance(card.status.color)}>{card.status.name}</Lozenge>
      </span>
    </a>
  );
}

/**
 * ALM 이슈 링크면 스마트 링크(카드가 있을 때) 또는 **일반 앵커**를 돌려준다. 아니면 null.
 * 상대 경로(`/alm/browse/KEY`)여도 라우터 Link로 그리면 안 된다 — basename(`/wiki`)이 붙어
 * 위키 안의 없는 경로로 간다. ALM은 다른 앱이라 전체 페이지 이동이 맞다.
 */
function useAlmAnchor(href: string, children: ReactNode, rest: AnchorHTMLAttributes<HTMLAnchorElement>) {
  const cards = useContext(AlmCardsContext);
  const hit = almIssueLink(href);
  if (!hit) return null;
  // 링크 미리보기 카드(`::bookmark`)는 작성자가 고른 블록 모양이다 — 인라인 스마트 링크로 바꾸지 않는다.
  const isBookmark = rest.className?.split(/\s+/).includes("bookmark-card") ?? false;
  const card = isBookmark ? undefined : cards.get(hit.key);
  if (card) return <AlmSmartLink card={card} href={href} />;
  return (
    <a href={href} {...rest}>
      {children}
    </a>
  );
}

/** wikiMode 밖에서 쓰는 최소 a 렌더 — 멘션만 칩으로 바꾸고 나머지는 표준 앵커. */
function MentionOnlyAnchor({
  href = "",
  children,
  node: _node,
  ...rest
}: AnchorHTMLAttributes<HTMLAnchorElement> & { node?: unknown }) {
  const alm = useAlmAnchor(href, children, rest);
  const mentionId = mentionUserIdFromHref(href);
  if (mentionId) return <MentionChip userId={mentionId}>{children}</MentionChip>;
  const dateIso = dateFromHref(href);
  if (dateIso) return <DateChip iso={dateIso} />;
  if (alm) return alm;
  const attachment = attachmentLinkFromHref(href);
  if (attachment) return <AttachmentLink id={attachment.id}>{children}</AttachmentLink>;
  return (
    <a href={href} {...rest}>
      {children}
    </a>
  );
}

/** 내부 경로(/...)는 react-router Link로, 생성 링크(new?title=)는 danger 스타일로 렌더 */
function WikiAnchor({
  href = "",
  children,
  node: _node,
  ...rest
}: AnchorHTMLAttributes<HTMLAnchorElement> & { node?: unknown }) {
  const readOnly = useReadOnly();
  const alm = useAlmAnchor(href, children, rest);
  const mentionId = mentionUserIdFromHref(href);
  if (mentionId) return <MentionChip userId={mentionId}>{children}</MentionChip>;
  const dateIso = dateFromHref(href);
  if (dateIso) return <DateChip iso={dateIso} />;
  if (alm) return alm;
  // 첨부 링크(N9) — 위키 라우터 Link로 그리면 basename이 붙어 없는 화면으로 간다. 칩·재생기로 승격한다.
  const attachment = attachmentLinkFromHref(href);
  if (attachment) return <AttachmentLink id={attachment.id}>{children}</AttachmentLink>;
  if (href.startsWith("/")) {
    // pathname이 생성 화면일 때만 부재 링크로 표시 — 본문 중간의 우연한 substring 매치 방지
    const missing = href.split("?")[0].endsWith("/pages/new");
    // 읽기 전용에서는 부재 링크가 갈 곳이 없다(생성 라우트 없음) — 눌러도 스페이스 홈으로
    // 튕기느니 링크가 아닌 글자로 남긴다.
    if (missing && readOnly) {
      return <span className="wiki-link-missing">{children}</span>;
    }
    return (
      <Link to={href} className={missing ? "wiki-link-missing" : "wiki-link"}>
        {children}
      </Link>
    );
  }
  return (
    <a href={href} {...rest}>
      {children}
    </a>
  );
}

/**
 * 패널 아이콘 — 저장 마커별로 고정한다(기획 P7 매핑표, `lib/remarkAlerts.ts`).
 * 라벨 텍스트가 이미 접근성 이름을 제공하므로 아이콘은 `aria-hidden`이다.
 */
const ALERT_ICONS: Record<string, typeof Info> = {
  "md-alert-note": Info, // 정보(파랑)
  "md-alert-tip": CircleCheck, // 성공(초록)
  "md-alert-important": StickyNote, // 노트(보라)
  "md-alert-warning": TriangleAlert, // 경고(노랑)
  "md-alert-caution": OctagonAlert, // 주의(빨강)
};

/**
 * div 렌더 가로채기 — 패널이면 아이콘을 얹고, 그 외(컬럼 레이아웃의 md-columns/md-column 등)는
 * 그대로 통과시킨다. remarkAlerts가 만든 클래스만 보고 판단한다.
 *
 * 에디터 쪽(alertDecoration)은 blockquote에 클래스만 얹는 데코레이션이라 아이콘이 없다 —
 * 편집 화면에는 `[!NOTE]` 마커 텍스트가 그대로 보이는 게 편집 어포던스이기 때문이다.
 */
function MarkdownDiv({
  className,
  children,
  node: _node,
  source,
  spaceId,
  depth = 0,
  ...rest
}: HTMLAttributes<HTMLDivElement> & {
  node?: unknown;
  source?: string;
  spaceId?: string;
  depth?: number;
  "data-title"?: string; "data-label"?: string; "data-code"?: string; "data-limit"?: string;
}) {
  const classes = className?.split(/\s+/);
  // Mermaid(언어가 mermaid인 코드 블록, W27-2) — rehypeMermaid가 표시한 자리에 다이어그램을 그린다.
  if (classes?.includes("md-mermaid")) {
    return <MermaidDiagram code={rest["data-code"] ?? ""} />;
  }
  // 콘텐츠 매크로(W27-3) — 스페이스를 알아야 조회할 수 있다. 발췌처럼 모르면 마커 텍스트로 남긴다.
  if (classes?.includes("md-pages-by-label")) {
    const label = (rest["data-label"] ?? "").trim();
    if (!spaceId) return <div className="md-pages-by-label is-inert">::pages-by-label[{label}]</div>;
    // 빈 라벨로 조회하면 스페이스 전체가 나간다 — 조회하지 않고 안내만 한다(편집기의 빈 매크로와 짝, WIKI-1)
    if (!label) return <div className="md-pages-by-label is-empty">라벨이 지정되지 않았습니다</div>;
    return <PagesByLabel label={label} spaceId={spaceId} />;
  }
  if (classes?.includes("md-recently-updated")) {
    const limit = parseRecentlyUpdatedLimit(rest["data-limit"]);
    if (!spaceId) return <div className="md-recently-updated is-inert">::recently-updated{`{limit=${limit}}`}</div>;
    return <RecentlyUpdated spaceId={spaceId} limit={limit} />;
  }
  // 본문 목차(`::toc`) — remarkToc가 표시한 자리에 실제 목차를 그린다.
  // heading은 본문 전체에서 뽑으므로 사이드 목차와 같은 추출기를 쓴다(slug 계산도 동일).
  if (className?.split(/\s+/).includes("md-toc")) {
    return <TableOfContents markdown={source ?? ""} variant="inline" />;
  }
  // 속성 보고서(`::properties-report[라벨]`, W23) — 발췌 포함과 같은 조건에서만 실제로 모은다.
  if (className?.split(/\s+/).includes("md-properties-report")) {
    const label = (rest["data-label"] ?? "").trim();
    if (!spaceId || depth > 0) {
      return <div className="md-properties-report is-inert">::properties-report[{label}]</div>;
    }
    if (!label) return <div className="md-properties-report is-empty">라벨이 지정되지 않았습니다</div>;
    return <PropertiesReport label={label} spaceId={spaceId} />;
  }
  // 발췌 포함(`::excerpt-include[제목]`, W23) — 스페이스를 알고 한 단계 안일 때만 실제로 가져온다.
  if (className?.split(/\s+/).includes("md-excerpt-include")) {
    const title = (rest["data-title"] ?? "").trim();
    if (!spaceId || depth > 0) {
      return <div className="md-excerpt-include is-inert">::excerpt-include[{title}]</div>;
    }
    if (!title) return <div className="md-excerpt-include is-empty">가져올 문서가 지정되지 않았습니다</div>;
    return (
      <ExcerptInclude
        title={title}
        spaceId={spaceId}
        render={(md) => <MarkdownView markdown={md} spaceId={spaceId} depth={depth + 1} />}
      />
    );
  }
  const alertClass = className?.split(/\s+/).find((c) => c in ALERT_ICONS);
  if (!alertClass) {
    return (
      <div className={className} {...rest}>
        {children}
      </div>
    );
  }
  const Icon = ALERT_ICONS[alertClass];
  return (
    <div className={className} {...rest}>
      <Icon className="md-alert-icon" size={16} aria-hidden="true" />
      <div className="md-alert-content">{children}</div>
    </div>
  );
}

/**
 * 코드블록 래퍼 — `<pre>`를 relative 컨테이너로 감싸고 우상단에 복사 버튼을 얹는다.
 * 복사 텍스트는 렌더된 pre의 textContent에서 읽는다(하이라이트 토큰 분할과 무관하게 원문 확보).
 *
 * 줄 번호는 편집 화면(CodeBlockView)에만 있으면 안 된다 — 문서를 "열었을 때" 보여야 하고,
 * 보기는 여기가 유일한 경로다. 거터는 `<pre>` **바깥**에 둔다: 복사가 `pre.textContent`라
 * 안에 넣으면 번호까지 복사된다(드래그 복사도 마찬가지).
 */
function CodeCopyBlock({ children }: { children?: ReactNode }) {
  const ref = useRef<HTMLPreElement>(null);
  const [copied, setCopied] = useState(false);
  const [code, setCode] = useState("");
  const { prefs } = useCodeBlockPrefs();
  const numbered = showsLineNumbers(prefs);

  // 하이라이트 토큰 트리라 children에서 텍스트를 뽑기 어렵다 — 렌더된 DOM에서 읽는다.
  // 줄 수만 필요하므로 레이아웃 전에 확정할 필요가 없다(useEffect로 충분).
  useEffect(() => {
    setCode(ref.current?.textContent ?? "");
  }, [children]);

  const handleCopy = async () => {
    const text = ref.current?.textContent ?? "";
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // 클립보드 접근 불가(비보안 컨텍스트 등) — 조용히 무시한다
    }
  };
  return (
    <div
      className={`markdown-pre${numbered ? " markdown-pre--numbered" : ""}${
        prefs.wrap ? " markdown-pre--wrap" : ""
      }`}
    >
      <div className="code-block-body">
        {numbered && <CodeLineNumbers code={code} />}
        <pre ref={ref}>{children}</pre>
      </div>
      <button
        type="button"
        className="markdown-code-copy"
        onClick={handleCopy}
        aria-label={copied ? "복사됨" : "코드 복사"}
      >
        {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
        <span>{copied ? "복사됨" : "복사"}</span>
      </button>
    </div>
  );
}

function MarkdownImage({ src = "", alt = "", title, ...props }: ImgHTMLAttributes<HTMLImageElement>) {
  const resolved = useResolvedWikiImage(src);
  // 표시 폭은 src의 `#w=` 프래그먼트(lib/imageAttrs.ts), 캡션은 표준 title — 편집 화면과 같은 해석
  const width = parseImageWidth(src);
  if (resolved.loading) return <span role="status">이미지 불러오는 중…</span>;
  if (resolved.error || !resolved.resolvedSrc) {
    return <span className="image-view-broken">{alt || "이미지를 불러올 수 없습니다"}</span>;
  }
  const img = (
    <img
      {...props}
      src={resolved.resolvedSrc}
      alt={alt}
      loading="lazy"
      referrerPolicy="no-referrer"
      style={width ? { width: `${width}px` } : undefined}
    />
  );
  // img는 p 안의 인라인 콘텐츠 — figure/figcaption을 쓰면 invalid HTML이라 span으로 묶는다
  if (!title) return img;
  return (
    <span className="md-figure">
      {img}
      <span className="md-figcaption">{title}</span>
    </span>
  );
}

/** li의 원문 줄 번호 — 그 안의 체크박스가 어느 줄을 토글할지 안다(W23). */
const TaskLineContext = createContext<number | null>(null);

function TaskCheckbox({
  onTaskToggle,
  ...p
}: InputHTMLAttributes<HTMLInputElement> & { onTaskToggle?: (lineNo: number, done: boolean) => void }) {
  const line = useContext(TaskLineContext);
  if (p.type !== "checkbox" || !onTaskToggle || line === null) return <input disabled {...p} />;
  return (
    <input
      {...p}
      disabled={false}
      aria-label={p.checked ? "작업 완료 취소" : "작업 완료"}
      onChange={(e) => onTaskToggle(line, e.target.checked)}
    />
  );
}

/**
 * 헤딩 끝의 앵커 버튼(W23) — 누르면 이 섹션의 URL(`…#slug`)을 복사한다.
 *
 * rehype-slug가 id를 이미 붙여 두고 있었는데 그 id를 복사할 방법이 없어서, 문서의 한 절을
 * 가리키려면 주소창에서 손으로 `#`을 붙여야 했다.
 *
 * 글자 없이 아이콘만 둔다 — 인라인 댓글 앵커가 렌더된 본문의 **텍스트**로 구간을 잡으므로,
 * "#" 같은 글자가 헤딩 텍스트에 섞이면 인용 매칭이 어긋난다.
 */
function AnchorHeading({
  level,
  id,
  children,
  node: _node,
  ...rest
}: HTMLAttributes<HTMLHeadingElement> & { level: 1 | 2 | 3 | 4 | 5 | 6; node?: unknown }) {
  // 토스트를 쓰지 않는다 — 이 렌더러는 미리보기·내보내기 등 Provider 밖에서도 그려진다.
  // 복사 결과는 버튼 자체가 잠깐 "복사됨"으로 바뀌어 알린다.
  const [copied, setCopied] = useState(false);
  const Tag = `h${level}` as const;
  const copy = async () => {
    if (!id) return;
    const url = `${window.location.origin}${window.location.pathname}#${id}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // 클립보드가 막힌 환경(권한·비보안 컨텍스트) — 조용히 둔다. 주소창의 #은 그대로 쓸 수 있다.
    }
  };
  return (
    <Tag id={id} {...rest}>
      {children}
      {id ? (
        <button
          type="button"
          className={copied ? "heading-anchor is-copied" : "heading-anchor"}
          aria-label={copied ? "섹션 링크 복사됨" : "섹션 링크 복사"}
          title="섹션 링크 복사"
          onClick={() => void copy()}
        >
          {copied ? <Check size={14} aria-hidden="true" /> : <Link2 size={14} aria-hidden="true" />}
        </button>
      ) : null}
    </Tag>
  );
}

/**
 * 마크다운 렌더러 — react-markdown + remark-gfm(표) 래핑.
 * raw HTML은 렌더하지 않는다(react-markdown 기본값) — rehype-raw 추가 금지.
 * 요소 스타일은 app.css의 .markdown-body 스코프에서만 정의한다.
 * rehype-slug가 heading에 id를 부여해 TableOfContents의 `#slug` 링크가 실제로 스크롤된다 —
 * TableOfContents는 같은 github-slugger 버전으로 별도 계산하므로 slug 값이 서로 일치한다.
 */
export function MarkdownView({
  markdown,
  spaceId,
  linkTargets,
  depth = 0,
  onTaskToggle,
  onDecorationsChange,
  pageId,
}: MarkdownViewProps) {
  const bodyRef = useRef<HTMLDivElement>(null);
  // spaceId가 있어야 [[제목]]을 어느 스페이스에서 찾을지 정해진다 — 없으면 위키 링크 모드가 아니다.
  const wikiMode = spaceId !== undefined;
  const fetched = useWikiLinkTargets(linkTargets ? "" : markdown, spaceId);
  const targets = linkTargets ?? fetched;
  // 편집기가 이스케이프한 발췌 지시자(`\:\:\:excerpt`)를 되돌린다 — 파서가 그 형태를 못 읽는다.
  const normalized = normalizeDirectiveEscapes(markdown);
  const source = wikiMode ? resolveWikiLinks(normalized, targets, spaceId) : normalized;
  // ALM 이슈 키는 본문 전체에서 한 번 모아 한 번에 조회한다 — 링크 렌더러는 결과만 읽는다.
  // 카드 반영 직전에 인라인 댓글 하이라이트를 걷는다 — `mark`가 React의 텍스트 노드를 감싸거나 쪼갠
  // 채로 React가 링크 자리를 바꾸면 "child can not be found"로 본문 전체가 내려간다(W3 리뷰 I1 실측).
  // 다시 칠하는 것은 onDecorationsChange를 받은 쪽이다.
  // 하이라이트를 실제로 걷었는가 — 걷었으면 커밋 뒤 반드시 알린다(걷고 알리지 않는 경로를 구조로 없앤다).
  const clearedHighlights = useRef(false);
  const almCards = useAlmIssueCards(collectAlmIssueKeys(source), {
    beforeChange: () => {
      if (bodyRef.current && clearHighlights(bodyRef.current) > 0) clearedHighlights.current = true;
    },
  });
  // 첨부 칩 메타(N9)도 같은 규칙 — 반영 직전에 하이라이트를 걷고 반영 뒤 알린다.
  const attachmentMeta = useAttachmentMeta(pageId, collectAttachmentLinkIds(source), {
    beforeChange: () => {
      if (bodyRef.current && clearHighlights(bodyRef.current) > 0) clearedHighlights.current = true;
    },
  });
  const lastCards = useRef(almCards);
  const lastAttachmentMeta = useRef(attachmentMeta);
  useEffect(() => {
    const changed = lastCards.current !== almCards || lastAttachmentMeta.current !== attachmentMeta;
    lastCards.current = almCards;
    lastAttachmentMeta.current = attachmentMeta;
    if (!changed && !clearedHighlights.current) return;
    clearedHighlights.current = false;
    onDecorationsChange?.();
  });

  // 목차는 본문 전체를 봐야 만들 수 있다 — div 렌더러가 source를 알아야 해서 여기서 닫는다.
  const components = useMemo(
    () => ({
      pre: CodeCopyBlock,
      img: MarkdownImage,
      // 넓은 표는 표만 가로로 스크롤한다 — 감싸지 않으면 본문 칼럼을 밀어 화면 전체가 가로로 넘쳤다
      // (컨플 렌더러도 표를 스크롤 래퍼로 감싼다).
      table: ({ node: _node, ...p }: TableHTMLAttributes<HTMLTableElement> & { node?: unknown }) => (
        <div className="md-table-scroll">
          <table {...p} />
        </div>
      ),
      div: (props: HTMLAttributes<HTMLDivElement> & { node?: unknown }) => (
        <MarkdownDiv {...props} source={source} spaceId={spaceId} depth={depth} />
      ),
      // 멘션 칩은 모드와 무관하게 필요하다 — wikiMode가 아니면 멘션 외 링크는 기본 렌더로 흘린다
      a: wikiMode ? WikiAnchor : MentionOnlyAnchor,
      // 작업 체크박스 — remark-gfm은 disabled로 그린다. 토글 핸들러가 있으면 살려서 그 줄 번호를 돌려준다.
      // 줄 번호는 체크박스가 아니라 **li의 position**에서 온다 — 체크박스 요소는 gfm이 만들어 낸 것이라
      // 원문 위치가 없다. 정규화·링크 해석은 줄 수를 바꾸지 않으므로 번호가 서버와 같다.
      li: ({
        node,
        children,
        ...p
      }: HTMLAttributes<HTMLLIElement> & { node?: { position?: { start?: { line?: number } } } }) => (
        <TaskLineContext.Provider value={node?.position?.start?.line ?? null}>
          <li {...p}>{children}</li>
        </TaskLineContext.Provider>
      ),
      input: ({ node: _node, disabled: _disabled, ...p }: InputHTMLAttributes<HTMLInputElement> & { node?: unknown }) => (
        <TaskCheckbox {...p} onTaskToggle={onTaskToggle} />
      ),
      // 상태 배지(`:status[…]{.info}`, W23) — DS Lozenge로 그린다. 다른 span(글자색 등)은 그대로 흘린다.
      span: ({ node: _node, className, children, ...p }: HTMLAttributes<HTMLSpanElement> & { node?: unknown; "data-appearance"?: string }) => {
        if (className?.split(/\s+/).includes("md-status")) {
          return (
            <Lozenge appearance={statusAppearance(p["data-appearance"])} className="md-status">
              {children}
            </Lozenge>
          );
        }
        return <span className={className} {...p}>{children}</span>;
      },
      h1: (p: HTMLAttributes<HTMLHeadingElement>) => <AnchorHeading level={1} {...p} />,
      h2: (p: HTMLAttributes<HTMLHeadingElement>) => <AnchorHeading level={2} {...p} />,
      h3: (p: HTMLAttributes<HTMLHeadingElement>) => <AnchorHeading level={3} {...p} />,
      h4: (p: HTMLAttributes<HTMLHeadingElement>) => <AnchorHeading level={4} {...p} />,
      h5: (p: HTMLAttributes<HTMLHeadingElement>) => <AnchorHeading level={5} {...p} />,
      h6: (p: HTMLAttributes<HTMLHeadingElement>) => <AnchorHeading level={6} {...p} />,
    }),
    [source, wikiMode, spaceId, depth, onTaskToggle],
  );

  return (
    <AlmCardsContext.Provider value={almCards}>
      <AttachmentMetaContext.Provider value={attachmentMeta}>
        <div className="markdown-body" ref={bodyRef}>
          {/* remarkDirective가 `:::`·`::` 문법을 노드로 만들고 remarkColumns/remarkToc가 그걸 div로
            * 매핑한다 — 순서가 뒤바뀌면 매핑할 노드가 아직 없다. */}
          <ReactMarkdown
            // 기본 urlTransform은 http(s)·mailto 등만 허용해 `user:` 멘션 href를 지운다 — 이 스킴만 통과
            urlTransform={(url) => (mentionUserIdFromHref(url) || dateFromHref(url) ? url : defaultUrlTransform(url))}
            // 수식은 `$$`만 — 홑 `$`를 수식 구분자로 두면 "가격은 $5 에서 $10"처럼 흔한 문장이 통째로
            // 수식이 된다(W27-2 실측). 인라인은 한 줄 `$$…$$`, 블록은 세 줄.
            remarkPlugins={[remarkGfm, [remarkMath, { singleDollarTextMath: false }], remarkDisplayMath, remarkDirective, remarkTextColors, remarkBookmark, remarkDetails, remarkExcerpt, remarkStatus, remarkColumns, remarkAlerts, remarkToc, remarkContentMacros]}
            // rehypeMermaid·rehypeKatex는 rehypeHighlight **앞**이다 — 하이라이터가 토큰 span으로
            // 쪼개고 나면 원문을 되모을 수 없고, mermaid/math는 hljs에 등록된 언어도 아니다.
            rehypePlugins={[rehypeSlug, rehypeTableSpans, rehypeMermaid, rehypeKatex, [rehypeHighlight, { detect: false }]]}
            components={components}
          >
            {source}
          </ReactMarkdown>
        </div>
      </AttachmentMetaContext.Provider>
    </AlmCardsContext.Provider>
  );
}
