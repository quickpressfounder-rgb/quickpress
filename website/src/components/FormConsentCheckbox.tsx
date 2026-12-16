import React from "react";

interface FormConsentCheckboxProps {
  id?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  hasError?: boolean;
  label?: string;
}

export function FormConsentCheckbox({
  id,
  checked,
  onChange,
  hasError = false,
  label = "I agree to the QuickPress Terms & Privacy Policy and give consent to be contacted regarding this request.",
}: FormConsentCheckboxProps) {
  return (
    <label
      htmlFor={id}
      className={`flex items-start gap-2.5 cursor-pointer select-none p-3.5 rounded-xl border transition-colors ${
        hasError && !checked
          ? "border-rose-400 bg-rose-50/70"
          : checked
          ? "border-[#05AC5F] bg-[#F4FBF7]"
          : "border-[#DDE5ED] bg-[#F9FAFC] hover:border-[#05AC5F]"
      }`}
    >
      <input
        id={id}
        type="checkbox"
        required
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="w-4 h-4 mt-0.5 rounded border-[#DDE5ED] accent-[#05AC5F] shrink-0 cursor-pointer"
      />
      <span className="text-xs font-semibold text-[#0C0C0C] leading-relaxed">
        {label} <span className="text-rose-600">*</span>
      </span>
    </label>
  );
}

