import wordmark from "../../../assets/brand/workpage-wordmark-dark.svg";

/**
 * 상단바 제품 워드마크(WorkPage). 상단바는 라이트·다크 모두 남색 크롬이라 어두운 바탕용 판 하나만 쓴다
 * (흰 Work + 연보라 제품명, Work 리디자인 §5.1). 글자가 윤곽선이라 글꼴에 기대지 않는다.
 * 제품 전환 메뉴를 띄울 수 없는 자리 — 셸 스켈레톤(라우터 바깥)과 공개 문서 인스턴스 — 에서 쓴다.
 * 링크는 호출하는 쪽이 감싼다.
 */
export function WikiBrandLogo() {
  return <img className="wiki-brand-logo" src={wordmark} alt="WorkPage" width={117} height={26} />;
}
