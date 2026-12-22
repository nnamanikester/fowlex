// Devices the vector screens sit in (R1). Everything inside is sized in em, so one font size
// (`--vk-size`) scales the whole device. The device is a picture: screen readers get its label, and
// the words inside are hidden from them (they're the product's own, shown for looks).
import type * as React from "react";

export function Phone({
  label,
  children,
  className = "",
}: {
  label: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <figure className={`vk vk-phone ${className}`} aria-label={label} role="img">
      <div className="vk-phone-screen" aria-hidden>
        <div className="vk-status">
          <span>9:41</span>
          <span className="vk-status-icons">
            <i />
            <i />
            <i />
          </span>
        </div>
        {children}
      </div>
    </figure>
  );
}

export function Laptop({
  label,
  children,
  className = "",
}: {
  label: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <figure className={`vk vk-laptop ${className}`} aria-label={label} role="img">
      <div className="vk-laptop-lid" aria-hidden>
        <div className="vk-laptop-screen">{children}</div>
      </div>
      <div className="vk-laptop-base" aria-hidden />
    </figure>
  );
}
