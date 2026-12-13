// Shared UI kit (board #82): build every shopper and seller screen from these.
// Rules: docs/frontend-guidelines.md.
export { Button, buttonClasses } from "./components/button"
export type { ButtonVariant } from "./components/button"
export { Field } from "./components/field"
export { FormErrorSummary } from "./components/form-error-summary"
export type { FormError } from "./components/form-error-summary"
export { Icon } from "./components/icon"
export type { IconName } from "./components/icon"
export { MikesPickBadge } from "./components/mikes-pick-badge"
export { OfflineBanner, SlowNetworkNotice, useOnline } from "./components/network"
export { formatInr, Price } from "./components/price"
export { ProductCard, ProductGrid, ProductGridItem } from "./components/product-card"
export type { ProductCardData } from "./components/product-card"
export { ProductCardSkeleton, ProductGridSkeleton, Skeleton } from "./components/skeleton"
export { StatePanel } from "./components/state-panel"
export type { StateAction } from "./components/state-panel"
export {
  EmptyState,
  ErrorState,
  NoAccessState,
  NoResultsState,
  NotFoundState,
  ServiceUnavailableState,
  SessionExpiredState,
  SuccessState,
} from "./components/states"
export { CapsLabel, Signature } from "./components/typography"
