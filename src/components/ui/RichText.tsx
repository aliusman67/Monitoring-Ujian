import { Fragment } from 'react';
import { parseRichText, type Inline } from '@/lib/richtext';
import { cn } from '@/lib/cn';

/**
 * Render isi soal ber-markup (lihat src/lib/richtext.ts) menjadi elemen React.
 * Tidak ada dangerouslySetInnerHTML — semua teks keluar sebagai child, jadi
 * markup liar apa pun tampil apa adanya dan tak bisa mengeksekusi apapun.
 */

function renderInline(nodes: Inline[], keyPrefix: string) {
  return nodes.map((node, index) => {
    const key = `${keyPrefix}-${index}`;
    switch (node.t) {
      case 'text':
        return <Fragment key={key}>{node.v}</Fragment>;
      case 'b':
        return (
          <strong key={key} className="font-bold">
            {renderInline(node.v, key)}
          </strong>
        );
      case 'i':
        return <em key={key}>{renderInline(node.v, key)}</em>;
      case 'u':
        return <u key={key}>{renderInline(node.v, key)}</u>;
      case 'mono':
        return (
          <code key={key} className="rounded bg-surface-soft px-1 py-0.5 font-serif text-[0.95em] italic">
            {node.v}
          </code>
        );
      case 'a':
        return (
          <a
            key={key}
            href={node.href}
            target="_blank"
            rel="noopener noreferrer nofollow"
            className="text-primary underline underline-offset-2"
          >
            {renderInline(node.v, key)}
          </a>
        );
      default:
        return null;
    }
  });
}

export function RichText({ text, className }: { text: string; className?: string }) {
  const blocks = parseRichText(text ?? '');
  return (
    <div className={cn('whitespace-pre-wrap break-words text-sm leading-relaxed text-ink', className)}>
      {blocks.map((block, index) =>
        block.t === 'ul' ? (
          <ul key={index} className="my-1 list-disc pl-6">
            {block.items.map((item, itemIndex) => (
              <li key={itemIndex}>{renderInline(item, `${index}-${itemIndex}`)}</li>
            ))}
          </ul>
        ) : (
          <Fragment key={index}>{renderInline(block.v, String(index))}</Fragment>
        ),
      )}
    </div>
  );
}
