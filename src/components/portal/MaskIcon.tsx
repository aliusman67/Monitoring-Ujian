import { cn } from '@/lib/cn';

/**
 * Ikon SVG satu berkas yang diwarnai lewat CSS mask mengikuti `currentColor`
 * pemanggil — dipakai untuk item menu aktif/nonaktif agar warna sesuai
 * desain tanpa menduplikasi aset.
 */
export function MaskIcon({
  src,
  size = 20,
  className,
}: {
  src: string;
  size?: number;
  className?: string;
}) {
  return (
    <span
      aria-hidden
      className={cn('inline-block shrink-0', className)}
      style={{
        width: size,
        height: size,
        backgroundColor: 'currentColor',
        maskImage: `url(${src})`,
        maskSize: 'contain',
        maskRepeat: 'no-repeat',
        WebkitMaskImage: `url(${src})`,
        WebkitMaskSize: 'contain',
        WebkitMaskRepeat: 'no-repeat',
      }}
    />
  );
}
