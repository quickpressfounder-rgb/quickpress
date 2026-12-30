import React from "react";
import { PageType, ModalType } from "@/types";
import { Logo } from "@/components/Navbar";

interface NotFoundPageProps {
  onNavigate: (page: PageType) => void;
  onOpenModal: (modal: ModalType) => void;
}

export const NotFoundPage: React.FC<NotFoundPageProps> = ({
  onNavigate,
  onOpenModal,
}) => {
  return (
    <div className="min-h-[82vh] bg-[#F9FAFC] text-[#0C0C0C] flex flex-col">
      <section className="flex-grow flex items-center justify-center px-4 py-16">
        <div className="w-full max-w-lg rounded-2xl border border-[#DDE5ED] bg-white p-8 sm:p-10 text-center shadow-sm">
          <div className="mb-5 flex justify-center">
            <Logo size="md" onClick={() => onNavigate("home")} />
          </div>

          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#0C0C0C]">
            We couldn't find this page
          </h1>
          <p className="mt-3 text-sm sm:text-base leading-relaxed text-[#4A5568]">
            The page link you opened may be outdated or typed incorrectly. You can return to the QuickPress homepage, book a 15-minute pickup, or reach our support team.
          </p>

          <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate("home")}
              className="rounded-xl bg-[#05AC5F] px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#048A4C] cursor-pointer"
            >
              Go to Homepage
            </button>
            <button
              type="button"
              onClick={() => onOpenModal("booking")}
              className="rounded-xl border border-[#DDE5ED] bg-white px-6 py-3 text-sm font-semibold text-[#0C0C0C] transition-colors hover:bg-[#F9FAFC] cursor-pointer"
            >
              Book Pickup
            </button>
          </div>

          <div className="mt-7 border-t border-[#EDF2F7] pt-5 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs font-medium text-[#64748B]">
            <button
              type="button"
              onClick={() => onNavigate("b2b-partner")}
              className="hover:text-[#048A4C] cursor-pointer"
            >
              B2B Laundry
            </button>
            <button
              type="button"
              onClick={() => onNavigate("blog")}
              className="hover:text-[#048A4C] cursor-pointer"
            >
              Stories
            </button>
            <button
              type="button"
              onClick={() => onNavigate("careers")}
              className="hover:text-[#048A4C] cursor-pointer"
            >
              Careers
            </button>
            <button
              type="button"
              onClick={() => onNavigate("contact")}
              className="hover:text-[#048A4C] cursor-pointer"
            >
              Support
            </button>
          </div>
        </div>
      </section>
    </div>
  );
};
