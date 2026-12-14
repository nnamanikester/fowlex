"use client";

import * as React from "react";

import s from "./farm-on-the-way.module.css";

/** A layer of the world drawn twice, side by side, so it scrolls without a seam. */
function Tile({ className, children }: { className: string; children: React.ReactNode }) {
  return (
    <g className={className}>
      <g>{children}</g>
      <g transform="translate(320 0)">{children}</g>
    </g>
  );
}

/** The signpost's board fits a short name; a long one is cut with an ellipsis. */
const onSign = (name: string) => (name.length > 15 ? `${name.slice(0, 14)}…` : name);

/**
 * A Fowlex hen on her way to the next farm: she walks on the spot while hills, a far barn, the
 * fence, a signpost with the farm's name and the grass go by behind her. Decorative: what's
 * happening is said in words beside it.
 */
export function FarmOnTheWay({ name }: { name: string }) {
  return (
    <svg viewBox="0 0 320 164" className="block h-auto w-full" aria-hidden focusable="false">
      <rect className={s.sky} width="320" height="164" />
      <circle className={s.sunGlow} cx="266" cy="34" r="22" />
      <circle className={s.sun} cx="266" cy="34" r="13" />

      <Tile className={s.clouds}>
        <path className={s.cloud} d="M34 34a9 9 0 0 1 17-4 7 7 0 0 1 12 3 6 6 0 0 1 0 12H38a8 8 0 0 1-4-11z" />
        <path className={s.cloud} d="M176 20a7 7 0 0 1 13-3 6 6 0 0 1 10 3 5 5 0 0 1 0 10h-20a6 6 0 0 1-3-10z" />
      </Tile>

      <Tile className={s.far}>
        <path className={s.hills} d="M0 112 C40 86 80 90 118 102 S196 78 238 94 S300 100 320 112 V124 H0 Z" />
        {/* A farm on the far hill: a red barn and its silo. */}
        <g transform="translate(212 78) scale(0.62)">
          <rect className={s.silo} x="27" y="2" width="9" height="26" rx="4.5" />
          <rect className={s.barn} x="0" y="11" width="24" height="17" />
          <path className={s.barnRoof} d="M-2.5 12 L12 1 L26.5 12 Z" />
          <rect className={s.barnTrim} x="7.5" y="17" width="9" height="11" />
          <path className={s.barnTrim} d="M7.5 17 L16.5 28 M16.5 17 L7.5 28" />
        </g>
      </Tile>

      {/* Grass behind the fence, the dirt road she walks, grass in front. */}
      <rect className={s.ground} y="112" width="320" height="52" />
      <rect className={s.road} y="124" width="320" height="19" />
      <line className={s.roadEdge} x1="0" y1="124.5" x2="320" y2="124.5" />
      <line className={s.roadEdge} x1="0" y1="142.5" x2="320" y2="142.5" />

      <Tile className={s.near}>
        {Array.from({ length: 8 }, (_, i) => (
          <line key={i} className={s.fence} x1={i * 40 + 6} y1="100" x2={i * 40 + 6} y2="123" />
        ))}
        <line className={s.fence} x1="0" y1="106" x2="320" y2="106" />
        <line className={s.fence} x1="0" y1="115" x2="320" y2="115" />
        {/* The way to the farm she's going to. */}
        <g transform="translate(150 76)">
          <line className={s.fence} x1="38" y1="16" x2="38" y2="47" />
          <rect className={s.signBoard} x="0" y="0" width="76" height="17" rx="3" />
          <text className={s.signText} x="38" y="11.6" textAnchor="middle">
            {onSign(name)}
          </text>
        </g>
      </Tile>

      <Tile className={s.front}>
        {[22, 70, 118, 166, 214, 262, 304].map((x, i) => (
          <circle key={x} className={s.stone} cx={x} cy={i % 2 ? 138 : 129} r={i % 3 ? 1.1 : 1.6} />
        ))}
      </Tile>

      {/* The hen: tail, body, wing, head; legs stepping; dust from her feet. */}
      <g transform="translate(118 64)">
        <circle className={`${s.dust} ${s.puff}`} cx="26" cy="69" r="3.4" />
        <circle className={`${s.dust} ${s.puff}`} cx="32" cy="70" r="2.6" />
        <g className={s.legA}>
          <line className={s.legLine} x1="36" y1="56" x2="36" y2="69" />
          <path className={s.legLine} d="M31 70.5 L36 69 L41 70.8" />
        </g>
        <g className={s.legB}>
          <line className={s.legLine} x1="45" y1="56" x2="45" y2="69" />
          <path className={s.legLine} d="M40 70.5 L45 69 L50 70.8" />
        </g>
        <g className={s.bob}>
          <g className={s.tail}>
            <path className={s.henTail} d="M18 34 C8 28 6 14 12 5 C16 15 21 21 28 25 Z" />
            <path className={s.henTail} d="M20 38 C10 35 4 25 6 16 C12 25 19 29 27 30 Z" />
          </g>
          <path
            className={s.henBody}
            d="M16 36 C16 21 32 14 47 18 C59 21 65 32 63 43 C61 55 49 61 37 61 C24 61 16 51 16 36 Z"
          />
          <path
            className={s.henWing}
            d="M27 39 C33 30 50 29 58 38 C55 40 54 44 51 45 C49 48 46 49 43 48 C40 51 36 50 34 47 C30 47 28 44 27 39 Z"
          />
          <path className={s.henBody} d="M49 24 C52 15 57 12 62 14 L61 27 C57 30 52 30 49 24 Z" />
          <g className={s.head}>
            <circle className={s.henBody} cx="61" cy="15" r="9" />
            <path
              className={s.comb}
              d="M54.5 8.5 C54 2.5 58.5 1.5 59.5 6.5 C60.5 0.5 65.5 0.8 65.5 6.5 C67.5 2.8 71.5 5 68.5 9.5 Z"
            />
            <path className={s.beak} d="M69 13.8 L76 16.4 L69 19 Z" />
            <path className={s.comb} d="M67.2 19.6 C69.4 24.6 66.4 26.8 64.4 23.8 C64.2 21.8 65.4 20.6 67.2 19.6 Z" />
            <circle className={s.eye} cx="63" cy="13.2" r="2" />
            <circle className={s.pupil} cx="63.6" cy="13.2" r="1" />
          </g>
        </g>
      </g>

      <Tile className={s.front}>
        {[14, 62, 104, 158, 214, 268, 300].map((x, i) => (
          <path
            key={x}
            className={s.grass}
            d={`M${x} 156 l-2 -7 M${x} 156 l1 -9 M${x} 156 l3 -6`}
            opacity={i % 2 ? 0.7 : 1}
          />
        ))}
        {[44, 190, 250].map((x) => (
          <circle key={x} className={s.flower} cx={x} cy="151" r="1.9" />
        ))}
      </Tile>
    </svg>
  );
}

/** The words under the picture: where she's going, with three dots that breathe. */
export function OnTheWayCaption({ name }: { name: string }) {
  return (
    <p className="text-center text-sm font-semibold text-fg-heading">
      Opening {name}
      <span className={s.dots} aria-hidden>
        <span>.</span>
        <span>.</span>
        <span>.</span>
      </span>
    </p>
  );
}
