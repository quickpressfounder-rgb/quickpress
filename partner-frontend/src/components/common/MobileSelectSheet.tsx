import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Calendar, Check, ChevronDown, Search, X } from "lucide-react";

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

function useSheetDismissHandlers(open: boolean, onClose: () => void) {
  useEffect(() => {
    if (!open || typeof window === "undefined") return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
      }
    };

    const handleAndroidBack = (event: Event) => {
      event.preventDefault();
      onClose();
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("qp:android-back", handleAndroidBack);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("qp:android-back", handleAndroidBack);
    };
  }, [open, onClose]);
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
  emptyText?: string;
  disabled?: boolean;
  error?: boolean;
  ariaLabel?: string;
  className?: string;
  textClassName?: string;
  prefixIcon?: React.ReactNode;
  allowCustom?: boolean;
  customOptionLabel?: string;
  onSelectCustom?: () => void;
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
  emptyText = "No matching options found",
  disabled = false,
  error = false,
  ariaLabel,
  className,
  textClassName,
  prefixIcon,
  allowCustom = false,
  customOptionLabel = "Type custom value",
  onSelectCustom,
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
  useSheetDismissHandlers(open, () => setOpen(false));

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

  const handleOpen = () => {
    if (disabled) return;
    setOpen(true);
  };

  const triggerClasses =
    className ||
    `w-full h-11 px-3 bg-white border rounded-xl text-xs font-bold flex items-center justify-between gap-2 text-left transition-all cursor-pointer ${
      error
        ? "border-red-500 ring-2 ring-red-400/20 bg-red-50/10"
        : "border-neutral-200 hover:border-neutral-300 focus:border-[#05AC5F]"
    } ${disabled ? "opacity-55 cursor-not-allowed bg-neutral-100" : ""}`;

  return (
    <>
      <button
        id={id}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel || title || placeholder}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={handleOpen}
        className={triggerClasses}
      >
        <span className="flex items-center gap-2 min-w-0 flex-1">
          {prefixIcon ? <span className="shrink-0">{prefixIcon}</span> : null}
          <span
            className={`truncate ${
              selectedOption
                ? textClassName || "text-[#0C0C0C]"
                : "text-neutral-400 font-semibold"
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
                  <div className="min-w-0">
                    <h4 className="text-sm font-extrabold text-[#0C0C0C] truncate">
                      {title || placeholder}
                    </h4>
                  </div>
                  <button
                    type="button"
                    aria-label="Close"
                    onClick={() => setOpen(false)}
                    className="w-8 h-8 rounded-full bg-[#F9FAFC] border border-[#DDE5ED] flex items-center justify-center text-neutral-700 hover:bg-neutral-100 active:scale-95 transition shrink-0 cursor-pointer"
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
                      {query && (
                        <button
                          type="button"
                          onClick={() => setQuery("")}
                          className="p-1 text-neutral-400 hover:text-neutral-700 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                )}

                <div
                  className="flex-1 overflow-y-auto px-3 py-2 space-y-1 bg-white"
                  role="listbox"
                  style={{ paddingBottom: "max(1rem, calc(env(safe-area-inset-bottom, 0px) + 0.75rem))" }}
                >
                  {filteredOptions.length === 0 ? (
                    <div className="py-8 px-4 text-center space-y-2">
                      <p className="text-xs font-bold text-neutral-500">{emptyText}</p>
                      {allowCustom && onSelectCustom && (
                        <button
                          type="button"
                          onClick={() => {
                            setOpen(false);
                            onSelectCustom();
                          }}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#05AC5F] text-white text-xs font-extrabold cursor-pointer"
                        >
                          <span>{customOptionLabel}</span>
                        </button>
                      )}
                    </div>
                  ) : (
                    <>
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
                            className={`w-full min-h-[46px] px-3.5 py-2.5 rounded-xl flex items-center justify-between gap-3 text-left transition-all cursor-pointer active:scale-[0.99] ${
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
                      {allowCustom && onSelectCustom && (
                        <button
                          type="button"
                          onClick={() => {
                            setOpen(false);
                            onSelectCustom();
                          }}
                          className="w-full min-h-[44px] mt-1 px-3.5 py-2.5 rounded-xl border border-dashed border-neutral-300 bg-[#F9FAFC] hover:bg-neutral-100 text-xs font-extrabold text-[#048A4C] text-center cursor-pointer"
                        >
                          {customOptionLabel}
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
            </div>,
            document.body
          )
        : null}
    </>
  );
}

const DEFAULT_MONTHS = [
  { num: "01", name: "Jan" },
  { num: "02", name: "Feb" },
  { num: "03", name: "Mar" },
  { num: "04", name: "Apr" },
  { num: "05", name: "May" },
  { num: "06", name: "Jun" },
  { num: "07", name: "Jul" },
  { num: "08", name: "Aug" },
  { num: "09", name: "Sep" },
  { num: "10", name: "Oct" },
  { num: "11", name: "Nov" },
  { num: "12", name: "Dec" },
];

function getDaysInMonth(month: string, year: string): number {
  const m = Number(month);
  const y = Number(year);
  if (!m) return 31;
  if (m === 2) {
    if (!y) return 29;
    const isLeap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
    return isLeap ? 29 : 28;
  }
  if ([4, 6, 9, 11].includes(m)) return 30;
  return 31;
}

export interface SegmentedDateSelectorProps {
  value: string;
  onChange: (nextIsoDate: string) => void;
  minYear?: number;
  maxYear?: number;
  yearOrder?: "desc" | "asc";
  title?: string;
  dayLabel?: string;
  monthLabel?: string;
  yearLabel?: string;
  ddPlaceholder?: string;
  mmPlaceholder?: string;
  yyyyPlaceholder?: string;
  clearLabel?: string;
  doneLabel?: string;
  monthNames?: readonly string[];
  error?: boolean;
  compactSingleTrigger?: boolean;
  singleTriggerPlaceholder?: string;
  triggerClassName?: string;
}

export function SegmentedDateSelector({
  value,
  onChange,
  minYear = 1952,
  maxYear = 2007,
  yearOrder,
  title = "Select Date",
  dayLabel = "Day",
  monthLabel = "Month",
  yearLabel = "Year",
  ddPlaceholder = "DD",
  mmPlaceholder = "MM",
  yyyyPlaceholder = "YYYY",
  clearLabel = "Clear",
  doneLabel = "Done",
  monthNames,
  error = false,
  compactSingleTrigger = false,
  singleTriggerPlaceholder = "Select date (DD/MM/YYYY)",
  triggerClassName,
}: SegmentedDateSelectorProps) {
  const [open, setOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<"day" | "month" | "year">("day");

  const parsed = useMemo(() => {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec((value || "").trim());
    if (!match) return { y: "", m: "", d: "" };
    return { y: match[1] || "", m: match[2] || "", d: match[3] || "" };
  }, [value]);

  const [draftYear, setDraftYear] = useState(parsed.y);
  const [draftMonth, setDraftMonth] = useState(parsed.m);
  const [draftDay, setDraftDay] = useState(parsed.d);

  useEffect(() => {
    if (parsed.y && parsed.m && parsed.d) {
      setDraftYear(parsed.y);
      setDraftMonth(parsed.m);
      setDraftDay(parsed.d);
    } else if (!value) {
      setDraftYear((prevY) => (prevY && draftMonth && draftDay ? "" : prevY));
      setDraftMonth((prevM) => (draftYear && prevM && draftDay ? "" : prevM));
      setDraftDay((prevD) => (draftYear && draftMonth && prevD ? "" : prevD));
    }
  }, [parsed.y, parsed.m, parsed.d, value]);

  useLockBodyScroll(open);
  useSheetDismissHandlers(open, () => setOpen(false));

  const resolvedYearOrder = yearOrder || (minYear >= 2020 ? "asc" : "desc");

  const years = useMemo(() => {
    const list: string[] = [];
    if (resolvedYearOrder === "asc") {
      for (let y = minYear; y <= maxYear; y++) list.push(String(y));
    } else {
      for (let y = maxYear; y >= minYear; y--) list.push(String(y));
    }
    return list;
  }, [minYear, maxYear, resolvedYearOrder]);

  const months = useMemo(() => {
    return DEFAULT_MONTHS.map((m, idx) => ({
      num: m.num,
      name: monthNames?.[idx] || m.name,
    }));
  }, [monthNames]);

  const maxValidDay = useMemo(
    () => getDaysInMonth(draftMonth, draftYear),
    [draftMonth, draftYear]
  );

  const commitIfComplete = (nextY: string, nextM: string, nextD: string) => {
    if (nextY && nextM && nextD) {
      const cap = getDaysInMonth(nextM, nextY);
      const clampedDay = String(Math.min(Number(nextD), cap)).padStart(2, "0");
      setDraftDay(clampedDay);
      onChange(`${nextY}-${nextM}-${clampedDay}`);
      return true;
    }
    return false;
  };

  const openAtTab = (tab: "day" | "month" | "year") => {
    setActiveTab(tab);
    setOpen(true);
  };

  const handleSelectDay = (dayStr: string) => {
    setDraftDay(dayStr);
    if (commitIfComplete(draftYear, draftMonth, dayStr)) {
      setOpen(false);
    } else if (!draftMonth) {
      setActiveTab("month");
    } else if (!draftYear) {
      setActiveTab("year");
    }
  };

  const handleSelectMonth = (monthStr: string) => {
    setDraftMonth(monthStr);
    const cap = getDaysInMonth(monthStr, draftYear);
    const adjustedDay =
      draftDay && Number(draftDay) > cap ? String(cap).padStart(2, "0") : draftDay;
    if (adjustedDay !== draftDay) setDraftDay(adjustedDay);

    if (commitIfComplete(draftYear, monthStr, adjustedDay)) {
      setOpen(false);
    } else if (!draftYear) {
      setActiveTab("year");
    } else if (!adjustedDay) {
      setActiveTab("day");
    }
  };

  const handleSelectYear = (yearStr: string) => {
    setDraftYear(yearStr);
    const cap = getDaysInMonth(draftMonth, yearStr);
    const adjustedDay =
      draftDay && Number(draftDay) > cap ? String(cap).padStart(2, "0") : draftDay;
    if (adjustedDay !== draftDay) setDraftDay(adjustedDay);

    if (commitIfComplete(yearStr, draftMonth, adjustedDay)) {
      setOpen(false);
    } else if (!draftMonth) {
      setActiveTab("month");
    } else if (!adjustedDay) {
      setActiveTab("day");
    }
  };

  const selectedMonthName = months.find((m) => m.num === draftMonth)?.name;
  const formattedPreview =
    draftDay && draftMonth && draftYear
      ? `${draftDay} ${selectedMonthName || draftMonth} ${draftYear}`
      : [draftDay || ddPlaceholder, selectedMonthName || mmPlaceholder, draftYear || yyyyPlaceholder].join(" / ");

  const boxBaseClass = `w-full h-11 rounded-xl border px-2.5 pt-4 pb-1 flex items-center justify-between text-left transition-all cursor-pointer relative ${
    error
      ? "border-red-500 ring-2 ring-red-400/20 bg-red-50/10"
      : "border-neutral-200 bg-neutral-50/70 hover:bg-neutral-50 hover:border-neutral-300 focus:border-[#05AC5F] focus:bg-white"
  }`;

  return (
    <>
      {compactSingleTrigger ? (
        <button
          type="button"
          onClick={() => openAtTab(draftYear ? "day" : "year")}
          className={
            triggerClassName ||
            `w-full h-10.5 px-3 rounded-xl border flex items-center justify-between gap-2 text-left transition-all cursor-pointer ${
              error
                ? "border-red-500 ring-2 ring-red-400/20 bg-red-50/10"
                : "border-zinc-200 bg-[#F6F7F9] hover:border-zinc-300 focus:border-[#05AC5F] focus:bg-white"
            }`
          }
        >
          <span className="flex items-center gap-2 min-w-0">
            <Calendar className="w-4 h-4 text-zinc-500 shrink-0" />
            <span
              className={`text-xs font-bold truncate ${
                draftDay && draftMonth && draftYear ? "text-[#0C0C0C]" : "text-zinc-400"
              }`}
            >
              {draftDay && draftMonth && draftYear
                ? formattedPreview
                : singleTriggerPlaceholder}
            </span>
          </span>
          <ChevronDown className="w-4 h-4 text-zinc-500 shrink-0" />
        </button>
      ) : (
        <div className="grid grid-cols-3 gap-2">
          <button type="button" onClick={() => openAtTab("day")} className={boxBaseClass}>
            <span className="pointer-events-none absolute left-2.5 top-1.5 text-[9px] font-bold text-neutral-400 uppercase tracking-wider">
              {dayLabel}
            </span>
            <span
              className={`text-xs font-bold truncate ${
                draftDay ? "text-[#0C0C0C]" : "text-neutral-400"
              }`}
            >
              {draftDay || ddPlaceholder}
            </span>
            <ChevronDown className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
          </button>

          <button type="button" onClick={() => openAtTab("month")} className={boxBaseClass}>
            <span className="pointer-events-none absolute left-2.5 top-1.5 text-[9px] font-bold text-neutral-400 uppercase tracking-wider">
              {monthLabel}
            </span>
            <span
              className={`text-xs font-bold truncate ${
                draftMonth ? "text-[#0C0C0C]" : "text-neutral-400"
              }`}
            >
              {draftMonth ? `${draftMonth} - ${selectedMonthName}` : mmPlaceholder}
            </span>
            <ChevronDown className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
          </button>

          <button type="button" onClick={() => openAtTab("year")} className={boxBaseClass}>
            <span className="pointer-events-none absolute left-2.5 top-1.5 text-[9px] font-bold text-neutral-400 uppercase tracking-wider">
              {yearLabel}
            </span>
            <span
              className={`text-xs font-bold truncate ${
                draftYear ? "text-[#0C0C0C]" : "text-neutral-400"
              }`}
            >
              {draftYear || yyyyPlaceholder}
            </span>
            <ChevronDown className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
          </button>
        </div>
      )}

      {open && typeof document !== "undefined"
        ? createPortal(
            <div
              className="fixed inset-0 z-[9999] flex items-end sm:items-center justify-center bg-black/45 p-0 sm:p-4"
              onClick={() => setOpen(false)}
              role="presentation"
            >
              <div
                className="w-full sm:max-w-md max-h-[84dvh] bg-white border border-[#DDE5ED] rounded-t-[24px] sm:rounded-[24px] shadow-2xl flex flex-col overflow-hidden"
                onClick={(e) => e.stopPropagation()}
                role="dialog"
                aria-modal="true"
                aria-label={title}
              >
                <div className="pt-2.5 pb-1 flex justify-center sm:hidden shrink-0">
                  <div className="w-10 h-1 rounded-full bg-neutral-300" />
                </div>

                <div className="px-4 py-3 border-b border-[#DDE5ED] flex items-center justify-between gap-2 shrink-0">
                  <div>
                    <h4 className="text-sm font-extrabold text-[#0C0C0C]">{title}</h4>
                    <p className="text-[11px] font-bold text-[#048A4C] mt-0.5">
                      {formattedPreview}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {(draftDay || draftMonth || draftYear) && (
                      <button
                        type="button"
                        onClick={() => {
                          setDraftDay("");
                          setDraftMonth("");
                          setDraftYear("");
                          onChange("");
                        }}
                        className="px-2.5 py-1.5 rounded-lg border border-[#DDE5ED] bg-[#F9FAFC] text-[11px] font-bold text-neutral-600 hover:bg-neutral-100 cursor-pointer"
                      >
                        {clearLabel}
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label="Close"
                      onClick={() => setOpen(false)}
                      className="w-8 h-8 rounded-full bg-[#F9FAFC] border border-[#DDE5ED] flex items-center justify-center text-neutral-700 hover:bg-neutral-100 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="px-4 py-2.5 border-b border-[#DDE5ED] bg-[#F9FAFC] grid grid-cols-3 gap-2 shrink-0">
                  {(
                    [
                      { id: "day", label: dayLabel, val: draftDay || ddPlaceholder },
                      { id: "month", label: monthLabel, val: selectedMonthName || mmPlaceholder },
                      { id: "year", label: yearLabel, val: draftYear || yyyyPlaceholder },
                    ] as const
                  ).map((seg) => {
                    const isActive = activeTab === seg.id;
                    return (
                      <button
                        key={seg.id}
                        type="button"
                        onClick={() => setActiveTab(seg.id)}
                        className={`py-2 px-2 rounded-xl border text-center transition-all cursor-pointer ${
                          isActive
                            ? "bg-[#0C0C0C] border-[#0C0C0C] text-white"
                            : "bg-white border-[#DDE5ED] text-[#0C0C0C] hover:bg-neutral-50"
                        }`}
                      >
                        <span
                          className={`block text-[9px] font-bold uppercase tracking-wider ${
                            isActive ? "text-neutral-300" : "text-neutral-400"
                          }`}
                        >
                          {seg.label}
                        </span>
                        <span className="block text-xs font-extrabold mt-0.5 truncate">
                          {seg.val}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div
                  className="flex-1 overflow-y-auto p-4 bg-white"
                  style={{ paddingBottom: "max(1rem, calc(env(safe-area-inset-bottom, 0px) + 0.75rem))" }}
                >
                  {activeTab === "day" && (
                    <div className="grid grid-cols-7 gap-2">
                      {Array.from({ length: 31 }, (_, i) => {
                        const dStr = String(i + 1).padStart(2, "0");
                        const disabledDay = i + 1 > maxValidDay;
                        const isSelected = draftDay === dStr;
                        return (
                          <button
                            key={dStr}
                            type="button"
                            disabled={disabledDay}
                            onClick={() => handleSelectDay(dStr)}
                            className={`h-11 rounded-xl border text-xs font-extrabold transition-all cursor-pointer active:scale-95 ${
                              isSelected
                                ? "bg-[#05AC5F] border-[#05AC5F] text-white shadow-xs"
                                : disabledDay
                                ? "bg-neutral-100 border-neutral-100 text-neutral-300 cursor-not-allowed"
                                : "bg-[#F9FAFC] border-[#DDE5ED] text-[#0C0C0C] hover:border-[#05AC5F]"
                            }`}
                          >
                            {dStr}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {activeTab === "month" && (
                    <div className="grid grid-cols-3 gap-2.5">
                      {months.map((m) => {
                        const isSelected = draftMonth === m.num;
                        return (
                          <button
                            key={m.num}
                            type="button"
                            onClick={() => handleSelectMonth(m.num)}
                            className={`py-3 px-2 rounded-xl border text-center transition-all cursor-pointer active:scale-95 ${
                              isSelected
                                ? "bg-[#05AC5F] border-[#05AC5F] text-white shadow-xs"
                                : "bg-[#F9FAFC] border-[#DDE5ED] text-[#0C0C0C] hover:border-[#05AC5F]"
                            }`}
                          >
                            <span
                              className={`block text-[10px] font-bold ${
                                isSelected ? "text-emerald-100" : "text-neutral-400"
                              }`}
                            >
                              {m.num}
                            </span>
                            <span className="block text-sm font-extrabold mt-0.5">{m.name}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {activeTab === "year" && (
                    <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                      {years.map((y) => {
                        const isSelected = draftYear === y;
                        return (
                          <button
                            key={y}
                            type="button"
                            onClick={() => handleSelectYear(y)}
                            className={`h-11 rounded-xl border text-xs font-extrabold tabular-nums transition-all cursor-pointer active:scale-95 ${
                              isSelected
                                ? "bg-[#05AC5F] border-[#05AC5F] text-white shadow-xs"
                                : "bg-[#F9FAFC] border-[#DDE5ED] text-[#0C0C0C] hover:border-[#05AC5F]"
                            }`}
                          >
                            {y}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {draftDay && draftMonth && draftYear && (
                  <div className="px-4 py-3 border-t border-[#DDE5ED] bg-[#F9FAFC] shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        commitIfComplete(draftYear, draftMonth, draftDay);
                        setOpen(false);
                      }}
                      className="w-full h-11 rounded-xl bg-[#05AC5F] hover:bg-[#048A4C] text-white text-xs font-extrabold cursor-pointer transition"
                    >
                      {doneLabel} ({formattedPreview})
                    </button>
                  </div>
                )}
              </div>
            </div>,
            document.body
          )
        : null}
    </>
  );
}

