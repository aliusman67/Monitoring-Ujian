import { cn } from '@/lib/cn';

/**
 * Ikon SVG hasil slicing Figma — berkas diunduh ke /public/icons (kebab-case).
 * Lebar/tinggi root SVG diikuti sesuai ukuran di desain.
 */
export function Icon({
  name,
  size = 18,
  className,
  alt = '',
}: {
  name: string;
  size?: number;
  className?: string;
  alt?: string;
}) {
  return (
    <img
      src={`/icons/${name}.svg`}
      alt={alt}
      width={size}
      height={size}
      className={cn('shrink-0', className)}
    />
  );
}
