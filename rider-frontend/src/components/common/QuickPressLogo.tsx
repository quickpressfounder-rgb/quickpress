import React from "react";

interface QuickPressLogoProps {
  size?: "sm" | "md" | "lg" | "xl";
  showSubtitle?: boolean;
  subtitleText?: string;
  className?: string;
}

export const QuickPressLogo: React.FC<QuickPressLogoProps> = ({
  size = "md",
  showSubtitle = true,
  subtitleText = "DELIVERY PARTNER",
  className = "",
}) => {
  const imageHeights = {
    sm: "h-7",
    md: "h-9",
    lg: "h-12",
    xl: "h-14",
  };

  const subtitleSizes = {
    sm: "text-[9px] tracking-widest mt-1",
    md: "text-[11px] tracking-widest mt-1",
    lg: "text-xs tracking-widest mt-1.5",
    xl: "text-sm tracking-widest mt-2",
  };

  return (
    <div className={`flex flex-col items-center select-none ${className}`}>
      {/* Official CAPTAIN Badge Logo */}
      <img
        src="/quickpress-captain-hd-logo.png"
        alt="QuickPress Captain"
        className={`${imageHeights[size]} w-auto object-contain pointer-events-none bg-transparent`}
      />

      {/* Subtitle Badge */}
      {showSubtitle && (
        <span
          className={`font-black uppercase text-neutral-600 text-center ${subtitleSizes[size]}`}
        >
          {subtitleText}
        </span>
      )}
    </div>
  );
};
