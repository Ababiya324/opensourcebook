import type { Metadata } from 'next';
import { Provider } from '@/components/provider';
import '@fontsource-variable/inter';
import './global.css';
import { appName, basePath, siteUrl } from '@/lib/shared';

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl + basePath + '/'),
  title: { template: `%s · ${appName} docs`, default: `${appName} docs` },
  description: 'How to use Open Sourcebook: your sources, turned into videos, flashcards, quizzes, audio, guides and answers you can check.',
  icons: { icon: '/favicon.svg', apple: '/apple-touch-icon.png' },
};

export default function Layout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="flex flex-col min-h-screen">
        <Provider>{children}</Provider>
      </body>
    </html>
  );
}
