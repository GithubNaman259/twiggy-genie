import React from "react";

/**
 * Original compact Twiggy SVG wordmark (rounded geometric sans + spark/leaf motif).
 */
export function TwiggyLogo({ dark = false }: { dark?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2 select-none">
      <svg
        width="32"
        height="32"
        viewBox="0 0 32 32"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
      >
        <rect width="32" height="32" rx="10" fill="#F47721" />
        <path
          d="M9 11.5H23M16 11.5V22.5"
          stroke="white"
          strokeWidth="2.8"
          strokeLinecap="round"
        />
        <path
          d="M21.5 6.8L22.4 8.9L24.5 9.8L22.4 10.7L21.5 12.8L20.6 10.7L18.5 9.8L20.6 8.9L21.5 6.8Z"
          fill="#FFF4EC"
        />
      </svg>
      <span
        className={`text-[21px] font-extrabold tracking-tight ${
          dark ? "text-white" : "text-ink"
        }`}
      >
        twiggy
      </span>
    </span>
  );
}
