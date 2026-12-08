import defaultMdxComponents from 'fumadocs-ui/mdx';
import type { MDXComponents } from 'mdx/types';
import { CompareChart } from './compare-chart';

export function getMDXComponents(components?: MDXComponents) {
  return {
    ...defaultMdxComponents,
    CompareChart,
    ...components,
  } satisfies MDXComponents;
}

export const useMDXComponents = getMDXComponents;

declare global {
  type MDXProvidedComponents = ReturnType<typeof getMDXComponents>;
}
