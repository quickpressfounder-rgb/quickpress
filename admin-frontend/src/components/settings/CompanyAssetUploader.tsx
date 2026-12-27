import { useRef, useState } from "react";
import { Eye, FileText, Loader2, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";

import { uploadCompanyLegalAsset } from "@/api/settings";

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Could not read selected file"));
    reader.readAsDataURL(file);
  });
}

export function CompanyAssetUploader({
  label,
  hint,
  kind,
  value,
  issueDate,
  disabled = false,
  accept = "image/*,application/pdf",
  showImagePreview = false,
  onChangeUrl,
  onChangeIssueDate,
}: {
  label: string;
  hint: string;
  kind: string;
  value: string;
  issueDate?: string;
  disabled?: boolean;
  accept?: string;
  showImagePreview?: boolean;
  onChangeUrl: (nextUrl: string) => void;
  onChangeIssueDate?: (nextDate: string) => void;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);

  const handleFilePick = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 6 * 1024 * 1024) {
      toast.error("File must be under 6 MB");
      return;
    }
    setUploading(true);
    try {
      const dataUrl = await readFileAsDataUrl(file);
      const res = await uploadCompanyLegalAsset({ fileData: dataUrl, kind });
      if (res?.url) {
        onChangeUrl(res.url);
        toast.success(`${label} uploaded`);
      }
    } catch (err: any) {
      toast.error(err?.message || "Upload failed");
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  return (
    <div className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-3.5 space-y-2.5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-[#171717]">{label}</p>
          <p className="text-[11px] text-[#717680] mt-0.5">{hint}</p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {value ? (
            <a
              href={value}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 h-7 rounded-md border border-[#05ac5f]/30 bg-white px-2 text-[11px] font-semibold text-[#048a4c] hover:bg-emerald-50"
            >
              <Eye className="size-3" />
              <span>View</span>
            </a>
          ) : (
            <span className="rounded border border-[#e5e5e5] bg-white px-2 py-0.5 text-[10px] font-medium text-[#717680]">
              Missing
            </span>
          )}
          <input
            ref={inputRef}
            type="file"
            accept={accept}
            className="hidden"
            onChange={(e) => void handleFilePick(e.target.files?.[0])}
          />
          <button
            type="button"
            disabled={disabled || uploading}
            onClick={() => inputRef.current?.click()}
            className="inline-flex items-center gap-1 h-7 rounded-md border border-[#d5d7da] bg-white px-2.5 text-[11px] font-semibold text-[#171717] hover:bg-[#f5f5f5] cursor-pointer disabled:opacity-50"
          >
            {uploading ? (
              <Loader2 className="size-3 animate-spin" />
            ) : (
              <Upload className="size-3 text-[#286cf0]" />
            )}
            <span>{uploading ? "Uploading..." : "Upload"}</span>
          </button>
          {value && !disabled ? (
            <button
              type="button"
              onClick={() => onChangeUrl("")}
              title="Clear URL"
              className="inline-flex items-center justify-center size-7 rounded-md border border-[#d5d7da] bg-white text-[#eb4137] hover:bg-red-50 cursor-pointer"
            >
              <Trash2 className="size-3" />
            </button>
          ) : null}
        </div>
      </div>

      {showImagePreview && value ? (
        <div className="rounded-md border border-[#e5e5e5] bg-white p-2 flex items-center justify-center min-h-[56px]">
          {value.startsWith("data:application/pdf") || value.toLowerCase().endsWith(".pdf") ? (
            <div className="flex items-center gap-1.5 text-xs text-[#535862]">
              <FileText className="size-4 text-[#286cf0]" />
              <span>PDF Document Uploaded</span>
            </div>
          ) : (
            <img
              src={value}
              alt={label}
              className="max-h-14 w-auto object-contain"
            />
          )}
        </div>
      ) : null}

      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
        <input
          type="text"
          disabled={disabled}
          value={value}
          onChange={(e) => onChangeUrl(e.target.value)}
          placeholder="https://... or upload PNG/JPG/PDF"
          className={`${
            onChangeIssueDate ? "sm:col-span-8" : "sm:col-span-12"
          } h-8 rounded-md border border-[#d5d7da] bg-white px-2.5 text-[11px] font-mono text-[#171717] placeholder:text-[#717680] disabled:bg-[#f5f5f5]`}
        />
        {onChangeIssueDate ? (
          <input
            type="date"
            disabled={disabled}
            value={issueDate || ""}
            onChange={(e) => onChangeIssueDate(e.target.value)}
            title="Certificate issue / renewal date"
            className="sm:col-span-4 h-8 rounded-md border border-[#d5d7da] bg-white px-2 text-[11px] text-[#171717] disabled:bg-[#f5f5f5]"
          />
        ) : null}
      </div>
    </div>
  );
}

