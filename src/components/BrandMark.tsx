import { cn } from '@/lib/cn';

/** Lambang Quizkan: kotak hijau radius 10px dengan ikon toga putih (Figma 5:292). */
export function BrandMark({ size = 40, className }: { size?: number; className?: string }) {
  return (
    <span
      className={cn('flex shrink-0 items-center justify-center overflow-clip rounded-[10px] bg-primary', className)}
      style={{ width: size, height: size }}
    >
      <img
        src="/icons/graduation-cap.svg"
        alt=""
        width={Math.round(size * 0.65)}
        height={Math.round(size * 0.65)}
      />
    </span>
  );
}
