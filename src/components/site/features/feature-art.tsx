// Each feature page's opening flow (remodel R7), drawn with the vector UI kit and shown finished.
// FeatureMotion plays it once in view (and on Play): the store filling then counting down, an invoice
// paid into the wallet and a payout out, houses joining into a farm and a batch booked.
import { Egg, House, Package, Thermometer, Wheat } from "lucide-react";

import { MoneyArt } from "@/components/site/home/money-art";
import { TourArt } from "@/components/site/home/tour-art";
import { InvoiceCard, Tick } from "@/components/site/ui-kit/screens";
import { DELIVERY, HATCH, HOUSES, LAYERS, LOG, STORE } from "@/lib/site/kit-data";
import { formatTick } from "@/lib/site/motion";

function StockFlow() {
  return (
    <div className="ff-stack">
      <div className="vk vk-card ff-row" data-delivery>
        <span className="c-icon">
          <Package />
        </span>
        <div>
          <b>{DELIVERY.from} delivered</b>
          <small>
            {DELIVERY.bags} bags of {DELIVERY.item.toLowerCase()}
          </small>
        </div>
        <span className="ff-bags" aria-hidden>
          {Array.from({ length: 6 }, (_, i) => (
            <i key={i} data-bag />
          ))}
        </span>
      </div>
      <div
        className="vk vk-card"
        data-store
        data-store-bought={STORE.bought}
        data-store-left={STORE.bags}
        data-store-per-day={STORE.perDay}
      >
        <div className="vk-batch-head">
          <Wheat />
          <div>
            <b>{STORE.item}</b>
            <small>{STORE.perDay} bags a day</small>
          </div>
        </div>
        <p className="vk-big">
          <span className="vk-num" data-bags>
            {STORE.bags}
          </span>{" "}
          <small>bags</small>
        </p>
        <div className="vk-gauge">
          <i data-gauge style={{ width: `${(STORE.bags / STORE.bought) * 100}%` }} />
        </div>
        <p className="vk-label">
          <span className="vk-num" data-days>
            {STORE.daysLeft}
          </span>{" "}
          days of feed left
        </p>
      </div>
      <div className="vk vk-card ff-row" data-log>
        <span className="h-avatar">M</span>
        <div>
          <b>Musa logged the morning</b>
          <small>{LOG.bags} bags of feed, House A</small>
        </div>
      </div>
    </div>
  );
}

function PaymentsFlow() {
  return (
    <div className="ff-stack">
      <div className="vk" data-invoice>
        <InvoiceCard paid />
      </div>
      <MoneyArt />
    </div>
  );
}

function FarmFlow() {
  return (
    <div className="vk vk-card ff-farm" data-farm>
      <div className="vk-invoice-head">
        <div>
          <b>Sunrise Poultry</b>
          <small>{HOUSES.length} houses · one farm</small>
        </div>
      </div>
      <div className="ff-houses">
        {HOUSES.map((h) => (
          <div key={h.name} className="ff-house" data-house>
            <House />
            <b>{h.name}</b>
            <small>Holds {h.holds.toLocaleString("en-NG")}</small>
            {h.batch ? (
              <span className="vk-pill" data-status="sent" data-batch={h.name === "House A" ? "" : undefined}>
                {h.batch}
              </span>
            ) : (
              <span className="vk-pill">Empty</span>
            )}
            <small>{h.note}</small>
          </div>
        ))}
      </div>
    </div>
  );
}

function LayersCard() {
  return (
    <div className="vk vk-card ff-solo">
      <div className="vk-batch-head">
        <Egg />
        <div>
          <b>Eggs today, {LAYERS.house}</b>
          <small>{LAYERS.hens.toLocaleString("en-NG")} hens</small>
        </div>
      </div>
      <p className="vk-big">
        <Tick value={LAYERS.eggs} />
      </p>
      <dl className="vk-stats">
        <div data-rise>
          <dt>In trays of 30</dt>
          <dd>
            <Tick value={LAYERS.trays} /> <small>+{LAYERS.loose}</small>
          </dd>
        </div>
        <div data-rise>
          <dt>Laying rate</dt>
          <dd>
            <Tick value={LAYERS.rate} format="pct" />
          </dd>
        </div>
        <div data-rise>
          <dt>Cracked</dt>
          <dd>{LAYERS.cracked}</dd>
        </div>
      </dl>
    </div>
  );
}

function HatchCard() {
  return (
    <div className="vk vk-card ff-solo">
      <div className="vk-batch-head">
        <Thermometer />
        <div>
          <b>
            {HATCH.incubator}, {HATCH.setting}
          </b>
          <small>
            Day {HATCH.day} of {HATCH.of}
          </small>
        </div>
      </div>
      <div className="vk-gauge">
        <i data-gauge style={{ width: `${(HATCH.day / HATCH.of) * 100}%` }} />
      </div>
      <dl className="vk-stats">
        <div data-rise>
          <dt>Eggs set</dt>
          <dd>
            <Tick value={HATCH.set} />
          </dd>
        </div>
        <div data-rise>
          <dt>Fertile at candling</dt>
          <dd>
            <Tick value={HATCH.fertilePct} format="pct" />
          </dd>
        </div>
      </dl>
      <p className="vk-label">
        Hatch day in {HATCH.of - HATCH.day} days: {formatTick(HATCH.fertile)} chicks expected at most
      </p>
    </div>
  );
}

export function FeatureArt({ slug }: { slug: string }) {
  switch (slug) {
    case "stock-feed":
      return <StockFlow />;
    case "payments-wallet":
      return <PaymentsFlow />;
    case "broilers":
      return <FarmFlow />;
    case "layers":
      return <LayersCard />;
    case "hatchery":
      return <HatchCard />;
    default:
      return <TourArt slug={slug} />;
  }
}
