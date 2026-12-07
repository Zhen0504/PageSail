import React from 'react';
import { cn } from '../lib/utils';

interface NavChipProps {
  key?: string | number;
  tag: string;
  isActive: boolean;
  isDarkMode: boolean;
  onClick: () => void;
}

export default function NavChip({ tag, isActive, isDarkMode, onClick }: NavChipProps) {
  return (
    <button
      onClick={onClick}
      className={cn(
        "shrink-0 whitespace-nowrap px-5 py-2 rounded-full text-sm font-medium transition-colors duration-700",
        isActive
          ? isDarkMode
            ? "bg-gray-100 text-gray-900"
            : "bg-gray-900 text-white"
          : isDarkMode
            ? "bg-[#1C1C1E] text-gray-300 border border-gray-800 hover:bg-gray-800"
            : "bg-white text-gray-600 shadow-[0_2px_8px_rgba(0,0,0,0.04)] border border-gray-100/50 hover:bg-gray-50"
      )}
    >
      {tag}
    </button>
  );
}
