"use client";

import { Eye } from "lucide-react";

interface ReadOnlyBannerProps {
  featureLabel?: string;
}

export function ReadOnlyBanner({ featureLabel }: ReadOnlyBannerProps) {
  return (
    <div className="flex items-start sm:items-center gap-2.5 p-3 sm:px-4 rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300 text-xs">
      <Eye className="h-4 w-4 shrink-0 mt-0.5 sm:mt-0 text-amber-600 dark:text-amber-400" />
      <p className="leading-relaxed">
        <strong>View-Only Access:</strong>{" "}
        {featureLabel
          ? `আপনার এই প্রোফাইলে শুধু ${featureLabel} দেখার অনুমতি আছে — কোনো পরিবর্তন বা আপডেট করা যাবে না।`
          : "আপনার এই প্রোফাইলে শুধু দেখার অনুমতি (Read Only) আছে — কোনো পরিবর্তন বা আপডেট করা যাবে না।"}
      </p>
    </div>
  );
}
