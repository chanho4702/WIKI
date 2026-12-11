import type { ProductSwitcherProduct } from "@chanho/react";
import type { ProductFeatures } from "../store/platformApi";

/** 이 앱(WorkPage)의 제품 id — 설치 옵션 `products.wiki`의 키와 같다. */
export const CURRENT_PRODUCT = "wiki";

/**
 * 상단바 제품 전환 메뉴의 항목(Work 리디자인 §5.1) — 설치 옵션 `/api/platform/features`의 `products`에서
 * 파생한다. 설치되지 않은 제품은 메뉴에 없다(제품 단독 판매 전제 — 죽은 링크를 만들지 않는다).
 *
 * - WorkPage(이 앱)는 언제나 있다 — 설치 옵션을 아직 모르거나(null) 못 읽었을 때도 메뉴가 비지 않게.
 * - WorkMate는 따로 설치되는 제품이 아니라 ALM 안의 AI 팀 화면이다 — ALM이 설치됐을 때 함께 보인다(D4).
 *   진입점은 ALM 프로젝트 목록이다: "마지막 연 프로젝트의 AI 사무실"(D3)은 ALM 앱만 아는 값이다.
 * - 주소는 게이트웨이 오리진 기준 절대 경로다. 다른 앱으로의 이동은 전체 이동이고, 이 앱 항목만 라우터로 간다.
 */
export function switcherProducts(products: ProductFeatures | null | undefined): ProductSwitcherProduct[] {
  const items: ProductSwitcherProduct[] = [
    { id: CURRENT_PRODUCT, name: "WorkPage", description: "문서·스페이스 — 위키", href: `${import.meta.env.BASE_URL}home` },
  ];
  if (products?.alm) {
    items.push(
      { id: "alm", name: "WorkTrack", description: "이슈·보드·스프린트", href: "/alm/home" },
      { id: "workmate", name: "WorkMate", description: "AI 팀원 — 사무실·실행 기록·승인", href: "/alm/projects" },
    );
  }
  return items;
}
