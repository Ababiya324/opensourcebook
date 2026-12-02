import type { BaseLayoutProps } from 'fumadocs-ui/layouts/shared';
import { Mark } from '@/components/mark';
import { appName, repo } from './shared';

export function baseOptions(): BaseLayoutProps {
  return {
    nav: {
      title: (
        <>
          <Mark />
          <span className="font-semibold tracking-tight">{appName}</span>
        </>
      ),
      url: '/',
    },
    links: [
      // The home page is outside this site, so a plain link and not Next's.
      { text: 'opensourcebook.app', url: 'https://opensourcebook.app/', external: false },
    ],
    githubUrl: repo.url,
  };
}
