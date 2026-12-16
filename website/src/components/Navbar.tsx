import React from "react";
import logoLight from "@/assets/quickpress-logo.png";
import { PageType, ModalType } from "@/types";

export function Logo({
  size = "md",
  onClick,
}: {
  size?: "sm" | "md" | "lg";
  dark?: boolean;
  onClick?: () => void;
}) {
  const pixelHeight = size === "sm" ? 28 : size === "lg" ? 38 : 32;

  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center select-none group focus:outline-none cursor-pointer text-left shrink-0"
      aria-label="QuickPress Homepage"
    >
      <img
        src={logoLight}
        alt="QuickPress"
        style={{
          height: `${pixelHeight}px`,
          maxHeight: `${pixelHeight}px`,
          width: "auto",
          maxWidth: size === "sm" ? "136px" : size === "lg" ? "190px" : "165px",
        }}
        className="w-auto object-contain"
      />
    </button>
  );
}

export function Navbar(_props: {
  currentPage: PageType;
  onNavigate: (page: PageType) => void;
  onOpenModal: (type: ModalType) => void;
}) {
  // Top header removed cleanly across standalone pages per design specification
  return null;
}
