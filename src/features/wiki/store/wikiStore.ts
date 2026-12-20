// src/features/wiki/store/wikiStore.ts
// 듀얼모드 진입점 — 프로덕션 또는 API 환경변수가 있으면 백엔드 어댑터, 순수 dev/test는 목업.
// 공개 함수 시그니처·의미론은 store/CLAUDE.md 계약 그대로. 화면·테스트는 이 모듈만 import한다.
import * as mock from "./wikiMock";
import * as api from "./wikiApi";
import { USE_BACKEND } from "./apiClient";
import { readMockDelay, withMockDelay } from "./mock/devDelay";

// 개발 서버에서만 `?mockDelay=ms`로 목업 응답을 늦춘다(로딩 스켈레톤 확인용, mock/devDelay.ts)
const impl = USE_BACKEND
  ? api
  : import.meta.env.DEV && import.meta.env.MODE !== "test"
    ? withMockDelay(mock, readMockDelay())
    : mock;

export const listUsers = impl.listUsers;
export const listSelectableUsers = impl.listSelectableUsers;
export const getCurrentUser = impl.getCurrentUser;
// 조직(U4) — 전역 관리자 판정·사용자 검색·공용 관리 화면(`@chanho/org-admin`)의 인증 fetch
export const getOrgMe = impl.getOrgMe;
export const searchUsers = impl.searchUsers;
// 사람 프로필(F-07) — 프로필 화면·멘션/작성자 호버 카드
export const getPersonProfile = impl.getPersonProfile;
export const listPersonPages = impl.listPersonPages;
// 홈 피드(2026-10-24) — 컨플 홈 "인기"·"팔로잉"
export const listPopularFeed = impl.listPopularFeed;
export const listRecentFeed = impl.listRecentFeed;
export const listFollowingFeed = impl.listFollowingFeed;
export const orgApiFetch = impl.orgApiFetch;
// 위키↔ALM 스마트 링크(W3) — 보기 화면이 본문의 ALM 이슈 링크를 키·제목·상태로 올려 그린다
export const fetchAlmIssueCards = impl.fetchAlmIssueCards;
export const requestCollaborationTicket = impl.requestCollaborationTicket;
export const bootstrapCollaborationDocument = impl.bootstrapCollaborationDocument;
export const listSpaces = impl.listSpaces;
export const createSpace = impl.createSpace;
export const updateSpace = impl.updateSpace;
export const setSpaceLabels = impl.setSpaceLabels;
export const deleteSpace = impl.deleteSpace;
export const listSpaceGrants = impl.listSpaceGrants;
export const addSpaceGrant = impl.addSpaceGrant;
export const removeSpaceGrant = impl.removeSpaceGrant;
export const getPage = impl.getPage;
export const createPage = impl.createPage;
export const updatePage = impl.updatePage;
export const setPageIcon = impl.setPageIcon;
export const recordPageView = impl.recordPageView;
export const listBlogPosts = impl.listBlogPosts;
export const listBlogPostPage = impl.listBlogPostPage;
export const downloadPagePdf = impl.downloadPagePdf;
export const downloadPageDocx = impl.downloadPageDocx;
export const importMarkdownFiles = impl.importMarkdownFiles;
export const listNotifications = impl.listNotifications;
export const markNotificationsRead = impl.markNotificationsRead;
export const getNotificationPrefs = impl.getNotificationPrefs;
export const updateNotificationPrefs = impl.updateNotificationPrefs;
export const getPageRestrictions = impl.getPageRestrictions;
export const setPageRestrictions = impl.setPageRestrictions;
export const listTeams = impl.listTeams;
export const commitCollaborationDraft = impl.commitCollaborationDraft;
export const publishPage = impl.publishPage;
export const deletePage = impl.deletePage;
export const movePage = impl.movePage;
export const copyPage = impl.copyPage;
export const listTrash = impl.listTrash;
// 쪽 목록(WIKI-4) — 서버 X-Next-Cursor/X-Truncated 계약. 전량 함수는 그대로 두고(잘리면 이어 읽음) 화면만 쪽으로 읽는다
export const listTrashSlice = impl.listTrashSlice;
export const listArchive = impl.listArchive;
export const listArchiveSlice = impl.listArchiveSlice;
export const archivePage = impl.archivePage;
export const unarchivePage = impl.unarchivePage;
export const restorePage = impl.restorePage;
export const purgePage = impl.purgePage;
export const emptyTrash = impl.emptyTrash;
export const listLabels = impl.listLabels;
export const setLabels = impl.setLabels;
export const listSpaceLabels = impl.listSpaceLabels;
export const suggestLabels = impl.suggestLabels;
export const listPagePaths = impl.listPagePaths;
export const listTemplates = impl.listTemplates;
export const createTemplate = impl.createTemplate;
export const updateTemplate = impl.updateTemplate;
export const deleteTemplate = impl.deleteTemplate;
export const savePageAsTemplate = impl.savePageAsTemplate;
export const listPagesWithLabel = impl.listPagesWithLabel;
export const listPagesWithLabelSlice = impl.listPagesWithLabelSlice;
export const listBacklinks = impl.listBacklinks;
export const setCommentResolved = impl.setCommentResolved;
export const getWatchState = impl.getWatchState;
export const setWatchState = impl.setWatchState;
export const getSpaceWatchState = impl.getSpaceWatchState;
export const listWatches = impl.listWatches;
export const unwatchMany = impl.unwatchMany;
export const setSpaceWatchState = impl.setSpaceWatchState;
export const setPageOwner = impl.setPageOwner;
export const verifyPage = impl.verifyPage;
export const unverifyPage = impl.unverifyPage;
export const listChildren = impl.listChildren;
export const listChildrenSlice = impl.listChildrenSlice;
export const listAncestors = impl.listAncestors;
export const listDescendants = impl.listDescendants;
export const lookupPagesByTitle = impl.lookupPagesByTitle;
export const searchPageTitles = impl.searchPageTitles;
export const listPagesByIds = impl.listPagesByIds;
export const listRecentlyUpdated = impl.listRecentlyUpdated;
export const listVersions = impl.listVersions;
export const listVersionPage = impl.listVersionPage;
export const getVersionByNumber = impl.getVersionByNumber;
export const getVersion = impl.getVersion;
export const restoreVersion = impl.restoreVersion;
export const listComments = impl.listComments;
export const listCommentThreads = impl.listCommentThreads;
export const addComment = impl.addComment;
export const updateComment = impl.updateComment;
export const deleteComment = impl.deleteComment;
export const listAttachments = impl.listAttachments;
export const listAttachmentsSlice = impl.listAttachmentsSlice;
export const uploadAttachment = impl.uploadAttachment;
export const confirmAttachments = impl.confirmAttachments;
export const attachmentUrl = impl.attachmentUrl;
export const inlineAttachmentUrl = impl.inlineAttachmentUrl;
export const attachmentIdFromInlineUrl = impl.attachmentIdFromInlineUrl;
export const listAttachmentVersions = impl.listAttachmentVersions;
export const restoreAttachmentVersion = impl.restoreAttachmentVersion;
export const attachmentVersionUrl = impl.attachmentVersionUrl;
export const listStars = impl.listStars;
export const setPageStar = impl.setPageStar;
export const setSpaceStar = impl.setSpaceStar;
export const listRecentPages = impl.listRecentPages;
export const listMyDrafts = impl.listMyDrafts;
export const listAudit = impl.listAudit;
export const listAuditFeed = impl.listAuditFeed;
export const listSpaceDeletions = impl.listSpaceDeletions;
export const sharePage = impl.sharePage;
export const ensurePersonalSpace = impl.ensurePersonalSpace;
export const createTeam = impl.createTeam;
export const deleteTeam = impl.deleteTeam;
export const listTeamMembers = impl.listTeamMembers;
export const addTeamMember = impl.addTeamMember;
export const removeTeamMember = impl.removeTeamMember;
export const listMyTasks = impl.listMyTasks;
export const listMyTasksSlice = impl.listMyTasksSlice;
export const setTaskDone = impl.setTaskDone;
export const listPageReactions = impl.listPageReactions;
export const setPageReaction = impl.setPageReaction;
export const setCommentReaction = impl.setCommentReaction;
export const listGrantAudit = impl.listGrantAudit;
export const getSearchIndexStatus = impl.getSearchIndexStatus;
export const startReindex = impl.startReindex;
export const getReindexJob = impl.getReindexJob;
// 마이그레이션(M1) — 전역 관리자 화면(`/admin/migrations`). listMigrationJobs가 null이면 권한 없음.
export const probeConfluenceDc = impl.probeConfluenceDc;
export const listMigrationJobs = impl.listMigrationJobs;
export const createMigrationJob = impl.createMigrationJob;
export const discoverMigrationJob = impl.discoverMigrationJob;
export const startMigrationJob = impl.startMigrationJob;
export const cancelMigrationJob = impl.cancelMigrationJob;
export const getMigrationJob = impl.getMigrationJob;
export const getMigrationReport = impl.getMigrationReport;
export const rerunMigrationLinkFixup = impl.rerunMigrationLinkFixup;
export const listMigrationItems = impl.listMigrationItems;
// 이관 WIKI-2(2TB+) — 상세 화면은 getMigrationStatus만 폴링한다(탭 데이터는 열 때만 키셋으로).
export const preflightMigrationSource = impl.preflightMigrationSource;
export const listMigrationArchives = impl.listMigrationArchives;
export const startMigrationRun = impl.startMigrationRun;
export const pauseMigrationJob = impl.pauseMigrationJob;
export const resumeMigrationJob = impl.resumeMigrationJob;
export const getMigrationStatus = impl.getMigrationStatus;
export const listMigrationIssues = impl.listMigrationIssues;
export const listMigrationBlobs = impl.listMigrationBlobs;
export const retryMigrationItems = impl.retryMigrationItems;
export const skipMigrationItems = impl.skipMigrationItems;
export const getMigrationReconciliation = impl.getMigrationReconciliation;
export const downloadMigrationReconciliationCsv = impl.downloadMigrationReconciliationCsv;
export const listMigrationRuns = impl.listMigrationRuns;
export const listMigrationDeleteCandidates = impl.listMigrationDeleteCandidates;
export const approveMigrationDeletes = impl.approveMigrationDeletes;
export const updateMigrationCredentials = impl.updateMigrationCredentials;
export const retryMigrationBlobs = impl.retryMigrationBlobs;
export const fetchInlineAttachment = impl.fetchInlineAttachment;
// 본문 파일 칩·동영상/오디오(N9) — 인증 내려받기(Blob)와 익명 인스턴스 전용 스트리밍 주소
export const fetchAttachmentContent = impl.fetchAttachmentContent;
export const attachmentStreamUrl = impl.attachmentStreamUrl;
export const deleteAttachment = impl.deleteAttachment;
export const searchContent = impl.searchContent;

// 테스트 전용 — 항상 목업 캐시를 초기화(백엔드 모드에선 테스트를 돌리지 않음).
export const __resetForTest = mock.__resetForTest;
