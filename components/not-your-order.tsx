import { TopBar, Empty } from "@/components/ui";

/** A sales rep opened another rep's order (an old link, or one remembered on the device). */
export function NotYourOrder({ no }: { no?: string | number | null }) {
  return (
    <main className="shell">
      <TopBar title={no ? `Order ${no}` : "Order"} back="/orders" />
      <Empty icon="shield" title="This is another sales rep's order">
        You can open the orders you placed and your own customers&apos; orders. If this customer should be yours, ask an admin to assign them to you.
      </Empty>
    </main>
  );
}
