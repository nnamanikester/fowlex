// The tour's screens (remodel R3): each job shown as Fowlex's own screen, drawn with the vector UI
// kit, finished. TourMotion plays the open tab's screen when it's shown and again when it's chosen.
import { Phone } from "@/components/site/ui-kit/device";
import { TabBar, TopBar } from "@/components/site/ui-kit/chrome";
import {
  BatchCard,
  InvoiceCard,
  MetricCard,
  PayRunCard,
  ProfitChart,
  SellNow,
  StockGauge,
  WalletCard,
} from "@/components/site/ui-kit/screens";

export function TourArt({ slug }: { slug: string }) {
  switch (slug) {
    case "broilers":
      return (
        <div className="t-art t-art-cards">
          <BatchCard day={26} />
          <BatchCard day={9} />
        </div>
      );
    case "stock-feed":
      return (
        <div className="t-art">
          <StockGauge />
        </div>
      );
    case "sales-invoices":
      return (
        <div className="t-art t-art-phone">
          <Phone label="Sell now on a phone: 20 birds at ₦8,000, cash">
            <TopBar title="Sales" />
            <SellNow />
            <TabBar active="more" />
          </Phone>
          <div className="t-slide" data-slide>
            <InvoiceCard />
          </div>
        </div>
      );
    case "payments-wallet":
      return (
        <div className="t-art">
          <WalletCard />
        </div>
      );
    case "reports":
      return (
        <div className="t-art t-art-cards">
          <MetricCard label="Income this month" valueKobo={2_370_000_000} points={[3, 3, 4, 3, 8, 9, 6, 10]} />
          <ProfitChart />
        </div>
      );
    case "staff-payroll":
      return (
        <div className="t-art">
          <PayRunCard />
        </div>
      );
    default:
      return null;
  }
}
