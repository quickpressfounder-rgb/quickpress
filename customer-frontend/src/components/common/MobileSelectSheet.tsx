import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Search, X } from "lucide-react";

export interface SelectOption {
  value: string;
  label: string;
  sublabel?: string;
}

export type SelectOptionInput = SelectOption | string;

function normalizeOptions(options: readonly SelectOptionInput[]): SelectOption[] {
  return options.map((opt) =>
    typeof opt === "string" ? { value: opt, label: opt } : opt
  );
}

let openSheetCount = 0;
let previousBodyOverflow = "";

function useLockBodyScroll(active: boolean) {
  useEffect(() => {
    if (!active || typeof document === "undefined") return;
    if (openSheetCount === 0) {
      previousBodyOverflow = document.body.style.overflow;
      document.body.style.overflow = "hidden";
    }
    openSheetCount += 1;
    return () => {
      openSheetCount = Math.max(0, openSheetCount - 1);
      if (openSheetCount === 0) {
        document.body.style.overflow = previousBodyOverflow;
      }
    };
  }, [active]);
}

export interface BottomSelectProps {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  options: readonly SelectOptionInput[];
  placeholder?: string;
  title?: string;
  searchPlaceholder?: string;
  searchable?: boolean;
  disabled?: boolean;
  ariaLabel?: string;
  className?: string;
  textClassName?: string;
  prefixIcon?: React.ReactNode;
}

export function BottomSelect({
  id,
  value,
  onChange,
  options,
  placeholder = "Select an option",
  title,
  searchPlaceholder = "Search...",
  searchable,
  disabled = false,
  ariaLabel,
  className,
  textClassName,
  prefixIcon,
}: BottomSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const activeItemRef = useRef<HTMLButtonElement | null>(null);

  const normalized = useMemo(() => normalizeOptions(options), [options]);
  const selectedOption = useMemo(
    () => normalized.find((opt) => opt.value === value),
    [normalized, value]
  );
  const shouldShowSearch = searchable ?? normalized.length >= 7;

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return normalized;
    return normalized.filter(
      (opt) =>
        opt.label.toLowerCase().includes(q) ||
        opt.value.toLowerCase().includes(q) ||
        (opt.sublabel ? opt.sublabel.toLowerCase().includes(q) : false)
    );
  }, [normalized, query]);

  useLockBodyScroll(open);

  useEffect(() => {
    if (!open || typeof window === "undefined") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    const onAndroidBack = (e: Event) => {
      e.preventDefault();
      setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("qp:android-back", onAndroidBack);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("qp:android-back", onAndroidBack);
    };
  }, [open]);

  useEffect(() => {
    if (!open) {
      setQuery("");
      return;
    }
    const timer = window.setTimeout(() => {
      activeItemRef.current?.scrollIntoView({ block: "center", behavior: "instant" });
    }, 30);
    return () => window.clearTimeout(timer);
  }, [open]);

  return (
    <>
      <button
        id={id}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel || title || placeholder}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => !disabled && setOpen(true)}
        className={
          className ||
          "w-full h-10 px-3 rounded-xl border border-[#DDE5ED] bg-white text-xs font-bold flex items-center justify-between gap-2 text-left cursor-pointer"
        }
      >
        <span className="flex items-center gap-2 min-w-0 flex-1">
          {prefixIcon ? <span className="shrink-0">{prefixIcon}</span> : null}
          <span
            className={`truncate ${
              selectedOption ? textClassName || "text-[#0C0C0C]" : "text-neutral-400"
            }`}
          >
            {selectedOption ? selectedOption.label : placeholder}
          </span>
        </span>
        <ChevronDown className="w-4 h-4 shrink-0 text-neutral-500" />
      </button>

      {open && typeof document !== "undefined"
        ? createPortal(
            <div
              className="fixed inset-0 z-[9999] flex items-end sm:items-center justify-center bg-black/45 p-0 sm:p-4"
              onClick={() => setOpen(false)}
              role="presentation"
            >
              <div
                className="w-full sm:max-w-md max-h-[82dvh] bg-white border border-[#DDE5ED] rounded-t-[24px] sm:rounded-[24px] shadow-2xl flex flex-col overflow-hidden"
                onClick={(e) => e.stopPropagation()}
                role="dialog"
                aria-modal="true"
                aria-label={title || placeholder}
              >
                <div className="pt-2.5 pb-1 flex justify-center sm:hidden shrink-0">
                  <div className="w-10 h-1 rounded-full bg-neutral-300" />
                </div>

                <div className="px-4 py-3 border-b border-[#DDE5ED] flex items-center justify-between gap-2 shrink-0 bg-white">
                  <h4 className="text-sm font-extrabold text-[#0C0C0C] truncate">
                    {title || placeholder}
                  </h4>
                  <button
                    type="button"
                    aria-label="Close"
                    onClick={() => setOpen(false)}
                    className="w-8 h-8 rounded-full bg-[#F9FAFC] border border-[#DDE5ED] flex items-center justify-center text-neutral-700 hover:bg-neutral-100 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {shouldShowSearch && (
                  <div className="px-4 py-2.5 border-b border-[#DDE5ED] bg-[#F9FAFC] shrink-0">
                    <div className="flex items-center gap-2 h-10 px-3 rounded-xl bg-white border border-[#DDE5ED] focus-within:border-[#05AC5F]">
                      <Search className="w-4 h-4 text-neutral-400 shrink-0" />
                      <input
                        type="text"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        placeholder={searchPlaceholder}
                        className="w-full min-w-0 bg-transparent text-sm font-semibold text-[#0C0C0C] placeholder:text-neutral-400 focus:outline-none"
                      />
                    </div>
                  </div>
                )}

                <div
                  className="flex-1 overflow-y-auto px-3 py-2 space-y-1 bg-white"
                  role="listbox"
                  style={{ paddingBottom: "max(1rem, calc(env(safe-area-inset-bottom, 0px) + 0.75rem))" }}
                >
                  {filteredOptions.map((opt) => {
                    const isSelected = opt.value === value;
                    return (
                      <button
                        key={`${opt.value}-${opt.label}`}
                        ref={isSelected ? activeItemRef : undefined}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        onClick={() => {
                          onChange(opt.value);
                          setOpen(false);
                        }}
                        className={`w-full min-h-[46px] px-3.5 py-2.5 rounded-xl flex items-center justify-between gap-3 text-left transition-all cursor-pointer ${
                          isSelected
                            ? "bg-emerald-50 border border-[#05AC5F]/40 text-[#048A4C]"
                            : "bg-white hover:bg-[#F9FAFC] border border-transparent text-[#0C0C0C]"
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <p
                            className={`text-sm leading-snug ${
                              isSelected ? "font-extrabold text-[#048A4C]" : "font-bold text-[#0C0C0C]"
                            }`}
                          >
                            {opt.label}
                          </p>
                          {opt.sublabel ? (
                            <p className="text-[11px] font-medium text-neutral-500 mt-0.5">
                              {opt.sublabel}
                            </p>
                          ) : null}
                        </div>
                        {isSelected && (
                          <span className="w-6 h-6 rounded-full bg-[#05AC5F] text-white flex items-center justify-center shrink-0">
                            <Check className="w-3.5 h-3.5 stroke-[3]" />
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>,
            document.body
          )
        : null}
    </>
  );
}

