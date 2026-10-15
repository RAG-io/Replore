import Image from "next/image";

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

export function Logo({ size = "md", showText = true, className = "" }: LogoProps) {
  const dims = sizeMap[size];

  return (
    <div className={`flex items-center gap-2.5 ${className}`}>
      <Image
        src="/favicon.png"
        alt="Replore"
        width={dims.icon * 2}
        height={dims.icon * 2}
        style={{ width: `${dims.icon}px`, height: `${dims.icon}px` }}
        className="rounded-lg object-contain shadow-sm"
        priority
        unoptimized
      />
      {showText && (
        <span
          className={`font-bold tracking-tight ${dims.text}`}
          style={{ color: "var(--color-text-primary)" }}
        >
          Replore
        </span>
      )}
    </div>
  );
}
