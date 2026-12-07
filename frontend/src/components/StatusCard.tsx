import { motion } from 'motion/react';
import type { ReactNode } from 'react';
import { cn } from '../lib/utils';

type StatusTone = 'default' | 'danger' | 'accent';

type StatusCardProps = {
  isDarkMode: boolean;
  icon: ReactNode;
  title: string;
  description: string;
  details?: string[];
  actionLabel?: string;
  onAction?: () => void;
  tone?: StatusTone;
};

export default function StatusCard({
  isDarkMode,
  icon,
  title,
  description,
  details,
  actionLabel,
  onAction,
  tone = 'default',
}: StatusCardProps) {
  const containerClass =
    tone === 'danger'
      ? isDarkMode
        ? 'bg-[#2A1C1C]/75 border-red-400/25'
        : 'bg-red-50/85 border-red-300/40'
      : isDarkMode
        ? 'bg-[#1C1C1E]/85 border-white/8'
        : 'bg-white/85 border-black/6';

  const titleClass =
    tone === 'danger'
      ? isDarkMode
        ? 'text-red-200'
        : 'text-red-700'
      : isDarkMode
        ? 'text-gray-200'
        : 'text-gray-700';

  const descClass =
    tone === 'danger'
      ? isDarkMode
        ? 'text-red-200/85'
        : 'text-red-700/90'
      : isDarkMode
        ? 'text-gray-400'
        : 'text-gray-500';

  const buttonClass =
    tone === 'danger'
      ? isDarkMode
        ? 'bg-red-900/25 border-red-400/30 text-red-100 hover:bg-red-900/40'
        : 'bg-white border-red-300/60 text-red-700 hover:bg-red-100'
      : isDarkMode
        ? 'bg-[#2D1B4E]/30 border-[#D6BCFA]/20 text-[#D6BCFA] hover:bg-[#2D1B4E]/45'
        : 'bg-[#F4F0FF]/85 border-[#6B46C1]/18 text-[#6B46C1] hover:bg-[#E9DEFF]';

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className={cn('rounded-3xl border p-5 backdrop-blur-xl', containerClass)}
    >
      <div className="mb-2 flex items-center justify-center gap-2 text-center">
        {icon}
        <span className={cn('text-sm font-medium', titleClass)}>{title}</span>
      </div>
      <p className={cn('text-sm leading-relaxed text-center', descClass)}>{description}</p>
      {details && details.length > 0 ? (
        <ul className={cn('mt-3 mb-4 space-y-2 text-left text-sm leading-relaxed', descClass)}>
          {details.map((detail, index) => (
            <li key={`${detail}-${index}`} className="flex gap-2">
              <span className="mt-[2px]">•</span>
              <span>{detail}</span>
            </li>
          ))}
        </ul>
      ) : (
        <div className="mb-4" />
      )}
      {actionLabel && onAction && (
        <div className="flex justify-center">
          <button
            onClick={onAction}
            className={cn('px-4 py-2 rounded-lg text-sm font-medium border transition-colors', buttonClass)}
          >
            {actionLabel}
          </button>
        </div>
      )}
    </motion.div>
  );
}
