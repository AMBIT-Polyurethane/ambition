import { PageSkeleton } from "@/components/page-skeleton";

// Shows right away on a tap while the screen loads (no frozen click).
export default function Loading() {
  return <PageSkeleton variant="detail" />;
}
