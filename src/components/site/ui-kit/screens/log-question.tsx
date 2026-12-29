import { Tick } from "./tick";

/** One question of the daily log, answered: a number, the chips that pick it, and the button on. */
export function LogQuestion({
  step,
  question,
  value,
  chips,
  button = "Next",
  unit,
}: {
  step: string;
  question: string;
  value: number;
  chips: number[];
  button?: string;
  unit?: string;
}) {
  return (
    <div className="vk-screen">
      <p className="vk-step">{step}</p>
      <h4 className="vk-q">{question}</h4>
      <div className="vk-stepper">
        <span>−</span>
        <span>
          <Tick value={value} />
          {unit && <small className="vk-unit"> {unit}</small>}
        </span>
        <span>+</span>
      </div>
      <div className="vk-chips">
        {chips.map((n) => (
          <span key={n} data-on={n === value ? "" : undefined}>
            {n}
          </span>
        ))}
      </div>
      <span className="vk-btn" data-press>
        {button}
      </span>
    </div>
  );
}
