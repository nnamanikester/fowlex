import Image from "next/image";

/**
 * A real screen of the app, framed as it's seen: the desktop in a browser window, and a phone in
 * front of it when there is one. Pictures are the app's own (public/marketing/app), taken at 2x.
 */
export function ProductShot({
  screen,
  phone,
  priority = false,
  className = "",
}: {
  screen: { src: string; alt: string };
  phone?: { src: string; alt: string };
  priority?: boolean;
  className?: string;
}) {
  return (
    <div className={`s-shot ${phone ? "s-shot-with-phone" : ""} ${className}`}>
      <div className="s-browser">
        <div className="s-browser-bar" aria-hidden>
          <i />
          <i />
          <i />
          <span>app.fowlex.com</span>
        </div>
        <Image
          src={screen.src}
          alt={screen.alt}
          width={2400}
          height={1500}
          sizes="(min-width: 72rem) 52rem, 92vw"
          {...(priority ? { preload: true, loading: "eager" as const, fetchPriority: "high" as const } : {})}
        />
      </div>
      {phone && (
        <div className="s-device">
          <Image src={phone.src} alt={phone.alt} width={720} height={1558} sizes="13rem" />
        </div>
      )}
    </div>
  );
}
