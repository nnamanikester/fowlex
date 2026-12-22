// The home's hero (remodel R2): a farm hand's phone and the owner's laptop, drawn as Fowlex's own
// screens. Shown finished (the log saved, the overview updated); HeroMotion plays the way there:
// the phone asks and is answered, a line runs to the laptop, and the overview moves by the log.
import { Laptop, Phone } from "@/components/site/ui-kit/device";
import { Sidebar, TabBar, TopBar } from "@/components/site/ui-kit/chrome";
import { LogQuestion, LogSaved, ProfitChart, StatCard } from "@/components/site/ui-kit/screens";
import { heroLog, LOG } from "@/lib/site/kit-data";

export function HeroArt() {
  const h = heroLog();
  const saved = [
    `${h.batch.code}, ${h.batch.house}`,
    `${LOG.deaths} died, ${LOG.sick} sick`,
    `${LOG.bags} bags of feed`,
  ];
  return (
    <div className="h-art">
      <Laptop
        className="h-laptop"
        label={`The owner's overview on a laptop: ${h.alive.after.toLocaleString("en-NG")} live birds, ${h.bags.after} bags of feed in the store`}
      >
        <Sidebar active="Overview" />
        <div className="h-desk">
          <div className="h-desk-head">
            <b>Overview</b>
            <span>Today</span>
          </div>
          <div className="h-toast" data-toast>
            <span className="h-avatar">M</span>
            {h.who.hand} logged {h.batch.house}: {LOG.deaths} died, {LOG.bags} bags
          </div>
          <div className="h-stats" data-stats>
            <StatCard
              label="Live birds"
              value={h.alive.after}
              from={h.alive.before}
              note={`${h.batch.code} · Day ${h.batch.day}`}
            />
            <StatCard
              label="Feed a bird so far"
              value={h.feedPerBird.after}
              from={h.feedPerBird.before}
              format="kg"
              note="On Ross 308's curve"
            />
            <StatCard
              label="Feed in the store"
              value={h.bags.after}
              from={h.bags.before}
              note={`${Math.floor(h.bags.after / LOG.bags)} days left`}
            />
          </div>
          <div data-chart>
            <ProfitChart />
          </div>
        </div>
      </Laptop>
      <Phone
        className="h-phone"
        label={`${h.who.hand}'s phone: today's log saved, ${LOG.deaths} died and ${LOG.bags} bags of feed`}
      >
        <TopBar title="Daily log" />
        <div className="h-layers">
          <div className="h-layer" data-layer="deaths">
            <LogQuestion
              step="Step 2 of 9"
              question="How many birds died today?"
              value={LOG.deaths}
              chips={[0, 1, 2, 3, 5]}
            />
          </div>
          <div className="h-layer" data-layer="bags">
            <LogQuestion
              step="Step 4 of 9"
              question="How many bags of feed did they eat?"
              value={LOG.bags}
              chips={[8, 10, 12, 14, 16]}
              unit="bags"
              button="Save the log"
            />
          </div>
          <div className="h-layer" data-layer="saved">
            <LogSaved lines={saved} />
          </div>
        </div>
        <TabBar active="log" />
      </Phone>
      {/* From the saved log on the phone, over to the laptop's "Musa logged" banner. */}
      <svg className="h-link" viewBox="0 0 1000 700" aria-hidden>
        <circle data-link-start cx="284" cy="342" r="5" />
        <path data-link d="M 284 342 C 330 342, 312 134, 352 134" />
        <circle data-link-end cx="352" cy="134" r="6" />
      </svg>
      <span className="h-who h-who-hand" aria-hidden>
        <span className="h-avatar">M</span>
        {h.who.hand}, farm hand
      </span>
      <span className="h-who h-who-owner" aria-hidden>
        <span className="h-avatar h-avatar-owner">Y</span>
        {h.who.owner}, the owner
      </span>
    </div>
  );
}
