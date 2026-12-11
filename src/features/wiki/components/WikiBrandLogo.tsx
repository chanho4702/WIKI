import wordmarkDark from "../../../assets/brand/workpage-wordmark-dark.svg";
import wordmarkLight from "../../../assets/brand/workpage-wordmark-light.svg";

/**
 * 상단바 좌상단 제품 워드마크(WorkPage). 글자가 윤곽선이라 글꼴에 기대지 않는다.
 * 라이트·다크 두 판을 함께 두고 루트 [data-theme]에 따라 CSS가 하나만 보인다 — 테마 전환이
 * 렌더 없이 즉시 따라가고, 숨은 쪽은 display:none이라 접근성 트리에도 하나만 남는다.
 * 라우터 바깥(셸 스켈레톤)에서도 쓰므로 링크는 호출하는 쪽이 감싼다.
 */
export function WikiBrandLogo() {
  return (
    <>
      <img className="wiki-brand-logo wiki-brand-logo-light" src={wordmarkLight} alt="WorkPage" width={121} height={28} />
      <img className="wiki-brand-logo wiki-brand-logo-dark" src={wordmarkDark} alt="WorkPage" width={121} height={28} />
    </>
  );
}
