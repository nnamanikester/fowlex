import { Done } from "./done";

/** The log saved: what was recorded, each line ticked. */
export function LogSaved({ lines }: { lines: string[] }) {
  return (
    <div className="vk-screen vk-saved">
      <Done />
      <h4 className="vk-q">Today&apos;s log is saved</h4>
      <ul>
        {lines.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
      <p className="vk-step">The owner sees it now.</p>
    </div>
  );
}
