import React from "react";
import { Award, Landmark, Shield, Zap } from "lucide-react";
import type { RiderStoryItem } from "../../api/rider/promotions-api";

interface CaptainStoryStripProps {
  stories: RiderStoryItem[];
  onSelectStory: (index: number) => void;
  sizeClassName?: string;
}

const STORY_RING_GRADIENTS = [
  "bg-gradient-to-tr from-amber-500 via-rose-500 to-red-600",
  "bg-gradient-to-tr from-yellow-400 via-amber-500 to-orange-500",
  "bg-gradient-to-tr from-blue-700 via-indigo-600 to-purple-600",
  "bg-gradient-to-tr from-blue-400 via-indigo-500 to-violet-600",
  "bg-gradient-to-tr from-violet-400 via-purple-500 to-indigo-600",
];

function renderStoryAvatar(story: RiderStoryItem, index: number) {
  if (story.imageUrl) {
    return <img src={story.imageUrl} alt={story.title} className="size-full object-cover" />;
  }

  if (index === 0 || story.id === "story_follow") {
    return (
      <div className="size-full bg-amber-50 flex items-center justify-center text-amber-700">
        <Shield className="size-6 stroke-[2]" />
      </div>
    );
  }

  if (index === 1 || story.id === "story_transfer") {
    return (
      <div className="size-full bg-emerald-50 flex items-center justify-center text-emerald-700">
        <Landmark className="size-6 stroke-[2]" />
      </div>
    );
  }

  if (index === 2 || story.id === "story_earn2000") {
    return (
      <div className="size-full bg-blue-700 flex flex-col items-center justify-center text-white leading-none">
        <span className="text-[8px] font-bold tracking-wider opacity-90">REFER</span>
        <span className="text-[11px] font-extrabold mt-0.5 tabular-nums">₹2000</span>
      </div>
    );
  }

  if (index === 3 || story.id === "story_autoboost") {
    return (
      <div className="size-full bg-indigo-50 flex items-center justify-center text-indigo-700">
        <Zap className="size-6 stroke-[2]" />
      </div>
    );
  }

  return (
    <div className="size-full bg-purple-50 flex items-center justify-center text-purple-700">
      <Award className="size-6 stroke-[2]" />
    </div>
  );
}

/**
 * Shared horizontal story highlight strip used in both offline and online Captain home sheets.
 */
export const CaptainStoryStrip: React.FC<CaptainStoryStripProps> = ({
  stories,
  onSelectStory,
  sizeClassName = "size-[60px]",
}) => {
  return (
    <div className="flex items-start gap-3.5 overflow-x-auto no-scrollbar px-4 pt-1 pb-1">
      {stories.map((story, sIdx) => {
        const ringGradient =
          STORY_RING_GRADIENTS[sIdx] || STORY_RING_GRADIENTS[STORY_RING_GRADIENTS.length - 1];
        return (
          <button
            key={story.id || sIdx}
            type="button"
            onClick={() => onSelectStory(sIdx)}
            aria-label={story.title}
            className="flex flex-col items-center shrink-0 group cursor-pointer active:scale-95 transition-transform"
          >
            <div className={`relative ${sizeClassName} rounded-full p-[2px] ${ringGradient} shadow-2xs`}>
              <div className="size-full rounded-full bg-white p-[2px] flex items-center justify-center overflow-hidden">
                <div className="size-full rounded-full overflow-hidden flex items-center justify-center">
                  {renderStoryAvatar(story, sIdx)}
                </div>
              </div>
            </div>
          </button>
        );
      })}
    </div>
  );
};

