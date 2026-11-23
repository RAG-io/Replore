interface LogoProps {
  size?: "sm" | "md" | "lg";
  showText?: boolean;
  className?: string;
}

const sizeMap = {
  sm: { icon: 24, text: "text-base" },
  md: { icon: 32, text: "text-xl" },
  lg: { icon: 40, text: "text-2xl" },
} as const;

/**
 * Single-colour R mark on a graphite tile, drawn inline so it stays crisp at
 * 16 px and picks up the product accent token.
 */
export function BrandMark({
  size = 24,
  className = "",
}: {
  size?: number;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 795 793"
      width={size}
      height={size}
      className={className}
      role="img"
      aria-label="Replore"
      focusable="false"
    >
      <rect
        width="795"
        height="793"
        rx="199"
        fill="var(--bg-elevated)"
        stroke="var(--border)"
        strokeWidth="3"
      />
      <path
        fill="var(--primary)"
        fillRule="evenodd"
        d="M 216 159 L 203 175 L 198 190 L 199 211 L 205 225 L 210 231 L 210 563 L 201 577 L 198 588 L 199 608 L 209 628 L 222 639 L 230 643 L 242 646 L 254 646 L 263 644 L 281 634 L 291 622 L 298 603 L 298 589 L 296 580 L 292 571 L 286 563 L 286 490 L 350 489 L 383 491 L 413 497 L 430 503 L 460 520 L 482 538 L 545 599 L 547 609 L 552 621 L 565 636 L 573 641 L 584 645 L 602 646 L 614 643 L 629 634 L 639 622 L 643 614 L 646 602 L 645 584 L 638 568 L 627 556 L 621 552 L 609 547 L 599 546 L 530 479 L 566 463 L 597 441 L 609 429 L 624 409 L 633 392 L 639 376 L 643 360 L 646 336 L 645 307 L 642 290 L 631 258 L 624 245 L 607 222 L 587 203 L 563 187 L 545 178 L 525 171 L 489 163 L 472 161 L 283 161 L 266 151 L 254 148 L 242 148 L 233 150 Z M 286 237 L 465 236 L 492 240 L 519 249 L 540 262 L 556 279 L 564 293 L 570 315 L 570 340 L 564 361 L 552 379 L 533 395 L 509 406 L 494 410 L 460 414 L 287 414 Z"
      />
    </svg>
  );
}

export function Logo({ size = "md", showText = true, className = "" }: LogoProps) {
  const dims = sizeMap[size];

  return (
    <div className={`flex items-center gap-2.5 ${className}`}>
      <BrandMark size={dims.icon} />
      {showText && (
        <span
          className={`font-semibold tracking-[-0.03em] text-[var(--text)] ${dims.text}`}
        >
          Replore
        </span>
      )}
    </div>
  );
}
