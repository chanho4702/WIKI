import { describe, expect, it } from "vitest";
import {
  attachmentDownloadHref,
  attachmentLinkFromHref,
  bodyReferencesAttachment,
  collectAttachmentLinkIds,
  fileKindOf,
  formatFileSize,
  inlineMediaKind,
} from "./attachmentLink";

describe("attachmentLinkFromHref", () => {
  it("본문 저장형 두 가지(내려받기·인라인)를 같은 첨부로 읽는다", () => {
    expect(attachmentLinkFromHref("/api/wiki/attachments/12")).toEqual({ id: "12" });
    expect(attachmentLinkFromHref("/api/wiki/attachments/12/inline")).toEqual({ id: "12" });
  });

  it("다른 경로·호스트가 붙은 주소·지난 버전·이관 자리표시는 첨부 칩이 아니다", () => {
    for (const href of [
      "/api/wiki/attachments/abc",
      "/api/wiki/attachments/12/versions/2",
      "https://evil.example/api/wiki/attachments/12",
      "/api/docs/attachments/12",
      "attachment:report.pdf",
      "/api/wiki/attachments/12?x=1",
      "",
    ]) {
      expect(attachmentLinkFromHref(href)).toBeNull();
    }
  });

  it("내려받기 저장형은 접두사·호스트 없는 정규 경로다", () => {
    expect(attachmentDownloadHref("31")).toBe("/api/wiki/attachments/31");
  });
});

describe("collectAttachmentLinkIds", () => {
  it("링크만 모으고 이미지 문법은 뺀다(중복 제거, 등장 순)", () => {
    const md = [
      "![그림](/api/wiki/attachments/1/inline)",
      "[보고서.pdf](/api/wiki/attachments/2) 와 [clip.mp4](/api/wiki/attachments/3/inline)",
      "[보고서.pdf](/api/wiki/attachments/2)",
    ].join("\n");
    expect(collectAttachmentLinkIds(md)).toEqual(["2", "3"]);
  });

  it("첨부 링크가 없으면 빈 배열", () => {
    expect(collectAttachmentLinkIds("그냥 [링크](https://example.com)")).toEqual([]);
  });
});

describe("bodyReferencesAttachment", () => {
  it("숫자 경계를 지킨다 — 1을 찾는데 12를 사용 중으로 세지 않는다", () => {
    const body = "[a.zip](/api/wiki/attachments/12)";
    expect(bodyReferencesAttachment(body, "12")).toBe(true);
    expect(bodyReferencesAttachment(body, "1")).toBe(false);
    expect(bodyReferencesAttachment("![x](/api/wiki/attachments/1/inline)", "1")).toBe(true);
  });
});

describe("inlineMediaKind", () => {
  it("백엔드 인라인 허용 목록의 동영상·오디오만 재생 대상", () => {
    expect(inlineMediaKind("video/mp4")).toBe("video");
    expect(inlineMediaKind("video/webm")).toBe("video");
    for (const t of ["audio/mpeg", "audio/ogg", "audio/wav", "audio/mp4", "audio/webm"]) {
      expect(inlineMediaKind(t)).toBe("audio");
    }
    for (const t of ["video/quicktime", "video/x-matroska", "application/octet-stream", "image/png", "application/pdf", ""]) {
      expect(inlineMediaKind(t)).toBeNull();
    }
  });
});

describe("fileKindOf", () => {
  it("MIME을 먼저, 없으면 확장자로 아이콘 종류를 고른다", () => {
    expect(fileKindOf("application/pdf", "x")).toBe("document");
    expect(fileKindOf("application/octet-stream", "data.zip")).toBe("archive");
    expect(fileKindOf(undefined, "표.xlsx")).toBe("spreadsheet");
    expect(fileKindOf(undefined, "deck.PPTX")).toBe("presentation");
    expect(fileKindOf(undefined, "clip.mov")).toBe("video");
    expect(fileKindOf("audio/mpeg", "x")).toBe("audio");
    expect(fileKindOf(undefined, "main.ts")).toBe("code");
    expect(fileKindOf(undefined, "이름없음")).toBe("file");
  });
});

describe("formatFileSize", () => {
  it("사람이 읽는 크기", () => {
    expect(formatFileSize(512)).toBe("512 B");
    expect(formatFileSize(1536)).toBe("1.5 KB");
    expect(formatFileSize(12 * 1024 * 1024)).toBe("12 MB");
  });
});
