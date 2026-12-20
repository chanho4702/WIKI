import type { Space, User } from "../store/types";

/**
 * 스페이스 라우트(`/spaces/:spaceId/*`)의 하위 페이지에 Outlet으로 전달하는 컨텍스트.
 * 이전엔 WikiLayout이 소유했으나, 글로벌 셸(AppShell)로 사이드바를 끌어올리면서 타입만 별도
 * 모듈로 분리했다.
 *
 * 2026-08-29부터 **페이지 목록은 여기 없다**. 사이드바가 지연 트리로 바뀌면서 "스페이스의 전
 * 페이지"라는 것이 화면에 존재하지 않게 됐다 — 목록이 필요한 화면은 각자 필요한 만큼 서버에 묻는다.
 */
export interface WikiOutletContext {
  /** 현재 스페이스 (Breadcrumbs의 스페이스 이름 등) */
  space: Space;
  /**
   * 페이지 생성/수정/삭제 후 사이드바 트리를 다시 로드한다.
   * 지연 트리(2026-08-29)라 "펼쳐 둔 자리"만 다시 읽는다 — 화면은 더 이상 스페이스 전
   * 페이지를 들고 있지 않으므로, 목록이 필요한 화면은 각자 서버에 묻는다.
   */
  reloadPages: () => Promise<void>;
  /**
   * 스페이스 목록(이름·라벨)을 다시 읽는다 — 설정에서 바꾼 것이 디렉토리·셸에 바로 보이게.
   * 선택인 이유: 하위 화면을 Outlet 없이 띄우는 테스트 하네스가 이 값을 주지 않는다.
   */
  reloadSpaces?: () => void | Promise<void>;
  /**
   * 셸(AppShell)이 한 번 읽은 현재 사용자 — 아직 못 읽었거나 실패·익명이면 null.
   * 선택인 이유: 하위 화면을 Outlet 없이 띄우는 테스트 하네스가 이 값을 주지 않는다.
   */
  currentUser?: User | null;
  /**
   * 현재 사용자 조회가 끝났는지(성공·실패 모두 true) — `currentUser === null`만으로는 "아직 모름"과 "못 읽음"을
   * 가를 수 없다. 편집 화면은 계정별 로컬 복구본을 확인하기 전까지 편집을 잠그는 데 쓴다. 미지정(하네스)은 끝난 것으로 본다.
   */
  currentUserLoaded?: boolean;
}
