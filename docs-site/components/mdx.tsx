import defaultMdxComponents from 'fumadocs-ui/mdx';
import { Step } from 'fumadocs-ui/components/steps';
import type { MDXComponents } from 'mdx/types';
import { Children, cloneElement, isValidElement, type ComponentProps, type ReactElement, type ReactNode } from 'react';
import { CompareCharts } from './compare-chart';

type WithChildren = { children?: ReactNode };

function textOf(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (isValidElement<WithChildren>(node)) return textOf(node.props.children);
  return '';
}

function elements(node: ReactNode) {
  return Children.toArray(node).filter((c): c is ReactElement<WithChildren> => isValidElement<WithChildren>(c));
}

/**
 * A table. On a wide screen it is the usual table; on a phone each row stands as one block, its first cell as the
 * row's name and every other cell under its column's name (global.css, .osb-table), so nothing scrolls sideways.
 */
function Table({ children, ...props }: ComponentProps<'table'>) {
  const parts = elements(children);
  const head = parts.find((p) => p.type === 'thead');
  const labels = head ? elements(elements(head.props.children)[0]?.props.children).map((th) => textOf(th.props.children)) : [];
  const labelled = parts.map((part) => part.type !== 'tbody' ? part : cloneElement(part, {},
    elements(part.props.children).map((tr) => cloneElement(tr, {},
      elements(tr.props.children).map((td, i) => cloneElement(td as ReactElement<Record<string, unknown>>, {
        'data-label': labels[i] ?? '',
        // A mark such as ✓ stands beside its column's name, so a row of them reads on one line.
        'data-short': i > 0 && textOf(td.props.children).trim().length <= 2 ? '' : undefined,
      }))))));
  return (
    <div className="osb-table relative overflow-auto prose-no-margin my-6" tabIndex={0}>
      <table {...props}>{labelled}</table>
    </div>
  );
}

type Imported = { src: string; width: number; height: number };

/** A picture from docs/, framed, with a link to open it full size: small on a phone, it is still readable there. */
function Picture({ src: given, alt }: ComponentProps<'img'>) {
  // The site's build turns a picture beside the page into an import: { src, width, height }.
  const src = given as unknown as string | Imported | undefined;
  const file = typeof src === 'string' ? src : src?.src;
  const size = src && typeof src === 'object' ? { width: src.width, height: src.height } : {};
  return (
    <figure className="not-prose my-6">
      <a href={file} target="_blank" rel="noopener" className="block overflow-hidden rounded-xl border border-fd-border bg-white">
        <img src={file} alt={alt ?? ''} {...size} className="block h-auto w-full" />
      </a>
      <figcaption className="mt-2 text-sm text-fd-muted-foreground">
        {alt}. <a href={file} target="_blank" rel="noopener" className="font-medium text-fd-primary underline underline-offset-4">Open the picture full size</a>
      </figcaption>
    </figure>
  );
}

/** Numbered steps on one line of circles. With app, bold words are the app's own buttons and screens. */
function Steps({ app, children }: { app?: boolean; children?: ReactNode }) {
  return <div className={app ? 'fd-steps osb-app-steps' : 'fd-steps'}>{children}</div>;
}

export function getMDXComponents(components?: MDXComponents) {
  return {
    ...defaultMdxComponents,
    table: Table,
    img: Picture,
    Steps,
    Step,
    CompareCharts,
    ...components,
  } satisfies MDXComponents;
}

export const useMDXComponents = getMDXComponents;

declare global {
  type MDXProvidedComponents = ReturnType<typeof getMDXComponents>;
}
