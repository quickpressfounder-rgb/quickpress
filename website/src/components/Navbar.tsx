import React from "react";
import { PageType, ModalType } from "@/types";

export function Logo({
  size = "md",
  onClick,
}: {
  size?: "sm" | "md" | "lg";
  dark?: boolean;
  onClick?: () => void;
}) {
  const sizeClass =
    size === "sm"
      ? "text-lg sm:text-xl"
      : size === "lg"
      ? "text-2xl sm:text-3xl"
      : "text-xl sm:text-2xl";

  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex items-center font-bold tracking-tight select-none focus:outline-none cursor-pointer text-left shrink-0 ${sizeClass}`}
      aria-label="QuickPress Homepage"
    >
      <span className="text-[#0C0C0C]">Quick</span>
      <span className="text-[#05AC5F]">Press</span>
    </button>
  );
}

export function Navbar(_props: {
  currentPage: PageType;
  onNavigate: (page: PageType) => void;
  onOpenModal: (type: ModalType) => void;
}) {
  // Top header removed cleanly across all website pages per user request
  return null;
}
